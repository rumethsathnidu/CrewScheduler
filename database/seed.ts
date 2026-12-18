import { db } from '../backend/src/db.js';
import { hashPassword } from '../backend/src/auth.js';
import { DateTime } from 'luxon';
import { generateSchedule } from '../backend/src/scheduler.js';
import { makeShiftData, mapShift } from '../backend/src/domain.js';
import type { CrewMember, SchedulingShift } from '../backend/shared/src/index.js';

if (process.env.NODE_ENV === 'production')
  throw new Error('Demo seeding is disabled in production.');
if (await db.user.count()) {
  console.log('Existing data found; seed left the database unchanged.');
  await db.$disconnect();
  process.exit(0);
}
const zone = 'Asia/Colombo',
  today = DateTime.now().setZone(zone),
  week = today.startOf('week'),
  next = week.plus({ weeks: 1 });
const org = await db.organisation.create({
  data: { id: 'crewx', name: 'Northstar Operations', timezone: zone },
});
const departments = await Promise.all(
  [
    { id: 'operations', name: 'Operations', color: 'sage' },
    { id: 'support', name: 'Customer support', color: 'blue' },
    { id: 'logistics', name: 'Logistics', color: 'amber' },
    { id: 'facilities', name: 'Facilities', color: 'rose' },
  ].map((data) => db.department.create({ data })),
);
const first = [
  'Sam',
  'Amaya',
  'Oliver',
  'Nora',
  'Ravi',
  'Maya',
  'Daniel',
  'Anika',
  'Leo',
  'Sara',
  'Kasun',
  'Ella',
  'Noah',
  'Priya',
  'Ryan',
  'Nethmi',
  'Ethan',
  'Zara',
  'Arjun',
  'Isla',
];
const last = [
  'Perera',
  'Silva',
  'Morgan',
  'Fernando',
  'Jayawardena',
  'Chen',
  'Reed',
  'Patel',
  'Santos',
  'Clarke',
  'Dias',
  'Williams',
  'Hassan',
  'Taylor',
  'Wijesinghe',
  'Khan',
  'Bennett',
  'Costa',
  'Lee',
  'Martin',
];
const names = Array.from(
  { length: 80 },
  (_, i) => `${first[i % 20]} ${last[((i % 20) + Math.floor(i / 20) * 7) % 20]}`,
);
names[20] = 'Nadia Fernando';
const password = hashPassword(process.env.DEMO_PASSWORD || 'CrewX-demo-2026!');
const admin = await db.user.create({
  data: {
    name: 'Alex Morgan',
    email: 'admin@crewx.demo',
    passwordHash: password,
    role: 'ADMIN',
    departmentIds: departments.map((d) => d.id),
  },
});
const weekly = Array.from({ length: 7 }, (_, i) => ({ day: i + 1, start: '00:00', end: '24:00' }));
const employees = [];
for (let i = 0; i < 80; i++) {
  const d = departments[Math.floor(i / 20)],
    e = await db.employee.create({
      data: {
        id: `employee-${String(i + 1).padStart(3, '0')}`,
        code: `CX-${String(i + 1).padStart(4, '0')}`,
        name: names[i],
        email: `person${i + 1}@crewx.demo`,
        jobTitle:
          i % 5 === 0
            ? 'Team lead'
            : `${d.name === 'Facilities' ? 'Facilities' : 'Crew'} associate`,
        departmentIds: [d.id],
        skills: i % 5 === 0 ? ['General', 'Team lead'] : ['General'],
        targetHours: i % 6 === 0 ? 32 : 40,
        maxWeeklyHours: 40,
        availability: {
          create: { effectiveFrom: week.minus({ weeks: 10 }).toISODate()!, weekly, exceptions: [] },
        },
      },
      include: { availability: true },
    });
  employees.push(e);
  const role = i === 0 ? 'MANAGER' : 'EMPLOYEE',
    email = i === 0 ? 'manager@crewx.demo' : i === 1 ? 'employee@crewx.demo' : e.email;
  await db.user.create({
    data: {
      name: e.name,
      email,
      passwordHash: password,
      role,
      employeeId: e.id,
      departmentIds: [d.id],
    },
  });
}
const leaves = [];
for (let i = 0; i < 8; i++) {
  const start = next.plus({ days: i % 5 }).startOf('day'),
    end = start.plus({ days: (i % 3) + 1 });
  leaves.push(
    await db.leaveRequest.create({
      data: {
        employeeId: employees[i * 7 + 2].id,
        type: org.leaveTypes[i % 3],
        start: start.toJSDate(),
        end: end.toJSDate(),
        allDay: true,
        note: ['Family commitment', 'A planned day away', 'Personal appointment'][i % 3],
        status: i < 3 ? 'APPROVED' : 'PENDING',
        decisionNote: i < 3 ? 'Approved. Coverage reviewed.' : null,
        decidedBy: i < 3 ? admin.id : null,
      },
    }),
  );
}
const templates = [];
for (const d of departments)
  for (const [name, startTime, endTime, count] of [
    ['Morning', '06:00', '14:00', 3],
    ['Afternoon', '14:00', '22:00', 3],
    ['Night', '22:00', '06:00', 3],
  ] as const)
    templates.push(
      await db.shiftTemplate.create({
        data: {
          departmentId: d.id,
          name,
          startTime,
          endTime,
          requiredCount: count,
          requiredSkills: ['General'],
          days: [1, 2, 3, 4, 5, 6, 7],
        },
      }),
    );
