import type { Tx } from './db.js';
import { assert } from './db.js';
import type { PublicUser } from './auth.js';
import type {
  CrewMember,
  SchedulingShift,
  SchedulingLeave,
  SchedulingRules,
} from '../shared/src/index.js';
import { generateSchedule, validateSchedule } from './scheduler.js';
import { randomUUID } from 'node:crypto';
import { DateTime } from 'luxon';

export const revisionInclude = {
  roster: { include: { department: true } },
  shifts: { include: { assignments: true }, orderBy: { start: 'asc' as const } },
};
export function mapShift(s: any): SchedulingShift {
  return {
    id: s.id,
    key: s.key,
    departmentId: s.revision?.roster.departmentId || s.departmentId,
    name: s.name,
    start: new Date(s.start).toISOString(),
    end: new Date(s.end).toISOString(),
    breakMinutes: s.breakMinutes,
    requiredCount: s.requiredCount,
    requiredSkills: s.requiredSkills,
    assignments: s.assignments.map((a: any) => ({ employeeId: a.employeeId, locked: a.locked })),
  };
}
export function mapRevision(r: any) {
  return {
    ...r,
    shifts: r.shifts.map((s: any) => mapShift({ ...s, departmentId: r.roster.departmentId })),
  };
}
export async function audit(
  tx: Tx,
  user: PublicUser,
  action: string,
  entityType: string,
  entityId: string,
  details: any = {},
  departmentId?: string,
) {
  await tx.auditEvent.create({
    data: {
      actorId: user.id,
      actorName: user.name,
      action,
      entityType,
      entityId,
      departmentId,
      details,
    },
  });
}
export async function notify(
  tx: Tx,
  userId: string,
  title: string,
  message: string,
  link = '/schedule',
) {
  const n = await tx.notification.create({ data: { userId, title, message, link } });
  await tx.outbox.create({
    data: { userId, event: 'notification', payload: { id: n.id, title, message, link } },
  });
}
export async function notifyEmployees(
  tx: Tx,
  ids: string[],
  title: string,
  message: string,
  link = '/schedule',
) {
  const users = await tx.user.findMany({
    where: { employeeId: { in: [...new Set(ids)] }, active: true },
  });
  for (const user of users) await notify(tx, user.id, title, message, link);
}
export async function notifyManagers(
  tx: Tx,
  departments: string[],
  title: string,
  message: string,
  link = '/requests',
) {
  const users = await tx.user.findMany({
    where: {
      active: true,
      OR: [{ role: 'ADMIN' }, { role: 'MANAGER', departmentIds: { hasSome: departments } }],
    },
  });
  for (const u of users) await notify(tx, u.id, title, message, link);
}
export async function invalidateManagers(tx: Tx) {
  const users = await tx.user.findMany({
    where: { role: { in: ['ADMIN', 'MANAGER'] }, active: true },
  });
  for (const u of users)
    await tx.outbox.create({ data: { userId: u.id, event: 'refresh', payload: {} } });
}
export async function context(tx: Tx, excludeRosters: string[] = []) {
  const [org, employees, leaves, shifts] = await Promise.all([
    tx.organisation.findUniqueOrThrow({ where: { id: 'crewx' } }),
    tx.employee.findMany({ include: { availability: true } }),
    tx.leaveRequest.findMany({ where: { status: 'APPROVED' } }),
    tx.shift.findMany({
      where: { revision: { status: 'PUBLISHED', rosterId: { notIn: excludeRosters } } },
      include: { assignments: true, revision: { include: { roster: true } } },
    }),
  ]);
  return {
    rules: org as SchedulingRules,
    people: employees as unknown as CrewMember[],
    leaves: leaves.map((x) => ({
      employeeId: x.employeeId,
      start: x.start.toISOString(),
      end: x.end.toISOString(),
    })) as SchedulingLeave[],
    external: shifts.map(mapShift),
  };
}
export async function createDraft(tx: Tx, rosterId: string, user: PublicUser) {
  let draft = await tx.rosterRevision.findFirst({
    where: { rosterId, status: 'DRAFT' },
    include: revisionInclude,
  });
  if (draft) return draft;
  const live = await tx.rosterRevision.findFirst({
    where: { rosterId, status: 'PUBLISHED' },
    include: revisionInclude,
  });
  draft = await tx.rosterRevision.create({
    data: {
      rosterId,
      createdBy: user.id,
      shifts: live
        ? {
            create: live.shifts.map((s) => ({
              key: s.key,
              name: s.name,
              start: s.start,
              end: s.end,
              breakMinutes: s.breakMinutes,
              requiredCount: s.requiredCount,
              requiredSkills: s.requiredSkills,
              assignments: {
                create: s.assignments.map((a) => ({ employeeId: a.employeeId, locked: a.locked })),
              },
            })),
          }
        : undefined,
    },
    include: revisionInclude,
  });
  return draft;
}
export async function persistAssignments(tx: Tx, shifts: SchedulingShift[]) {
  for (const s of shifts) {
    await tx.assignment.deleteMany({ where: { shiftId: s.id } });
    if (s.assignments.length)
      await tx.assignment.createMany({ data: s.assignments.map((a) => ({ shiftId: s.id, ...a })) });
  }
}
export async function repairEmployee(tx: Tx, user: PublicUser, employeeId: string) {
  const revisions = await tx.rosterRevision.findMany({
    where: {
      status: { in: ['PUBLISHED', 'DRAFT'] },
      shifts: { some: { end: { gt: new Date() }, assignments: { some: { employeeId } } } },
    },
    include: revisionInclude,
  });
  let removed = 0;
  const affected = new Map<string, Set<string>>();
  for (const raw of revisions) {
    const r = mapRevision(raw),
      ctx = await context(tx, [r.rosterId]);
    const current = r.shifts.filter((s: SchedulingShift) => Date.parse(s.end) > Date.now());
    const historical = r.shifts.filter((s: SchedulingShift) => Date.parse(s.end) <= Date.now());
    const check = validateSchedule(current, ctx.people, ctx.leaves, ctx.rules, [
      ...ctx.external,
      ...historical,
    ]);
    const invalid = check.conflicts.filter(
      (c) =>
        c.employeeId === employeeId &&
        [
          'LEAVE',
          'AVAILABILITY',
          'INACTIVE',
          'SKILLS',
          'DEPARTMENT',
          'WEEKLY_HOURS',
          'REST',
          'CONSECUTIVE_DAYS',
        ].includes(c.code),
    );
    for (const c of invalid) {
      const s = r.shifts.find((x: SchedulingShift) => x.id === c.shiftId)!;
      if (Date.parse(s.end) <= Date.now()) continue;
      await tx.assignment.deleteMany({ where: { shiftId: s.id, employeeId } });
      removed++;
      const keys = affected.get(r.rosterId) || new Set<string>();
      keys.add(s.key);
      affected.set(r.rosterId, keys);
      if (r.status === 'PUBLISHED')
        await notifyEmployees(
          tx,
          [employeeId],
          'Shift assignment removed',
          `${s.name}: ${c.message}. Your manager is arranging cover.`,
        );
      await audit(
        tx,
        user,
        'assignment.removed',
        'shift',
        s.key,
        { employeeId, reason: c.code },
        r.roster.departmentId,
      );
    }
    if (invalid.length) {
      await tx.rosterRevision.update({ where: { id: r.id }, data: { version: { increment: 1 } } });
    }
  }
  for (const [rosterId, affectedKeys] of affected) {
    const raw = await createDraft(tx, rosterId, user),
      r = mapRevision(raw),
      ctx = await context(tx, [rosterId]);
    // Fill only gaps created by this change, not unrelated gaps elsewhere in the roster.
    const future = r.shifts.filter(
      (s: SchedulingShift) => affectedKeys.has(s.key) && Date.parse(s.start) > Date.now(),
    );
    const preserved = r.shifts.filter((s: SchedulingShift) => !future.includes(s));
    const result = generateSchedule(future, ctx.people, ctx.leaves, ctx.rules, [
      ...ctx.external,
      ...preserved,
    ]);
    await persistAssignments(tx, result.shifts);
    await tx.rosterRevision.update({ where: { id: r.id }, data: { version: { increment: 1 } } });
    await notifyManagers(
      tx,
      [r.roster.departmentId],
      'Roster needs review',
      `A change affected the week of ${r.roster.weekStart}. Replacement suggestions are ready to review.`,
      '/schedule',
    );
  }
  return { removed, affectedRosters: affected.size };
}
export function validateUpcoming(
  shifts: SchedulingShift[],
  ctx: Awaited<ReturnType<typeof context>>,
) {
  const upcoming = shifts.filter((s) => Date.parse(s.start) > Date.now());
  const started = shifts.filter((s) => Date.parse(s.start) <= Date.now());
  return validateSchedule(upcoming, ctx.people, ctx.leaves, ctx.rules, [
    ...ctx.external,
    ...started,
  ]);
}
export async function requestImpact(tx: Tx, employeeId: string, start?: Date, end?: Date) {
  return tx.shift.findMany({
    where: {
      revision: { status: 'PUBLISHED' },
      assignments: { some: { employeeId } },
      start: end ? { lt: end } : undefined,
      end: { gt: start || new Date() },
    },
    include: { revision: { include: { roster: { include: { department: true } } } } },
    orderBy: { start: 'asc' },
  });
}
export function makeShiftData(date: string, template: any, zone: string) {
  const start = DateTime.fromISO(`${date}T${template.startTime}`, { zone });
  let end = DateTime.fromISO(`${date}T${template.endTime}`, { zone });
  if (end <= start) end = end.plus({ days: 1 });
  assert(
    start.isValid &&
      end.isValid &&
      end.diff(start, 'minutes').minutes > template.breakMinutes &&
      end.diff(start, 'hours').hours <= 24,
    'Shift duration must exceed its break and be no more than 24 hours.',
  );
  return {
    key: randomUUID(),
    name: template.name,
    start: start.toJSDate(),
    end: end.toJSDate(),
    requiredCount: template.requiredCount,
    requiredSkills: template.requiredSkills,
    breakMinutes: template.breakMinutes,
  };
}
