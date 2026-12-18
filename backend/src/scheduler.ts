import { DateTime } from 'luxon';
import type {
  CrewMember,
  SchedulingShift,
  SchedulingLeave,
  SchedulingRules,
  Conflict,
  Gap,
} from '../shared/src/index.js';

const HOUR = 3_600_000;
export const overlaps = (a: number, b: number, c: number, d: number) => a < d && c < b;
export function shiftHours(s: Pick<SchedulingShift, 'start' | 'end' | 'breakMinutes'>) {
  return (Date.parse(s.end) - Date.parse(s.start)) / HOUR - s.breakMinutes / 60;
}
export function weekStart(date: string, zone: string) {
  return DateTime.fromISO(date, { zone }).startOf('week').toISODate()!;
}
export function shiftTimes(date: string, start: string, end: string, zone: string) {
  const a = DateTime.fromISO(`${date}T${start}`, { zone });
  let b = DateTime.fromISO(`${date}T${end}`, { zone });
  if (b <= a) b = b.plus({ days: 1 });
  if (!a.isValid || !b.isValid) throw new Error('Invalid shift date or timezone');
  return { start: a.toUTC().toISO()!, end: b.toUTC().toISO()! };
}

function availabilityCovers(p: CrewMember, s: SchedulingShift, zone: string) {
  let cursor = DateTime.fromISO(s.start, { zone });
  const end = DateTime.fromISO(s.end, { zone });
  while (cursor < end) {
    const date = cursor.toISODate()!,
      midnight = cursor.startOf('day');
    const next = midnight.plus({ days: 1 });
    let until = end < next ? end : next;
    // Availability is expressed in local wall time. Split at an offset transition so
    // a repeated or skipped DST hour does not shift the employee's working windows.
    if (until.minus({ milliseconds: 1 }).offset !== cursor.offset) {
      let low = cursor.toMillis(),
        high = until.toMillis() - 1;
      while (high - low > 1) {
        const middle = Math.floor((low + high) / 2);
        if (DateTime.fromMillis(middle, { zone }).offset === cursor.offset) low = middle;
        else high = middle;
      }
      until = DateTime.fromMillis(high, { zone });
    }
    const pattern = [...p.availability]
      .sort((a, b) => b.effectiveFrom.localeCompare(a.effectiveFrom))
      .find((x) => x.effectiveFrom <= date);
    if (!pattern) return false;
    const minute = (v: string) => {
      const [h, m] = v.split(':').map(Number);
      return h * 60 + m;
    };
    const begin = cursor.hour * 60 + cursor.minute + cursor.second / 60,
      finish = begin + until.diff(cursor, 'minutes').minutes;
    const exceptions = pattern.exceptions.filter((x) => x.date === date);
    const positive = exceptions.filter((x) => x.available);
    const windows = (
      positive.length ? positive : pattern.weekly.filter((x) => x.day === cursor.weekday)
    )
      .map((x) => [minute(x.start), minute(x.end)])
      .sort((a, b) => a[0] - b[0]);
    if (
      exceptions.some(
        (x) => !x.available && overlaps(begin, finish, minute(x.start), minute(x.end)),
      )
    )
      return false;
    let covered = begin;
    for (const [a, b] of windows) {
      if (a <= covered && b > covered) covered = b;
    }
    if (covered < finish) return false;
    cursor = until;
  }
  return true;
}

