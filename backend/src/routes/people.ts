import { Router } from 'express';
import { z } from 'zod';
import { DateTime } from 'luxon';
import { employeeSchema, roles, settingsSchema, templateSchema } from '../../shared/src/index.js';
import { db, assert, transact, type Tx } from '../db.js';
import { allow, employeeScope, hashPassword, publicUser, requireDepartment } from '../auth.js';
import { audit, repairEmployee, invalidateManagers, makeShiftData } from '../domain.js';
export const peopleRouter = Router();
peopleRouter.get('/bootstrap', async (req, res) => {
  const org = await db.organisation.findUniqueOrThrow({ where: { id: 'crewx' } });
  const departments = await db.department.findMany({ orderBy: { name: 'asc' } });
  const own = req.user.employeeId
    ? await db.employee.findUnique({ where: { id: req.user.employeeId } })
    : null;
  res.json({
    organisation: org,
    departments: departments.filter(
      (d) =>
        req.user.role === 'ADMIN' ||
        (req.user.role === 'MANAGER' && req.user.departmentIds.includes(d.id)) ||
        own?.departmentIds.includes(d.id),
    ),
    serverTime: new Date().toISOString(),
  });
});
peopleRouter.get('/employees', async (req, res) => {
  const employees = await db.employee.findMany({
    where: employeeScope(req.user),
    include: { availability: true },
    orderBy: { name: 'asc' },
  });
  res.json(employees);
});
peopleRouter.post('/employees', allow('ADMIN'), async (req, res) => {
  const data = employeeSchema.parse(req.body);
  const result = await transact(async (tx) => {
    assert(
      (await tx.department.count({ where: { id: { in: data.departmentIds } } })) ===
        new Set(data.departmentIds).size,
      'Unknown department.',
    );
    const count = await tx.employee.count();
    const e = await tx.employee.create({
      data: {
        ...data,
        email: data.email.toLowerCase(),
        code: `CX-${String(count + 1).padStart(4, '0')}`,
      },
    });
    await audit(tx, req.user, 'employee.created', 'employee', e.id, { name: e.name });
    return e;
  });
  res.status(201).json(result);
});
peopleRouter.patch('/employees/:id', allow('ADMIN'), async (req, res) => {
  const data = employeeSchema.parse(req.body);
  const result = await transact(async (tx) => {
    assert(
      (await tx.department.count({ where: { id: { in: data.departmentIds } } })) ===
        new Set(data.departmentIds).size,
      'Unknown department.',
    );
    const e = await tx.employee.update({
      where: { id: String(req.params.id) },
      data: { ...data, email: data.email.toLowerCase() },
    });
    if (!e.active) {
      assert(req.user.employeeId !== e.id, 'You cannot archive your own linked employee record.');
      await tx.user.updateMany({ where: { employeeId: e.id }, data: { active: false } });
      const u = await tx.user.findUnique({ where: { employeeId: e.id } });
      if (u) await tx.session.deleteMany({ where: { userId: u.id } });
    }
    const repair = await repairEmployee(tx, req.user, e.id);
    await audit(tx, req.user, 'employee.updated', 'employee', e.id, {
      name: e.name,
      active: e.active,
      repair,
    });
    await invalidateManagers(tx);
    return e;
  });
  res.json(result);
});
peopleRouter.get('/templates', allow('ADMIN', 'MANAGER'), async (req, res) => {
  const items = await db.shiftTemplate.findMany({
    where: req.user.role === 'MANAGER' ? { departmentId: { in: req.user.departmentIds } } : {},
    include: { department: true },
    orderBy: { startTime: 'asc' },
  });
  res.json(items);
});
peopleRouter.post('/templates', allow('ADMIN', 'MANAGER'), async (req, res) => {
  const data = templateSchema.parse(req.body);
  requireDepartment(req.user, data.departmentId);
  const result = await transact(async (tx) => {
    const org = await tx.organisation.findUniqueOrThrow({ where: { id: 'crewx' } });
    makeShiftData('2026-12-07', data, org.timezone);
    const t = await tx.shiftTemplate.create({ data });
    await audit(
      tx,
      req.user,
      'template.created',
      'template',
      t.id,
      { name: t.name },
      t.departmentId,
    );
    return t;
  });
  res.status(201).json(result);
});
peopleRouter.patch('/templates/:id', allow('ADMIN', 'MANAGER'), async (req, res) => {
  const data = templateSchema.parse(req.body);
  const result = await transact(async (tx) => {
    const old = await tx.shiftTemplate.findUniqueOrThrow({ where: { id: String(req.params.id) } });
    requireDepartment(req.user, old.departmentId);
    requireDepartment(req.user, data.departmentId);
    const org = await tx.organisation.findUniqueOrThrow({ where: { id: 'crewx' } });
    makeShiftData('2026-12-07', data, org.timezone);
    const t = await tx.shiftTemplate.update({ where: { id: old.id }, data });
    await audit(
      tx,
      req.user,
      'template.updated',
      'template',
      t.id,
      { name: t.name },
      t.departmentId,
    );
    return t;
  });
  res.json(result);
});
peopleRouter.delete('/templates/:id', allow('ADMIN', 'MANAGER'), async (req, res) => {
  await transact(async (tx) => {
    const t = await tx.shiftTemplate.findUniqueOrThrow({ where: { id: String(req.params.id) } });
    requireDepartment(req.user, t.departmentId);
    await tx.shiftTemplate.delete({ where: { id: t.id } });
    await audit(tx, req.user, 'template.deleted', 'template', t.id, {}, t.departmentId);
  });
  res.json({ ok: true });
});
peopleRouter.post('/departments', allow('ADMIN'), async (req, res) => {
  const data = z
    .object({
      name: z.string().trim().min(2).max(80),
      color: z.enum(['sage', 'blue', 'rose', 'amber']),
    })
    .parse(req.body);
  const d = await db.department.create({ data });
  res.status(201).json(d);
});
peopleRouter.patch('/settings', allow('ADMIN'), async (req, res) => {
  const data = settingsSchema.parse(req.body);
  assert(DateTime.now().setZone(data.timezone).isValid, 'Unknown timezone.');
  const result = await transact(async (tx) => {
    const current = await tx.organisation.findUniqueOrThrow({ where: { id: 'crewx' } });
    if (data.timezone !== current.timezone)
      assert(
        (await tx.roster.count()) === 0,
        'Timezone cannot change after rosters exist. Create a new organisation database to migrate timezones.',
      );
    const org = await tx.organisation.update({ where: { id: 'crewx' }, data });
    const employees = await tx.employee.findMany({ where: { active: true } });
    for (const e of employees) await repairEmployee(tx, req.user, e.id);
    await audit(tx, req.user, 'settings.updated', 'organisation', 'crewx', data);
    return org;
  });
  res.json(result);
});
peopleRouter.get('/users', allow('ADMIN'), async (_req, res) =>
  res.json((await db.user.findMany({ orderBy: { name: 'asc' } })).map(publicUser)),
);
const userSchema = z.object({
  name: z.string().trim().min(2).max(100),
  email: z.string().email(),
  role: z.enum(roles),
  departmentIds: z.array(z.string()),
  employeeId: z.string().nullable(),
  active: z.boolean(),
  password: z.string().min(10).max(200).optional(),
});
async function checkEmployeeLink(tx: Tx, data: z.infer<typeof userSchema>) {
  if (!data.employeeId) return;
  const employee = await tx.employee.findUnique({
    where: { id: data.employeeId },
    select: { active: true },
  });
  assert(employee, 'Unknown employee.');
  assert(
    !data.active || employee.active,
    'Restore the employee record before enabling this account.',
  );
}
peopleRouter.post('/users', allow('ADMIN'), async (req, res) => {
  const data = userSchema.parse(req.body);
  assert(data.password, 'An initial password is required.');
  const { password, ...rest } = data;
  const result = await transact(async (tx) => {
    assert(
      (await tx.department.count({ where: { id: { in: data.departmentIds } } })) ===
        new Set(data.departmentIds).size,
      'Unknown department.',
    );
    if (data.role === 'EMPLOYEE')
      assert(data.employeeId, 'Employee accounts must be linked to an employee.');
    await checkEmployeeLink(tx, data);
    const u = await tx.user.create({
      data: { ...rest, email: data.email.toLowerCase(), passwordHash: hashPassword(password) },
    });
    await audit(tx, req.user, 'user.created', 'user', u.id, { role: u.role, email: u.email });
    return publicUser(u);
  });
  res.status(201).json(result);
});
peopleRouter.patch('/users/:id', allow('ADMIN'), async (req, res) => {
  const data = userSchema.omit({ password: true }).parse(req.body);
  const result = await transact(async (tx) => {
    const id = String(req.params.id);
    assert(
      id !== req.user.id || (data.active && data.role === 'ADMIN'),
      'You cannot disable or demote your own System Admin account.',
    );
    assert(
      (await tx.department.count({ where: { id: { in: data.departmentIds } } })) ===
        new Set(data.departmentIds).size,
      'Unknown department.',
    );
    if (data.role === 'EMPLOYEE')
      assert(data.employeeId, 'Employee accounts must be linked to an employee.');
    await checkEmployeeLink(tx, data);
    const u = await tx.user.update({
      where: { id },
      data: { ...data, email: data.email.toLowerCase() },
    });
    await tx.session.deleteMany({ where: { userId: id } });
    await tx.passwordReset.updateMany({
      where: { userId: id, usedAt: null },
      data: { usedAt: new Date() },
    });
    await audit(tx, req.user, 'user.updated', 'user', id, { role: u.role, active: u.active });
    return publicUser(u);
  });
  res.json(result);
});
peopleRouter.get('/audit', allow('ADMIN', 'MANAGER'), async (req, res) => {
  res.json(
    await db.auditEvent.findMany({
      where: req.user.role === 'MANAGER' ? { departmentId: { in: req.user.departmentIds } } : {},
      orderBy: { createdAt: 'desc' },
      take: 200,
    }),
  );
});
