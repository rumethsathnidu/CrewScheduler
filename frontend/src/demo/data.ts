import { DateTime } from 'luxon';
import { generateSchedule, shiftTimes } from '../../../backend/src/scheduler';
import type {
  Department,
  Employee,
  Notification,
  Organisation,
  RequestItem,
  Revision,
  User,
} from '../types';

export const id = () => crypto.randomUUID();
export const stamp = () => new Date().toISOString();
export type Template = {
  id: string;
  departmentId: string;
  name: string;
  startTime: string;
  endTime: string;
  days: number[];
  requiredCount: number;
  requiredSkills: string[];
  breakMinutes: number;
};
export interface Demo {
  organisation: Organisation;
  departments: Department[];
  employees: Employee[];
  users: User[];
  templates: Template[];
  revisions: Revision[];
  requests: RequestItem[];
  notices: (Notification & { userId: string })[];
  audit: {
    id: string;
    actorName: string;
    action: string;
    entityType: string;
    createdAt: string;
    details: object;
    departmentId?: string;
  }[];
  current?: string;
}

export function draft(db: Demo, departmentId: string, weekStart: string) {
  const rosterId = departmentId + ':' + weekStart;
  const existing = db.revisions.find((r) => r.rosterId === rosterId && r.status === 'DRAFT');
  if (existing) return existing;
  const published = db.revisions.find((r) => r.rosterId === rosterId);
  const revision: Revision = {
    id: id(),
    rosterId,
    status: 'DRAFT',
    version: 1,
    gapAcknowledgement: null,
    roster: {
      id: rosterId,
      weekStart,
      departmentId,
      department: db.departments.find((d) => d.id === departmentId)!,
    },
    shifts: structuredClone(published?.shifts || []).map((s) => ({ ...s, id: id() })),
  };
  db.revisions.push(revision);
  return revision;
}