interface Meta {
  start: number;
  end: number;
  day: number;
  week: string;
  weeks: Map<string, number>;
  night: boolean;
  weekend: boolean;
}
class Context {
  meta = new Map<string, Meta>();
  fixed = new Map<string, string | null>();
  constructor(
    public shifts: SchedulingShift[],
    public people: CrewMember[],
    public leaves: SchedulingLeave[],
    public rules: SchedulingRules,
  ) {
    for (const s of shifts) {
      const start = DateTime.fromISO(s.start, { zone: rules.timezone }),
        end = DateTime.fromISO(s.end, { zone: rules.timezone });
      const weeks = new Map<string, number>();
      let cursor = start;
      while (cursor < end) {
        const week = cursor.startOf('week'),
          next = week.plus({ weeks: 1 });
        const until = next < end ? next : end;
        weeks.set(
          week.toISODate()!,
          until.diff(cursor, 'hours').hours * (shiftHours(s) / end.diff(start, 'hours').hours),
        );
        cursor = until;
      }
      this.meta.set(s.id, {
        start: start.toMillis(),
        end: end.toMillis(),
        day: Math.floor(Date.UTC(start.year, start.month - 1, start.day) / 86400000),
        week: start.startOf('week').toISODate()!,
        weeks,
        night: start.hour >= 20 || start.hour < 6,
        weekend: start.weekday >= 6,
      });
    }
  }
  assigned(p: CrewMember, except?: string) {
    return this.shifts.filter(
      (s) => s.id !== except && s.assignments.some((a) => a.employeeId === p.id),
    );
  }
  reason(p: CrewMember, s: SchedulingShift): string | null {
    const key = `${p.id}:${s.id}`;
    let fixed = this.fixed.get(key);
    if (fixed === undefined) {
      const m = this.meta.get(s.id)!;
      fixed = !p.active
        ? 'INACTIVE'
        : !p.departmentIds.includes(s.departmentId)
          ? 'DEPARTMENT'
          : s.requiredSkills.some((x) => !p.skills.includes(x))
            ? 'SKILLS'
            : this.leaves.some(
                  (l) =>
                    l.employeeId === p.id &&
                    overlaps(m.start, m.end, Date.parse(l.start), Date.parse(l.end)),
                )
              ? 'LEAVE'
              : !availabilityCovers(p, s, this.rules.timezone)
                ? 'AVAILABILITY'
                : null;
      this.fixed.set(key, fixed);
    }
    if (fixed) return fixed;
    const m = this.meta.get(s.id)!,
      others = this.assigned(p, s.id),
      hours = new Map(m.weeks),
      days = new Set([m.day]);
    for (const other of others) {
      const n = this.meta.get(other.id)!;
      if (overlaps(m.start, m.end, n.start, n.end)) return 'OVERLAP';
      const rest = Math.max(m.start - n.end, n.start - m.end) / HOUR;
      if (rest < this.rules.minRestHours) return 'REST';
      for (const [w, h] of n.weeks) hours.set(w, (hours.get(w) || 0) + h);
      days.add(n.day);
    }
    for (const w of m.weeks.keys())
      if ((hours.get(w) || 0) > Math.min(p.maxWeeklyHours, this.rules.maxWeeklyHours) + 0.001)
        return 'WEEKLY_HOURS';
    let run = 1;
    for (let d = m.day - 1; days.has(d); d--) run++;
    for (let d = m.day + 1; days.has(d); d++) run++;
    if (run > this.rules.maxConsecutiveDays) return 'CONSECUTIVE_DAYS';
    return null;
  }
  score(p: CrewMember, s: SchedulingShift) {
    const m = this.meta.get(s.id)!;
    let hours = 0,
      night = 0,
      weekend = 0;
    for (const a of this.assigned(p, s.id)) {
      const n = this.meta.get(a.id)!;
      hours += n.weeks.get(m.week) || 0;
      if (n.night) night++;
      if (n.weekend) weekend++;
    }
    return (
      (hours / Math.max(p.targetHours, 1)) * 100 +
      (m.night ? night * 3 : 0) +
      (m.weekend ? weekend * 2 : 0)
    );
  }
}
export const reasonLabels: Record<string, string> = {
  INACTIVE: 'Employee is inactive',
  DEPARTMENT: 'Employee is not in this department',
  SKILLS: 'Required skills are missing',
  LEAVE: 'Conflicts with approved leave',
  AVAILABILITY: 'Outside approved availability',
  OVERLAP: 'Overlaps another assignment',
  REST: 'Insufficient rest between shifts',
  WEEKLY_HOURS: 'Exceeds the weekly hours limit',
  CONSECUTIVE_DAYS: 'Exceeds consecutive working-day limit',
  DUPLICATE: 'Employee is assigned twice',
  CAPACITY: 'Assignments exceed required coverage',
  UNKNOWN: 'Employee record is missing',
};
export function validateSchedule(
  shifts: SchedulingShift[],
  people: CrewMember[],
  leaves: SchedulingLeave[],
  rules: SchedulingRules,
  external: SchedulingShift[] = [],
) {
  const ctx = new Context([...external, ...shifts], people, leaves, rules),
    conflicts: Conflict[] = [],
    gaps: Gap[] = [];
  for (const s of shifts) {
    const seen = new Set<string>();
    for (const a of s.assignments) {
      const p = people.find((x) => x.id === a.employeeId);
      const code = seen.has(a.employeeId) ? 'DUPLICATE' : !p ? 'UNKNOWN' : ctx.reason(p, s);
      if (code)
        conflicts.push({
          shiftId: s.id,
          employeeId: a.employeeId,
          code,
          message: reasonLabels[code],
        });
      seen.add(a.employeeId);
    }
    if (s.assignments.length > s.requiredCount)
      conflicts.push({
        shiftId: s.id,
        employeeId: '',
        code: 'CAPACITY',
        message: reasonLabels.CAPACITY,
      });
    if (s.assignments.length < s.requiredCount) {
      const reasons: Record<string, number> = {};
      for (const p of people.filter((x) => x.departmentIds.includes(s.departmentId))) {
        const code = ctx.reason(p, s) || 'AVAILABLE';
        reasons[code] = (reasons[code] || 0) + 1;
      }
      gaps.push({ shiftId: s.id, missing: s.requiredCount - s.assignments.length, reasons });
    }
  }
  return { conflicts, gaps };
}
export function eligibleEmployees(
  s: SchedulingShift,
  shifts: SchedulingShift[],
  people: CrewMember[],
  leaves: SchedulingLeave[],
  rules: SchedulingRules,
) {
  const ctx = new Context(shifts, people, leaves, rules);
  return people
    .filter((p) => p.departmentIds.includes(s.departmentId))
    .map((p) => {
      const code = ctx.reason(p, s);
      return {
        id: p.id,
        name: p.name,
        eligible: !code,
        reason: code ? reasonLabels[code] : null,
        score: ctx.score(p, s),
      };
    })
    .sort(
      (a, b) =>
        Number(b.eligible) - Number(a.eligible) || a.score - b.score || a.id.localeCompare(b.id),
    );
}

