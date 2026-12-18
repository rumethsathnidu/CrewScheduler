import assert from 'node:assert/strict';
import { DateTime } from 'luxon';
import { PrismaClient } from '@prisma/client';
import { io } from 'socket.io-client';
import { setTimeout as delay } from 'node:timers/promises';
import { harness, Client } from './harness.js';
const h = await harness(4311),
  db = new PrismaClient({ datasources: { db: { url: h.databaseUrl } } });
let passed = 0;
const pass = (label: string) => {
  passed++;
  console.log(`PASS ${label}`);
};
try {
  const admin = await new Client(h.origin).login('admin@crewx.demo'),
    manager = await new Client(h.origin).login('manager@crewx.demo'),
    employee = await new Client(h.origin).login('employee@crewx.demo');
  assert.equal((await manager.call('/employees')).length, 20);
  assert.equal((await admin.call('/employees')).length, 80);
  assert.equal((await employee.call('/employees')).length, 1);
  assert.equal((await employee.raw('/users')).status, 403);
  assert.equal((await manager.raw('/users')).status, 403);
  assert.equal((await manager.raw('/employees', 'POST', {})).status, 403);
  assert.equal(
    (
      await admin.raw('/users', 'POST', {
        name: 'Unsupported role',
        email: 'unsupported@crewx.demo',
        role: 'HR',
        departmentIds: [],
        employeeId: null,
        active: true,
        password: 'CrewX-demo-2026!',
      })
    ).status,
    400,
  );
  pass('Role and department permissions');
  assert.equal(
    (
      await manager.raw('/rosters/generate', 'POST', {
        departmentId: 'support',
        start: '2026-12-14',
        end: '2026-12-20',
      })
    ).status,
    403,
  );
  assert.equal((await manager.raw('/rosters/generate', 'POST', {}, false)).status, 403);
  pass('Cross-department writes and missing CSRF blocked');
  const date = DateTime.now().setZone('Asia/Colombo').startOf('week').plus({ weeks: 3 }),
    start = date.toISODate()!,
    end = date.plus({ days: 6 }).toISODate()!;
  const generated = await manager.call('/rosters/generate', 'POST', {
    departmentId: 'operations',
    start,
    end,
  });
  assert.equal(generated.conflicts.length, 0);
  let [draft] = await manager.call(`/rosters?start=${start}&end=${end}&departmentId=operations`);
  assert.equal(draft.shifts.length, 21);
  assert.equal((await employee.call(`/rosters?start=${start}&end=${end}`)).length, 0);
  pass('Generation produces real draft shifts hidden from employees');
  const shape = (s: any) => ({
    version: draft.version,
    name: s.name,
    start: s.start,
    end: s.end,
    breakMinutes: s.breakMinutes,
    requiredCount: s.requiredCount,
    requiredSkills: s.requiredSkills,
    assignments: s.assignments,
  });
  const s = draft.shifts[0],
    bad = { ...shape(s), assignments: [{ employeeId: 'employee-021', locked: true }] };
  assert.equal((await manager.raw(`/shifts/${s.id}`, 'PATCH', bad)).status, 422);
  pass('Manual editing rejects invalid department assignments');
  const concurrent = await Promise.all([
    manager.raw(`/shifts/${s.id}`, 'PATCH', shape(s)),
    manager.raw(`/shifts/${s.id}`, 'PATCH', shape(s)),
  ]);
  assert.deepEqual(concurrent.map((x) => x.status).sort(), [200, 409]);
  pass('Optimistic revisions protect simultaneous edits');
  [draft] = await manager.call(`/rosters?start=${start}&end=${end}&departmentId=operations`);
  const gapShift = draft.shifts[0];
  await manager.call(`/shifts/${gapShift.id}`, 'PATCH', {
    ...shape(gapShift),
    assignments: gapShift.assignments.slice(1),
  });
  [draft] = await manager.call(`/rosters?start=${start}&end=${end}&departmentId=operations`);
  assert.equal(
    (await manager.raw(`/revisions/${draft.id}/publish`, 'POST', { version: draft.version }))
      .status,
    400,
  );
  await manager.call(`/revisions/${draft.id}/publish`, 'POST', {
    version: draft.version,
    acknowledgement: 'Test coverage acknowledgement. Manager will arrange relief.',
  });
  pass('Coverage gaps require a recorded publication acknowledgement');
  const own = await employee.call(`/rosters?start=${start}&end=${end}`);
  assert.ok(
    own
      .flatMap((r: any) => r.shifts)
      .every((x: any) =>
        x.assignments.every((a: any) => a.employeeId === employee.user.employeeId),
      ),
  );
  const notices = await employee.call('/notifications');
  assert.ok(notices.some((n: any) => n.title === 'Your schedule is ready'));
  pass('Publication exposes only personal shifts and persists notifications');
  const ownShift = own.flatMap((r: any) => r.shifts)[0];
  assert.ok(ownShift, 'Employee has a published assignment');
  const leave = await employee.call('/leave', 'POST', {
    employeeId: employee.user.employeeId,
    type: 'Annual leave',
    start: ownShift.start,
    end: ownShift.end,
    allDay: false,
    note: 'Integration leave test',
  });
  const impact = await manager.call(`/requests/leave/${leave.id}/impact`);
  assert.ok(impact.some((x: any) => x.id === ownShift.id));
  const before = await manager.call(
    `/rosters?start=${start}&end=${end}&departmentId=operations&view=published`,
  );
  const result = await manager.call(`/requests/leave/${leave.id}/decision`, 'POST', {
    version: leave.version,
    status: 'APPROVED',
    note: 'Approved after reviewing the test coverage impact.',
  });
  assert.ok(result.repair.removed > 0);
  const after = await manager.call(
    `/rosters?start=${start}&end=${end}&departmentId=operations&view=published`,
  );
  const invalid = after.flatMap((r: any) => r.shifts).find((x: any) => x.key === ownShift.key);
  assert.ok(!invalid.assignments.some((x: any) => x.employeeId === employee.user.employeeId));
  const replacement = (
    await manager.call(`/rosters?start=${start}&end=${end}&departmentId=operations`)
  )[0];
  assert.equal(replacement.status, 'DRAFT');
  const unrelatedGap = before[0].shifts.find((x: any) => x.key === gapShift.key);
  if (unrelatedGap.key !== ownShift.key)
    assert.deepEqual(
      replacement.shifts.find((x: any) => x.key === unrelatedGap.key).assignments,
      unrelatedGap.assignments,
      'Repair must preserve unrelated open positions',
    );
  for (const old of before[0].shifts.filter((x: any) => x.key !== ownShift.key)) {
    assert.deepEqual(
      after[0].shifts.find((x: any) => x.key === old.key)?.assignments,
      old.assignments,
    );
  }
  pass('Leave impact, removal, targeted draft repair, and unchanged live assignments');
  assert.equal(
    (
      await manager.raw(`/requests/leave/${leave.id}/decision`, 'POST', {
        version: leave.version,
        status: 'REJECTED',
        note: 'Stale decision',
      })
    ).status,
    409,
  );
  const selfLeave = await manager.call('/leave', 'POST', {
    employeeId: manager.user.employeeId,
    type: 'Personal leave',
    start: date.plus({ weeks: 2 }).toUTC().toISO(),
    end: date.plus({ weeks: 2, days: 1 }).toUTC().toISO(),
    allDay: true,
    note: 'Self approval test',
  });
  assert.equal(
    (
      await manager.raw(`/requests/leave/${selfLeave.id}/decision`, 'POST', {
        version: 1,
        status: 'APPROVED',
        note: 'Cannot approve my own',
      })
    ).status,
    403,
  );
  await admin.call(`/requests/leave/${selfLeave.id}/decision`, 'POST', {
    version: 1,
    status: 'REJECTED',
    note: 'Rejected in integration testing',
  });
  pass('Stale decisions and self approval blocked; System Admin can review');
  const availability = await employee.call('/availability', 'POST', {
    employeeId: employee.user.employeeId,
    effectiveFrom: date.plus({ weeks: 1 }).toISODate(),
    weekly: [],
    exceptions: [],
    note: 'No availability for test period',
  });
  await manager.call(`/requests/availability/${availability.id}/decision`, 'POST', {
    version: 1,
    status: 'APPROVED',
    note: 'Approved new pattern',
  });
  assert.ok(
    (await employee.call('/employees'))[0].availability.some(
      (a: any) => a.effectiveFrom === availability.effectiveFrom && a.weekly.length === 0,
    ),
  );
  pass('Approved availability persists with an effective date');
  const report = await admin.call(`/reports?start=${start}&end=${end}`);
  assert.equal(
    report.summary.assigned,
    report.coverage.reduce((n: number, c: any) => n + c.assigned, 0),
  );
  assert.equal(report.summary.gaps, report.summary.required - report.summary.assigned);
  const csv = await manager.raw(`/reports?start=${start}&end=${end}&format=csv`);
  assert.ok(csv.headers.get('content-type')?.includes('text/csv'));
  assert.ok((await csv.text()).includes('Scheduled hours'));
  pass('Reports reconcile and CSV downloads');
  const department = await admin.call('/departments', 'POST', {
    name: 'Integration department',
    color: 'blue',
  });
  const created = await admin.call('/employees', 'POST', {
    name: 'Integration Person',
    email: 'integration-person@crewx.demo',
    jobTitle: 'Test associate',
    departmentIds: [department.id],
    skills: ['Test skill'],
    targetHours: 32,
    maxWeeklyHours: 40,
    active: true,
  });
  assert.equal(
    (await manager.call('/employees')).some((e: any) => e.id === created.id),
    false,
  );
  const account = await admin.call('/users', 'POST', {
    name: created.name,
    email: created.email,
    role: 'EMPLOYEE',
    departmentIds: [department.id],
    employeeId: created.id,
    active: true,
    password: 'CrewX-demo-2026!',
  });
  const createdClient = await new Client(h.origin).login(created.email);
  await db.employee.update({
    where: { id: created.id },
    data: { departmentIds: [department.id, 'support'] },
  });
  const pattern = await createdClient.call('/availability', 'POST', {
    employeeId: created.id,
    effectiveFrom: date.toISODate(),
    weekly: Array.from({ length: 7 }, (_, i) => ({ day: i + 1, start: '00:00', end: '24:00' })),
    exceptions: [],
    note: 'Initial availability',
  });
  const alerts = await db.notification.findMany({
    where: {
      userId: admin.user.id,
      title: 'Availability request',
      message: { contains: created.name },
    },
  });
  assert.equal(alerts.length, 1);
  assert.equal(alerts[0].link, '/requests');
  await db.employee.update({ where: { id: created.id }, data: { departmentIds: [department.id] } });
  pass('Multi-department requests notify each reviewer once and link to Requests');
  await admin.call(`/requests/availability/${pattern.id}/decision`, 'POST', {
    version: 1,
    status: 'APPROVED',
    note: 'Initial working pattern agreed',
  });
  const template = await admin.call('/templates', 'POST', {
    departmentId: department.id,
    name: 'Test shift',
    startTime: '10:00',
    endTime: '18:00',
    requiredCount: 1,
    requiredSkills: ['Test skill'],
    breakMinutes: 30,
    days: [1],
  });
  await admin.call('/rosters/generate', 'POST', { departmentId: department.id, start, end });
  const [newDraft] = await admin.call(
    `/rosters?start=${start}&end=${end}&departmentId=${department.id}`,
  );
  assert.equal(newDraft.shifts[0].assignments[0].employeeId, created.id);
  await admin.call(`/revisions/${newDraft.id}/publish`, 'POST', { version: newDraft.version });
  await admin.call(`/employees/${created.id}`, 'PATCH', { ...created, active: false });
  assert.equal((await createdClient.raw('/auth/me')).status, 401);
  assert.equal(
    (await admin.raw(`/users/${account.id}`, 'PATCH', { ...account, active: true })).status,
    400,
  );
  assert.equal((await admin.raw('/availability', 'POST', pattern)).status, 400);
  pass('Archived profiles cannot be re-enabled through accounts or submit new availability');
  assert.equal((await db.employee.findUniqueOrThrow({ where: { id: created.id } })).active, false);
  assert.ok(await db.auditEvent.count({ where: { entityId: created.id } }));
  await admin.call(`/templates/${template.id}`, 'DELETE', {});
  pass(
    'Employee creation, initial availability, account linking, templates, and archival deactivation',
  );
  const audit = await admin.call('/audit');
  assert.ok(audit.some((a: any) => a.action === 'roster.published' && a.details.acknowledgement));
  assert.ok((await admin.call('/metrics')).generationSamples >= 2);
  assert.equal((await employee.raw('/metrics')).status, 403);
  assert.equal(
    (
      await fetch(`${h.origin}/api/v1/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: '{',
      })
    ).status,
    400,
  );
  assert.equal((await manager.raw('/rosters?start=2026-02-30&end=2026-03-01')).status, 400);
  pass('Audit evidence, protected metrics, and invalid input handling');
  const socket = io(h.origin, {
    extraHeaders: { Cookie: employee.cookie },
    transports: ['websocket'],
    forceNew: true,
  });
  await new Promise<void>((resolve, reject) => {
    socket.once('connect', resolve);
    socket.once('connect_error', reject);
  });
  const event = new Promise<void>((resolve, reject) => {
    const t = setTimeout(() => reject(new Error('No realtime update')), 5000);
    socket.once('notification', () => {
      clearTimeout(t);
      resolve();
    });
  });
  await db.$transaction(async (tx) => {
    const n = await tx.notification.create({
      data: { userId: employee.user.id, title: 'Realtime test', message: 'Persistent and live' },
    });
    await tx.outbox.create({
      data: { userId: employee.user.id, event: 'notification', payload: { id: n.id } },
    });
  });
  await event;
  socket.disconnect();
  assert.ok((await employee.call('/notifications')).some((n: any) => n.title === 'Realtime test'));
  pass('Authenticated Socket.IO delivery and offline inbox recovery');
  await employee.call('/notifications/read', 'POST', {});
  assert.ok((await employee.call('/notifications')).every((n: any) => n.readAt));
  const oldReset = await db.passwordReset.create({
    data: {
      userId: employee.user.id,
      tokenHash: 'old-link',
      expiresAt: new Date(Date.now() + 60000),
    },
  });
  await employee.call('/auth/change-password', 'POST', {
    currentPassword: 'CrewX-demo-2026!',
    password: 'Integration-new-password!',
  });
  assert.equal((await employee.raw('/auth/me')).status, 401);
  assert.ok((await db.passwordReset.findUniqueOrThrow({ where: { id: oldReset.id } })).usedAt);
  pass('Read state persists and password changes revoke sessions');
  const authUser = await db.user.findUniqueOrThrow({ where: { id: employee.user.id } });
  const { digest } = await import('../src/auth.js');
  await db.passwordReset.create({
    data: {
      userId: authUser.id,
      tokenHash: digest('integration-only-reset-token-0123456789'),
      expiresAt: new Date(Date.now() + 60000),
    },
  });
  assert.equal(
    (
      await employee.raw('/auth/reset-password', 'POST', {
        token: 'integration-only-reset-token-0123456789',
        password: 'CrewX-demo-2026!',
      })
    ).status,
    200,
  );
  assert.equal(
    (
      await employee.raw('/auth/reset-password', 'POST', {
        token: 'integration-only-reset-token-0123456789',
        password: 'A-different-password',
      })
    ).status,
    400,
  );
  pass('Password-reset tokens are single use');
  console.log(`\n${passed} integration scenarios passed on a disposable database.`);
} finally {
  await db.$disconnect();
  await h.cleanup();
}