export function inputs(db: Demo, r: Revision) {
  const leaves = db.requests
    .filter((x) => x.type && x.status === 'APPROVED')
    .map((x) => ({ employeeId: x.employeeId, start: x.start!, end: x.end! }));
  const external = db.revisions
    .filter((x) => x.status === 'PUBLISHED' && x.rosterId !== r.rosterId)
    .flatMap((x) => x.shifts);
  return [db.employees, leaves, db.organisation, external] as const;
}
export function generate(db: Demo, r: Revision, from: string, to: string) {
  const { departmentId, weekStart } = r.roster;
  const zone = db.organisation.timezone;
  for (let i = 0; i < 7; i++) {
    const day = DateTime.fromISO(weekStart, { zone }).plus({ days: i });
    const date = day.toISODate()!;
    if (date < from || date > to) continue;
    for (const t of db.templates.filter(
      (t) => t.departmentId === departmentId && t.days.includes(day.weekday),
    )) {
      const key = t.id + ':' + date;
      if (!r.shifts.some((s) => s.key === key))
        r.shifts.push({
          ...shiftTimes(date, t.startTime, t.endTime, zone),
          id: id(),
          key,
          departmentId,
          name: t.name,
          requiredSkills: t.requiredSkills,
          requiredCount: t.requiredCount,
          breakMinutes: t.breakMinutes,
          assignments: [],
        });
    }
  }
  const result = generateSchedule(r.shifts, ...inputs(db, r));
  r.shifts = result.shifts.sort((a, b) => a.start.localeCompare(b.start));
  r.version++;
  return result;
}
export function notify(
  db: Demo,
  userId: string,
  title: string,
  message: string,
  link = '/requests',
) {
  db.notices.unshift({ id: id(), userId, title, message, link, createdAt: stamp(), readAt: null });
}
export function seed(): Demo {
  const zone = 'Asia/Colombo',
    week = DateTime.now().setZone(zone).startOf('week');
  const departments = [
    { id: 'operations', name: 'Operations', color: 'sage' },
    { id: 'support', name: 'Customer support', color: 'blue' },
    { id: 'logistics', name: 'Logistics', color: 'amber' },
    { id: 'facilities', name: 'Facilities', color: 'rose' },
  ];
  const first =
    'Sam Amaya Oliver Nora Ravi Maya Daniel Anika Leo Sara Kasun Ella Noah Priya Ryan Nethmi Ethan Zara Arjun Isla'.split(
      ' ',
    );
  const last =
    'Perera Silva Morgan Fernando Jayawardena Chen Reed Patel Santos Clarke Dias Williams Hassan Taylor Wijesinghe Khan Bennett Costa Lee Martin'.split(
      ' ',
    );
  const days = [1, 2, 3, 4, 5, 6, 7];
  const weekly = days.map((day) => ({ day, start: '00:00', end: '24:00' }));
  const employees = departments.flatMap((d, j) =>
    first.map((name, i) => {
      const number = String(j * 20 + i + 1).padStart(4, '0');
      return {
        id: 'employee-' + number,
        code: 'CX-' + number,
        name: name + ' ' + last[(i + j * 7) % 20],
        email: 'person' + number + '@crewx.demo',
        departmentIds: [d.id],
        active: true,
        jobTitle: i % 5 ? 'Crew associate' : 'Team lead',
        skills: i % 5 ? ['General'] : ['General', 'Team lead'],
        targetHours: i % 6 ? 40 : 32,
        maxWeeklyHours: 40,
        availability: [{ weekly, exceptions: [], effectiveFrom: '2020-01-01' }],
      };
    }),
  );
  const users: User[] = employees.map((e, i) => ({
    id: e.id,
    employeeId: e.id,
    departmentIds: e.departmentIds,
    active: true,
    name: e.name,
    email: i === 0 ? 'manager@crewx.demo' : i === 1 ? 'employee@crewx.demo' : e.email,
    role: i === 0 ? 'MANAGER' : 'EMPLOYEE',
  }));
  users.push({
    id: 'admin',
    name: 'Alex Morgan',
    email: 'admin@crewx.demo',
    role: 'ADMIN',
    departmentIds: [],
    employeeId: null,
    active: true,
  });
  const templates = departments.flatMap((d) =>
    ['Morning', 'Afternoon', 'Night'].map((name, i) => ({
      id: id(),
      departmentId: d.id,
      days,
      name,
      startTime: ['06:00', '14:00', '22:00'][i],
      endTime: ['14:00', '22:00', '06:00'][i],
      requiredCount: 3,
      breakMinutes: 0,
      requiredSkills: ['General'],
    })),
  );
  const db: Demo = {
    departments,
    employees,
    templates,
    users,
    requests: [],
    notices: [],
    audit: [],
    revisions: [],
    organisation: {
      id: 'crewx',
      name: 'Northstar Operations',
      timezone: zone,
      maxWeeklyHours: 40,
      minRestHours: 12,
      maxConsecutiveDays: 6,
      leaveTypes: ['Annual leave', 'Sick leave', 'Personal leave'],
    },
  };
  for (const d of departments) {
    for (const offset of [0, 1]) {
      const start = week.plus({ weeks: offset }),
        date = start.toISODate()!;
      const r = draft(db, d.id, date);
      generate(db, r, date, start.endOf('week').toISODate()!);
      r.shifts[15]?.assignments.pop();
      if (!offset) r.status = 'PUBLISHED';
    }
    db.audit.push({
      id: id(),
      actorName: 'Alex Morgan',
      action: 'roster.published',
      entityType: 'roster',
      departmentId: d.id,
      createdAt: stamp(),
      details: { department: d.name, week: week.toISODate() },
    });
  }
  for (const i of [2, 4, 8, 24, 44, 65, 6]) {
    const employee = employees[i],
      start = week.plus({ days: 7 + (i % 5) });
    db.requests.push({
      id: id(),
      employee,
      employeeId: employee.id,
      version: 1,
      status: 'PENDING',
      createdAt: stamp(),
      decisionNote: null,
      ...(i === 6
        ? {
            effectiveFrom: start.toISODate()!,
            weekly: weekly.slice(0, 5),
            exceptions: [],
            note: 'Available on weekdays.',
          }
        : {
            type: i % 4 ? 'Annual leave' : 'Personal leave',
            allDay: true,
            start: start.toUTC().toISO()!,
            end: start.plus({ days: 1 }).toUTC().toISO()!,
            note: 'Family commitment',
          }),
    });
  }
  for (const u of users)
    notify(
      db,
      u.id,
      'Your schedule is ready',
      'This week’s schedule is now published.',
      '/schedule',
    );
  return db;
}
