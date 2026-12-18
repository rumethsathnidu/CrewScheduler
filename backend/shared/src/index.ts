import { z } from 'zod';
import { DateTime } from 'luxon';
export * from './roles.js';
export const isoDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .refine((value) => DateTime.fromISO(value).isValid, 'Enter a valid calendar date');
export const time = z.string().regex(/^(?:[01]\d|2[0-3]):[0-5]\d$|^24:00$/);
export const weeklySchema = z
  .array(
    z
      .object({ day: z.number().int().min(1).max(7), start: time, end: time })
      .refine(
        (x) => x.end > x.start,
        'Availability must end after it starts. Split overnight availability across two days.',
      ),
  )
  .max(28);
export const exceptionsSchema = z
  .array(
    z
      .object({ date: isoDate, start: time, end: time, available: z.boolean() })
      .refine((x) => x.end > x.start, 'End must follow start'),
  )
  .max(366);
export const availabilitySchema = z.object({
  effectiveFrom: isoDate,
  weekly: weeklySchema,
  exceptions: exceptionsSchema,
  note: z.string().max(1000).default(''),
});
export const employeeSchema = z.object({
  name: z.string().trim().min(2).max(100),
  email: z.string().email(),
  jobTitle: z.string().trim().min(2).max(100),
  departmentIds: z.array(z.string()).min(1),
  skills: z.array(z.string().trim().min(1).max(60)).max(30),
  targetHours: z.number().min(1).max(80),
  maxWeeklyHours: z.number().min(1).max(80),
  active: z.boolean().default(true),
});
export const templateSchema = z.object({
  departmentId: z.string(),
  name: z.string().trim().min(1).max(100),
  startTime: time,
  endTime: time,
  breakMinutes: z.number().int().min(0).max(240),
  requiredCount: z.number().int().min(1).max(100),
  requiredSkills: z.array(z.string().trim().min(1)).max(20),
  days: z.array(z.number().int().min(1).max(7)).min(1),
});
export const settingsSchema = z.object({
  name: z.string().trim().min(2).max(100),
  timezone: z.string().min(1),
  maxWeeklyHours: z.number().min(1).max(80),
  minRestHours: z.number().min(0).max(48),
  maxConsecutiveDays: z.number().int().min(1).max(14),
  leaveTypes: z.array(z.string().trim().min(1).max(60)).min(1).max(20),
});
export interface WeeklyWindow {
  day: number;
  start: string;
  end: string;
}
export interface AvailabilityException {
  date: string;
  start: string;
  end: string;
  available: boolean;
}
export interface AvailabilityPattern {
  effectiveFrom: string;
  weekly: WeeklyWindow[];
  exceptions: AvailabilityException[];
}
export interface CrewMember {
  id: string;
  name: string;
  active: boolean;
  departmentIds: string[];
  skills: string[];
  targetHours: number;
  maxWeeklyHours: number;
  availability: AvailabilityPattern[];
}
export interface AssignmentInput {
  employeeId: string;
  locked: boolean;
}
export interface SchedulingShift {
  id: string;
  key: string;
  departmentId: string;
  name: string;
  start: string;
  end: string;
  breakMinutes: number;
  requiredCount: number;
  requiredSkills: string[];
  assignments: AssignmentInput[];
}
export interface SchedulingLeave {
  employeeId: string;
  start: string;
  end: string;
}
export interface SchedulingRules {
  timezone: string;
  maxWeeklyHours: number;
  minRestHours: number;
  maxConsecutiveDays: number;
}
export interface Conflict {
  shiftId: string;
  employeeId: string;
  code: string;
  message: string;
}
export interface Gap {
  shiftId: string;
  missing: number;
  reasons: Record<string, number>;
}
