import { Router } from 'express';
import { DateTime } from 'luxon';
import { z } from 'zod';
import { db, assert } from '../db.js';
import { allow, canSeeEmployee, requireDepartment } from '../auth.js';
import { isoDate } from '../../shared/src/index.js';
import { shiftHours } from '../scheduler.js';
export const reportRouter = Router();
reportRouter.get('/notifications', async (req, res) =>
  res.json(
    await db.notification.findMany({
      where: { userId: req.user.id },
      orderBy: { createdAt: 'desc' },
      take: 100,
    }),
  ),
);
reportRouter.post('/notifications/read', async (req, res) => {
  const { id } = z.object({ id: z.string().optional() }).parse(req.body);
  await db.notification.updateMany({
    where: { userId: req.user.id, readAt: null, ...(id ? { id } : {}) },
    data: { readAt: new Date() },
  });
  res.json({ ok: true });
});
reportRouter.get('/reports', allow('ADMIN', 'MANAGER'), async (req, res) => {
  const q = z
    .object({
      start: isoDate,
      end: isoDate,
      departmentId: z.string().optional(),
      format: z.enum(['json', 'csv']).default('json'),
      kind: z.enum(['shifts', 'coverage', 'leave']).default('shifts'),
    })
    .parse(req.query);
  if (q.departmentId) requireDepartment(req.user, q.departmentId);
  const org = await db.organisation.findUniqueOrThrow({ where: { id: 'crewx' } });
  const start = DateTime.fromISO(q.start, { zone: org.timezone }),
    end = DateTime.fromISO(q.end, { zone: org.timezone }).plus({ days: 1 });
  assert(
    start.isValid && end.isValid && end > start && end.diff(start, 'days').days <= 367,
    'Choose a valid reporting range up to one year.',
  );
  const departmentIds = q.departmentId
    ? [q.departmentId]
    : req.user.role === 'MANAGER'
      ? req.user.departmentIds
      : (await db.department.findMany()).map((d) => d.id);
  const [rawEmployees, shifts, rawLeaves, departments] = await Promise.all([
    db.employee.findMany({
      where: { departmentIds: { hasSome: departmentIds } },
      orderBy: { name: 'asc' },
    }),
    db.shift.findMany({
      where: {
        revision: { status: 'PUBLISHED', roster: { departmentId: { in: departmentIds } } },
        start: { lt: end.toJSDate() },
        end: { gt: start.toJSDate() },
      },
      include: {
        assignments: { include: { employee: true } },
        revision: { include: { roster: { include: { department: true } } } },
      },
      orderBy: { start: 'asc' },
    }),
    db.leaveRequest.findMany({
      where: {
        start: { lt: end.toJSDate() },
        end: { gt: start.toJSDate() },
        employee: { departmentIds: { hasSome: departmentIds } },
      },
      include: { employee: true },
    }),
    db.department.findMany({ where: { id: { in: departmentIds } } }),
  ]);
  const employees = rawEmployees.filter((e) => canSeeEmployee(req.user, e)),
    leaves = rawLeaves.filter((l) => canSeeEmployee(req.user, l.employee));
  const clippedHours = (s: any) => {
    const duration = s.end.getTime() - s.start.getTime(),
      overlap =
        Math.min(s.end.getTime(), end.toMillis()) - Math.max(s.start.getTime(), start.toMillis());
    return (
      (shiftHours({
        start: s.start.toISOString(),
        end: s.end.toISOString(),
        breakMinutes: s.breakMinutes,
      }) *
        overlap) /
      duration
    );
  };
  const leaveUsage = (items: typeof leaves) => {
    let days = 0,
      hours = 0;
    for (const leave of items.filter((l) => l.status === 'APPROVED')) {
      const from = DateTime.fromMillis(Math.max(leave.start.getTime(), start.toMillis()), {
        zone: org.timezone,
      });
      const until = DateTime.fromMillis(Math.min(leave.end.getTime(), end.toMillis()), {
        zone: org.timezone,
      });
      if (leave.allDay) days += until.diff(from, 'days').days;
      else hours += until.diff(from, 'hours').hours;
    }
    return { approvedDays: Math.round(days * 10) / 10, approvedHours: Math.round(hours * 10) / 10 };
  };
  const employeeReports = employees.map((e) => {
    const assigned = shifts.filter((s) => s.assignments.some((a) => a.employeeId === e.id));
    return {
      id: e.id,
      name: e.name,
      jobTitle: e.jobTitle,
      active: e.active,
      shifts: assigned.length,
      hours: Math.round(assigned.reduce((n, s) => n + clippedHours(s), 0) * 10) / 10,
      targetHours: e.targetHours,
      leaveRequests: leaves.filter((l) => l.employeeId === e.id && l.status === 'APPROVED').length,
      ...leaveUsage(leaves.filter((l) => l.employeeId === e.id)),
    };
  });
  const coverage = departments.map((d) => {
    const selected = shifts.filter((s) => s.revision.roster.departmentId === d.id),
      required = selected.reduce((n, s) => n + s.requiredCount, 0),
      assigned = selected.reduce((n, s) => n + s.assignments.length, 0);
    return {
      id: d.id,
      name: d.name,
      color: d.color,
      required,
      assigned,
      gaps: required - assigned,
      percentage: required ? Math.round((assigned / required) * 100) : 0,
    };
  });
  const leaveStats = [...new Set([...org.leaveTypes, ...leaves.map((l) => l.type)])].map(
    (type) => ({
      type,
      pending: leaves.filter((l) => l.type === type && l.status === 'PENDING').length,
      approved: leaves.filter((l) => l.type === type && l.status === 'APPROVED').length,
      rejected: leaves.filter((l) => l.type === type && l.status === 'REJECTED').length,
      ...leaveUsage(leaves.filter((l) => l.type === type)),
    }),
  );
  const leaveByDepartment = departments.map((department) => ({
    id: department.id,
    name: department.name,
    ...leaveUsage(leaves.filter((l) => l.employee.departmentIds.includes(department.id))),
  }));
  const totalRequired = coverage.reduce((n, c) => n + c.required, 0),
    totalAssigned = coverage.reduce((n, c) => n + c.assigned, 0);
  const data = {
    start: q.start,
    end: q.end,
    employees: employeeReports,
    coverage,
    leaveStats,
    leaveByDepartment,
    summary: {
      activeEmployees: employees.filter((e) => e.active).length,
      scheduledHours: Math.round(employeeReports.reduce((n, e) => n + e.hours, 0)),
      required: totalRequired,
      assigned: totalAssigned,
      gaps: totalRequired - totalAssigned,
      coverage: totalRequired ? Math.round((totalAssigned / totalRequired) * 100) : 0,
      pendingRequests: leaves.filter((l) => l.status === 'PENDING').length,
    },
  };
  if (q.format === 'csv') {
    let rows: any[][];
    if (q.kind === 'coverage')
      rows = [
        [
          'Department',
          'Required positions',
          'Assigned positions',
          'Unfilled positions',
          'Coverage %',
        ],
        ...coverage.map((c) => [c.name, c.required, c.assigned, c.gaps, c.percentage]),
      ];
    else if (q.kind === 'leave')
      rows = [
        [
          'Employee',
          'Department',
          'Type',
          'Start',
          'End (exclusive)',
          'Status',
          'Approved calendar days in range',
          'Approved timed hours in range',
        ],
        ...leaves.map((l) => [
          l.employee.name,
          departments
            .filter((d) => l.employee.departmentIds.includes(d.id))
            .map((d) => d.name)
            .join('; '),
          l.type,
          DateTime.fromJSDate(l.start).setZone(org.timezone).toISO(),
          DateTime.fromJSDate(l.end).setZone(org.timezone).toISO(),
          l.status,
          leaveUsage([l]).approvedDays,
          leaveUsage([l]).approvedHours,
        ]),
      ];
    else
      rows = [
        ['Employee', 'Job title', 'Shifts', 'Scheduled hours'],
        ...employeeReports.map((e) => [e.name, e.jobTitle, e.shifts, e.hours]),
      ];
    const cell = (v: any) => {
      let s = String(v);
      if (/^[=+@\-\t\r]/.test(s)) s = "'" + s;
      return '"' + s.replaceAll('"', '""') + '"';
    };
    res
      .type('text/csv')
      .attachment(`crewx-${q.kind}-${q.start}.csv`)
      .send(rows.map((r) => r.map(cell).join(',')).join('\r\n'));
  } else res.json(data);
});
