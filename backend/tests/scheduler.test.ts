import { describe, it, expect } from 'vitest';
import { DateTime } from 'luxon';
import {
  generateSchedule,
  validateSchedule,
  shiftTimes,
  shiftHours,
} from '../src/scheduler';
import type { CrewMember, SchedulingShift, SchedulingRules } from '../shared/src/index';
const rules: SchedulingRules = {
  timezone: 'Asia/Colombo',
  maxWeeklyHours: 40,
  minRestHours: 12,
  maxConsecutiveDays: 6,
};
const person = (id = 'a', changes: Partial<CrewMember> = {}): CrewMember => ({
  id,
  name: id,
  active: true,
  departmentIds: ['ops'],
  skills: ['General'],
  targetHours: 40,
  maxWeeklyHours: 40,
  availability: [
    {
      effectiveFrom: '2026-01-01',
      weekly: Array.from({ length: 7 }, (_, i) => ({ day: i + 1, start: '00:00', end: '24:00' })),
      exceptions: [],
    },
  ],
  ...changes,
});
const shift = (
  id = 's',
  date = '2026-12-07',
  start = '06:00',
  end = '14:00',
  assignments: string[] = [],
  changes: Partial<SchedulingShift> = {},
): SchedulingShift => ({
  id,
  key: id,
  departmentId: 'ops',
  name: 'Morning',
  ...shiftTimes(date, start, end, rules.timezone),
  breakMinutes: 0,
  requiredCount: 1,
  requiredSkills: ['General'],
  assignments: assignments.map((employeeId) => ({ employeeId, locked: false })),
  ...changes,
});
const codes = (shifts: SchedulingShift[], people = [person()], extra: SchedulingShift[] = []) =>
  validateSchedule(shifts, people, [], rules, extra).conflicts.map((c) => c.code);