let external: SchedulingShift[] = [];
for (const base of [week, next]) {
  const revisions = [];
  for (const d of departments) {
    const roster = await db.roster.create({
      data: { departmentId: d.id, weekStart: base.toISODate()! },
    });
    const r = await db.rosterRevision.create({
      data: {
        rosterId: roster.id,
        createdBy: admin.id,
        status: base === week ? 'PUBLISHED' : 'DRAFT',
        publishedAt: base === week ? new Date() : null,
      },
    });
    revisions.push(r);
    for (let day = 0; day < 7; day++)
      for (const t of templates.filter((t) => t.departmentId === d.id)) {
        await db.shift.create({
          data: {
            ...makeShiftData(base.plus({ days: day }).toISODate()!, t, zone),
            key: `${t.id}:${base.plus({ days: day }).toISODate()!}`,
            revisionId: r.id,
          },
        });
      }
  }
  const shifts = await db.shift.findMany({
    where: { revisionId: { in: revisions.map((r) => r.id) } },
    include: { assignments: true, revision: { include: { roster: true } } },
  });
  const result = generateSchedule(
    shifts.map(mapShift),
    employees as unknown as CrewMember[],
    leaves
      .filter((l) => l.status === 'APPROVED')
      .map((l) => ({
        employeeId: l.employeeId,
        start: l.start.toISOString(),
        end: l.end.toISOString(),
      })),
    org,
    external,
  );
  // Explicit sample coverage gaps make the review workflow visible.
  for (const d of departments) {
    const s = result.shifts.find(
      (s) => s.departmentId === d.id && DateTime.fromISO(s.start, { zone }).weekday === 6,
    );
    if (s) s.assignments.pop();
  }
  for (const s of result.shifts) {
    if (s.assignments.length)
      await db.assignment.createMany({
        data: s.assignments.map((a, j) => ({
          ...a,
          shiftId: s.id,
          locked: base === next && j === 0 && s.name === 'Morning',
        })),
      });
  }
  external = [...external, ...result.shifts];
}
await db.availabilityRequest.create({
  data: {
    employeeId: employees[4].id,
    effectiveFrom: next.toISODate()!,
    weekly: weekly.filter((x) => x.day <= 5),
    exceptions: [],
    note: 'Requesting weekdays from next week.',
  },
});
for (const user of await db.user.findMany({
  where: {
    email: {
      in: ['admin@crewx.demo', 'manager@crewx.demo', 'employee@crewx.demo'],
    },
  },
})) {
  await db.notification.createMany({
    data: [
      {
        userId: user.id,
        title: 'Welcome to CrewX',
        message: 'Your team, schedules, and requests are all in one place.',
        link: '/',
      },
      {
        userId: user.id,
        title: user.role === 'EMPLOYEE' ? 'Your schedule is ready' : 'Next week is ready to review',
        message:
          user.role === 'EMPLOYEE'
            ? 'Your current week has been published. Open My schedule to see your shifts.'
            : 'A draft roster is ready. Review open positions before publishing.',
        link: '/schedule',
      },
    ],
  });
}
await db.auditEvent.create({
  data: {
    actorId: admin.id,
    actorName: admin.name,
    action: 'demo.initialised',
    entityType: 'organisation',
    entityId: 'crewx',
    details: { employees: 80, departments: 4, synthetic: true },
  },
});
console.log(
  'Seeded 80 synthetic employees, four departments, published and draft rosters. Demo sign-in: manager@crewx.demo / CrewX-demo-2026!',
);
await db.$disconnect();
