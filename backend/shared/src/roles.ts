export const roles = ['ADMIN', 'MANAGER', 'EMPLOYEE'] as const;
export type Role = (typeof roles)[number];
export const roleNames: Record<Role, string> = {
  ADMIN: 'System Admin',
  MANAGER: 'Manager',
  EMPLOYEE: 'Employee',
};
