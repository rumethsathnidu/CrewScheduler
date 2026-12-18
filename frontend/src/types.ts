import type { Role } from '@crewx/shared';

export interface User {
  id: string;
  name: string;
  email: string;
  role: Role;
  departmentIds: string[];
  employeeId: string | null;
  active: boolean;
}
export interface Department {
  id: string;
  name: string;
  color: string;
}
export interface Organisation {
  id: string;
  name: string;
  timezone: string;
  maxWeeklyHours: number;
  minRestHours: number;
  maxConsecutiveDays: number;
  leaveTypes: string[];
}
export interface Bootstrap {
  organisation: Organisation;
  departments: Department[];
  serverTime: string;
}
export interface Employee {
  id: string;
  code: string;
  name: string;
  email: string;
  jobTitle: string;
  departmentIds: string[];
  skills: string[];
  targetHours: number;
  maxWeeklyHours: number;
  active: boolean;
  availability: {
    effectiveFrom: string;
    weekly: { day: number; start: string; end: string }[];
    exceptions: { date: string; start: string; end: string; available: boolean }[];
  }[];
}
export interface Shift {
  id: string;
  key: string;
  departmentId: string;
  name: string;
  start: string;
  end: string;
  breakMinutes: number;
  requiredCount: number;
  requiredSkills: string[];
  assignments: { employeeId: string; locked: boolean }[];
}
export interface Revision {
  id: string;
  rosterId: string;
  status: 'DRAFT' | 'PUBLISHED';
  version: number;
  roster: { id: string; weekStart: string; departmentId: string; department: Department };
  shifts: Shift[];
  gapAcknowledgement: string | null;
}
export interface RequestItem {
  id: string;
  employeeId: string;
  employee: Employee;
  type?: string;
  start?: string;
  end?: string;
  allDay?: boolean;
  effectiveFrom?: string;
  weekly?: { day: number; start: string; end: string }[];
  exceptions?: { date: string; start: string; end: string; available: boolean }[];
  note: string;
  status: string;
  decisionNote: string | null;
  version: number;
  createdAt: string;
}
export interface Notification {
  id: string;
  title: string;
  message: string;
  link: string;
  readAt: string | null;
  createdAt: string;
}
export interface Report {
  start: string;
  end: string;
  summary: {
    activeEmployees: number;
    scheduledHours: number;
    required: number;
    assigned: number;
    gaps: number;
    coverage: number;
    pendingRequests: number;
  };
  employees: {
    id: string;
    name: string;
    jobTitle: string;
    active: boolean;
    shifts: number;
    hours: number;
    targetHours: number;
    leaveRequests: number;
    approvedDays: number;
    approvedHours: number;
  }[];
  coverage: {
    id: string;
    name: string;
    color: string;
    required: number;
    assigned: number;
    gaps: number;
    percentage: number;
  }[];
  leaveStats: {
    type: string;
    pending: number;
    approved: number;
    rejected: number;
    approvedDays: number;
    approvedHours: number;
  }[];
  leaveByDepartment: { id: string; name: string; approvedDays: number; approvedHours: number }[];
}