export function generateSchedule(
  input: SchedulingShift[],
  people: CrewMember[],
  leaves: SchedulingLeave[],
  rules: SchedulingRules,
  external: SchedulingShift[] = [],
) {
  const started = performance.now(),
    shifts = structuredClone(input),
    ctx = new Context([...external, ...shifts], people, leaves, rules);
  const eligible = (s: SchedulingShift) =>
    people
      .filter((p) => !s.assignments.some((a) => a.employeeId === p.id) && !ctx.reason(p, s))
      .sort((a, b) => ctx.score(a, s) - ctx.score(b, s) || a.id.localeCompare(b.id));
  const ordered = shifts
    .map((s) => ({ s, count: eligible(s).length }))
    .sort(
      (a, b) =>
        a.count - b.count || a.s.start.localeCompare(b.s.start) || a.s.id.localeCompare(b.s.id),
    )
    .map((x) => x.s);
  for (const s of ordered) {
    while (s.assignments.length < s.requiredCount) {
      const p = eligible(s)[0];
      if (!p) break;
      s.assignments.push({ employeeId: p.id, locked: false });
    }
  }
  // Bounded augmenting moves: move one unlocked assignment to free a scarce candidate.
  let attempts = 0;
  for (const gap of ordered.filter((s) => s.assignments.length < s.requiredCount)) {
    for (const from of ordered) {
      if (from.id === gap.id || attempts >= 500 || performance.now() - started > 3000) break;
      for (const a of [...from.assignments]) {
        if (a.locked || gap.assignments.some((x) => x.employeeId === a.employeeId)) continue;
        if (++attempts > 500) break;
        const p = people.find((x) => x.id === a.employeeId)!;
        from.assignments = from.assignments.filter((x) => x !== a);
        if (!ctx.reason(p, gap)) {
          gap.assignments.push({ ...a, locked: false });
          const replacement = eligible(from)[0];
          if (replacement) {
            from.assignments.push({ employeeId: replacement.id, locked: false });
            break;
          }
          gap.assignments = gap.assignments.filter((x) => x.employeeId !== p.id);
        }
        from.assignments.push(a);
      }
      if (gap.assignments.length >= gap.requiredCount) break;
    }
  }
  return {
    shifts,
    ...validateSchedule(shifts, people, leaves, rules, external),
    durationMs: Math.round(performance.now() - started),
  };
}