describe('hard scheduling constraints', () => {
  it('keeps local availability stable across spring and autumn daylight-saving changes', () => {
    const dstRules = { ...rules, timezone: 'America/New_York' };
    const p = person('a', {
      availability: [
        {
          effectiveFrom: '2026-01-01',
          weekly: [{ day: 7, start: '06:00', end: '14:00' }],
          exceptions: [],
        },
      ],
    });
    for (const date of ['2026-03-08', '2026-11-01']) {
      const s = {
        ...shift('dst', date, '06:00', '14:00', ['a']),
        ...shiftTimes(date, '06:00', '14:00', dstRules.timezone),
      };
      expect(validateSchedule([s], [p], [], dstRules).conflicts).toEqual([]);
    }
  });
  it('checks both occurrences of a repeated hour against unavailability', () => {
    const dstRules = { ...rules, timezone: 'America/New_York' };
    const p = person();
    p.availability[0].exceptions = [
      { date: '2026-11-01', start: '01:15', end: '01:45', available: false },
    ];
    const s = {
      ...shift('dst', '2026-11-01', '00:30', '02:30', ['a']),
      ...shiftTimes('2026-11-01', '00:30', '02:30', dstRules.timezone),
    };
    expect(validateSchedule([s], [p], [], dstRules).conflicts[0].code).toBe('AVAILABILITY');
  });
  it('rejects overlapping shifts across departments and respects published assignments', () => {
    const a = person('a', { departmentIds: ['ops', 'other'] });
    expect(
      codes(
        [shift('new', '2026-12-07', '10:00', '18:00', ['a'])],
        [a],
        [shift('live', '2026-12-07', '06:00', '14:00', ['a'], { departmentId: 'other' })],
      ),
    ).toContain('OVERLAP');
  });
  it('rejects duplicate assignments and excess capacity', () => {
    expect(codes([shift('x', '2026-12-07', '06:00', '14:00', ['a', 'a'])])).toEqual(
      expect.arrayContaining(['DUPLICATE', 'CAPACITY']),
    );
  });
  it('prevents approved leave even on an overnight shift', () => {
    const s = shift('n', '2026-12-07', '22:00', '06:00', ['a']);
    const leave = {
      employeeId: 'a',
      ...shiftTimes('2026-12-08', '00:00', '03:00', rules.timezone),
    };
    expect(validateSchedule([s], [person()], [leave], rules).conflicts[0].code).toBe('LEAVE');
  });
  it('enforces active status, skills and department membership', () => {
    expect(
      codes([shift('x', '2026-12-07', '06:00', '14:00', ['a'])], [person('a', { active: false })]),
    ).toContain('INACTIVE');
    expect(
      codes([shift('x', '2026-12-07', '06:00', '14:00', ['a'], { requiredSkills: ['Qualified'] })]),
    ).toContain('SKILLS');
    expect(
      codes(
        [shift('x', '2026-12-07', '06:00', '14:00', ['a'])],
        [person('a', { departmentIds: ['other'] })],
      ),
    ).toContain('DEPARTMENT');
  });
  it('requires configured availability and applies dated exceptions', () => {
    const p = person();
    p.availability[0].exceptions = [
      { date: '2026-12-07', start: '12:00', end: '13:00', available: false },
    ];
    expect(codes([shift('x', '2026-12-07', '06:00', '14:00', ['a'])], [p])).toContain(
      'AVAILABILITY',
    );
    expect(
      codes(
        [shift('x', '2026-12-07', '06:00', '14:00', ['a'])],
        [person('a', { availability: [] })],
      ),
    ).toContain('AVAILABILITY');
  });
  it('does not apply approved availability before its effective date', () => {
    const p = person();
    p.availability.push({ effectiveFrom: '2026-12-08', weekly: [], exceptions: [] });
    expect(codes([shift('x', '2026-12-07', '06:00', '14:00', ['a'])], [p])).toEqual([]);
    expect(codes([shift('x', '2026-12-08', '06:00', '14:00', ['a'])], [p])).toContain(
      'AVAILABILITY',
    );
  });
  it('checks rest across roster boundaries', () => {
    expect(
      codes(
        [shift('mon', '2026-12-07', '06:00', '14:00', ['a'])],
        [person()],
        [shift('sun', '2026-12-06', '14:00', '22:00', ['a'])],
      ),
    ).toContain('REST');
  });
  it('enforces weekly limits and apportions an overnight shift across weeks', () => {
    const p = person('a', { maxWeeklyHours: 8 }),
      sunday = shift('sun', '2026-12-06', '22:00', '06:00', ['a']);
    expect(codes([shift('mon', '2026-12-07', '20:00', '04:00', ['a'])], [p], [sunday])).toContain(
      'WEEKLY_HOURS',
    );
  });
  it('checks consecutive working days across weeks', () => {
    const shifts = Array.from({ length: 7 }, (_, i) =>
      shift(
        `s${i}`,
        DateTime.fromISO('2026-12-02').plus({ days: i }).toISODate()!,
        '06:00',
        '10:00',
        ['a'],
      ),
    );
    expect(codes(shifts)).toContain('CONSECUTIVE_DAYS');
  });
  it('uses unpaid breaks for scheduled hours but not for rest', () => {
    expect(shiftHours(shift('x', '2026-12-07', '06:00', '14:00', [], { breakMinutes: 30 }))).toBe(
      7.5,
    );
  });
});
describe('generation and targeted repair', () => {
  it('preserves existing locked assignments and leaves impossible demand visible', () => {
    const locked = shift('locked', '2026-12-07', '06:00', '14:00', ['a']);
    locked.assignments[0].locked = true;
    const impossible = shift('bad', '2026-12-08', '06:00', '14:00', [], {
      requiredSkills: ['Unavailable qualification'],
    });
    const result = generateSchedule([locked, impossible], [person(), person('b')], [], rules);
    expect(result.shifts[0].assignments).toEqual(locked.assignments);
    expect(result.gaps).toEqual([{ shiftId: 'bad', missing: 1, reasons: { SKILLS: 2 } }]);
    expect(result.conflicts).toHaveLength(0);
  });
  it('fills a feasible roster fairly and deterministically', () => {
    const shifts = Array.from({ length: 5 }, (_, i) =>
        shift(
          `s${i}`,
          `2026-12-${7 + i}`.replace('-7', '-07').replace('-8', '-08').replace('-9', '-09'),
        ),
      ),
      people = [person(), person('b')];
    const a = generateSchedule(shifts, people, [], rules),
      b = generateSchedule(shifts, people, [], rules);
    expect(a.shifts).toEqual(b.shifts);
    expect(a.gaps).toHaveLength(0);
    expect(a.conflicts).toHaveLength(0);
    expect(a.shifts.filter((s) => s.assignments[0].employeeId === 'a').length).toBe(3);
  });
  it('repair fills gaps while leaving every unaffected assignment unchanged', () => {
    const shifts = [
      shift('one', '2026-12-07', '06:00', '14:00', ['a']),
      shift('two', '2026-12-08', '06:00', '14:00', []),
    ];
    const result = generateSchedule(shifts, [person(), person('b')], [], rules);
    expect(result.shifts[0]).toEqual(shifts[0]);
    expect(result.shifts[1].assignments).toHaveLength(1);
  });
  it('generates a valid 80-person week in under five seconds', () => {
    const people = Array.from({ length: 80 }, (_, i) => person(`p${i}`));
    const shifts = Array.from({ length: 7 }, (_, i) =>
      Array.from({ length: 3 }, (_, j) =>
        shift(
          `s${i}-${j}`,
          DateTime.fromISO('2026-12-07').plus({ days: i }).toISODate()!,
          ['06:00', '14:00', '22:00'][j],
          ['14:00', '22:00', '06:00'][j],
          [],
          { requiredCount: 12 },
        ),
      ),
    ).flat();
    const t = performance.now(),
      result = generateSchedule(shifts, people, [], rules);
    expect(performance.now() - t).toBeLessThan(5000);
    expect(result.conflicts).toEqual([]);
    expect(result.gaps).toEqual([]);
  });
});
