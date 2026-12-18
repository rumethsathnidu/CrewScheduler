import { DateTime } from 'luxon';
import type { Demo } from './data';
import type { Department, Employee, Report, RequestItem } from '../types';

export function report(
  db: Demo,
  departments: Department[],
  employees: Employee[],
  start: string,
  end: string,
): Report {
  const zone = db.organisation.timezone,
    from = DateTime.fromISO(start, { zone }).toMillis(),
    until = DateTime.fromISO(end, { zone }).plus({ days: 1 }).toMillis();
  if (!(until > from)) throw new Error('Choose a valid report period.');
  const duration = (a: string, b: string) =>
    Math.max(0, Math.min(until, Date.parse(b)) - Math.max(from, Date.parse(a))) / 3600000;
  const shifts = db.revisions
    .filter(
      (r) => r.status === 'PUBLISHED' && departments.some((d) => d.id === r.roster.departmentId),
    )
    .flatMap((r) => r.shifts)
    .filter((s) => duration(s.start, s.end) > 0);
  const leaves = db.requests.filter(
    (x) => x.type && employees.some((e) => e.id === x.employeeId) && duration(x.start!, x.end!) > 0,
  );
  function usage(items: RequestItem[]) {
    let approvedDays = 0,
      approvedHours = 0;
    for (const x of items.filter((x) => x.status === 'APPROVED')) {
      const hours = duration(x.start!, x.end!);
      if (x.allDay) approvedDays += hours / 24;
      else approvedHours += hours;
    }
    return { approvedDays, approvedHours };
  }
  const rows = employees.map((e) => {
    const assigned = shifts.filter((s) => s.assignments.some((a) => a.employeeId === e.id));
    const mine = leaves.filter((x) => x.employeeId === e.id);
    const hours = assigned.reduce(
      (n, s) =>
        n +
        duration(s.start, s.end) *
          (1 - (s.breakMinutes * 60000) / (Date.parse(s.end) - Date.parse(s.start))),
      0,
    );
    return {
      id: e.id,
      name: e.name,
      jobTitle: e.jobTitle,
      active: e.active,
      targetHours: e.targetHours,
      shifts: assigned.length,
      hours: Math.round(hours * 10) / 10,
      leaveRequests: mine.filter((x) => x.status === 'APPROVED').length,
      ...usage(mine),
    };
  });
  const coverage = departments.map((d) => {
    const items = shifts.filter((s) => s.departmentId === d.id),
      required = items.reduce((n, s) => n + s.requiredCount, 0),
      assigned = items.reduce((n, s) => n + s.assignments.length, 0);
    return {
      ...d,
      required,
      assigned,
      gaps: required - assigned,
      percentage: required ? Math.round((assigned * 100) / required) : 0,
    };
  });
  const required = coverage.reduce((n, x) => n + x.required, 0),
    assigned = coverage.reduce((n, x) => n + x.assigned, 0);
  return {
    start,
    end,
    employees: rows,
    coverage,
    summary: {
      required,
      assigned,
      gaps: required - assigned,
      coverage: required ? Math.round((assigned * 100) / required) : 0,
      activeEmployees: employees.filter((e) => e.active).length,
      scheduledHours: Math.round(rows.reduce((n, e) => n + e.hours, 0)),
      pendingRequests: leaves.filter((x) => x.status === 'PENDING').length,
    },
    leaveStats: db.organisation.leaveTypes.map((type) => {
      const items = leaves.filter((x) => x.type === type),
        count = (status: string) => items.filter((x) => x.status === status).length;
      return {
        type,
        pending: count('PENDING'),
        approved: count('APPROVED'),
        rejected: count('REJECTED'),
        ...usage(items),
      };
    }),
    leaveByDepartment: departments.map((d) => ({
      ...d,
      ...usage(leaves.filter((x) => x.employee.departmentIds.includes(d.id))),
    })),
  };
}
export function download(data: Report, kind: string) {
  const rows =
    kind === 'coverage' ? data.coverage : kind === 'leave' ? data.leaveStats : data.employees;
  if (!rows.length) return;
  const lines = [Object.keys(rows[0]), ...rows.map((row) => Object.values(row))];
  const csv = lines
    .map((row) =>
      row
        .map((value) => {
          const text = String(value).replaceAll('"', '""');
          return '"' + (/^[=+@\-\t\r]/.test(text) ? "'" : '') + text + '"';
        })
        .join(','),
    )
    .join('\r\n');
  const link = document.createElement('a');
  link.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
  link.download = 'crewx-' + kind + '.csv';
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}
