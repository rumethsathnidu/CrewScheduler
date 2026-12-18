import { Router } from 'express';
import { z } from 'zod';
import { DateTime } from 'luxon';
import { availabilitySchema } from '../../shared/src/index.js';
import { db, assert, transact, type Tx } from '../db.js';
import { allow, canSeeEmployee, employeeScope, type PublicUser } from '../auth.js';
import {
  audit,
  repairEmployee,
  requestImpact,
  notifyEmployees,
  notifyManagers,
  invalidateManagers,
  context,
} from '../domain.js';
import { validateSchedule } from '../scheduler.js';
export const requestRouter = Router();
async function employeeAccess(tx: Tx, user: PublicUser, id: string) {
  const e = await tx.employee.findUniqueOrThrow({ where: { id } });
  assert(canSeeEmployee(user, e), 'You cannot access this employee.', 403);
  return e;
}
requestRouter.get('/requests', async (req, res) => {
  const where = { employee: employeeScope(req.user) };
  const [leaves, availability] = await Promise.all([
    db.leaveRequest.findMany({
      where,
      include: { employee: true },
      orderBy: { createdAt: 'desc' },
    }),
    db.availabilityRequest.findMany({
      where,
      include: { employee: true },
      orderBy: { createdAt: 'desc' },
    }),
  ]);
  res.json({ leaves, availability });
});
requestRouter.post('/leave', async (req, res) => {
  const input = z
    .object({
      employeeId: z.string(),
      type: z.string().max(60),
      start: z.string().datetime(),
      end: z.string().datetime(),
      allDay: z.boolean(),
      note: z.string().max(1000).default(''),
    })
    .parse(req.body);
  res.status(201).json(
    await transact(async (tx) => {
      const e = await employeeAccess(tx, req.user, input.employeeId);
      assert(e.active, 'This employee is inactive.');
      const org = await tx.organisation.findUniqueOrThrow({ where: { id: 'crewx' } });
      assert(org.leaveTypes.includes(input.type), 'Choose a configured leave type.');
      const start = new Date(input.start),
        end = new Date(input.end);
      assert(
        end > start &&
          end > new Date() &&
          start >= DateTime.now().setZone(org.timezone).startOf('day').toJSDate(),
        'Choose a current or future leave period.',
      );
      assert(
        end.getTime() - start.getTime() <= 366 * 86400000,
        'Leave requests are limited to one year.',
      );
      if (input.allDay) {
        const localStart = DateTime.fromJSDate(start).setZone(org.timezone);
        const localEnd = DateTime.fromJSDate(end).setZone(org.timezone);
        assert(
          localStart.equals(localStart.startOf('day')) && localEnd.equals(localEnd.startOf('day')),
          'Full-day leave must use local midnight boundaries, with an exclusive end date.',
        );
      }
      assert(
        (await tx.leaveRequest.count({
          where: {
            employeeId: e.id,
            status: { in: ['PENDING', 'APPROVED'] },
            start: { lt: end },
            end: { gt: start },
          },
        })) === 0,
        'An overlapping leave request already exists.',
      );
      const r = await tx.leaveRequest.create({ data: { ...input, start, end } });
      await audit(
        tx,
        req.user,
        'leave.requested',
        'leave',
        r.id,
        { employeeId: e.id, type: r.type },
        e.departmentIds[0],
      );
      await notifyManagers(
        tx,
        e.departmentIds,
        'Leave request',
        `${e.name} requested ${r.type.toLowerCase()}. Review the coverage impact before deciding.`,
      );
      await invalidateManagers(tx);
      return r;
    }),
  );
});
requestRouter.post('/availability', async (req, res) => {
  const input = availabilitySchema.extend({ employeeId: z.string() }).parse(req.body);
  res.status(201).json(
    await transact(async (tx) => {
      const e = await employeeAccess(tx, req.user, input.employeeId);
      const org = await tx.organisation.findUniqueOrThrow({ where: { id: 'crewx' } });
      assert(
        DateTime.fromISO(input.effectiveFrom).isValid &&
          input.effectiveFrom >=
            DateTime.now().setZone(org.timezone).plus({ days: 1 }).toISODate()!,
        'Availability changes take effect tomorrow or later.',
      );
      assert(
        input.exceptions.every(
          (x) => DateTime.fromISO(x.date).isValid && x.date >= input.effectiveFrom,
        ),
        'Exceptions must be valid dates on or after the effective date.',
      );
      assert(e.active, 'This employee is inactive.');
      const r = await tx.availabilityRequest.create({ data: input });
      await notifyManagers(
        tx,
        e.departmentIds,
        'Availability request',
        `${e.name} submitted a change effective ${input.effectiveFrom}.`,
      );
      await audit(
        tx,
        req.user,
        'availability.requested',
        'availability',
        r.id,
        { employeeId: e.id, effectiveFrom: r.effectiveFrom },
        e.departmentIds[0],
      );
      await invalidateManagers(tx);
      return r;
    }),
  );
});
requestRouter.get('/requests/:kind/:id/impact', allow('ADMIN', 'MANAGER'), async (req, res) => {
  const kind = z.enum(['leave', 'availability']).parse(req.params.kind);
  if (kind === 'leave') {
    const r = await db.leaveRequest.findUniqueOrThrow({ where: { id: String(req.params.id) } });
    await employeeAccess(db, req.user, r.employeeId);
    res.json(await requestImpact(db, r.employeeId, r.start, r.end));
  } else {
    const r = await db.availabilityRequest.findUniqueOrThrow({
      where: { id: String(req.params.id) },
    });
    await employeeAccess(db, req.user, r.employeeId);
    const ctx = await context(db);
    const people = ctx.people.map((p) =>
      p.id === r.employeeId
        ? {
            ...p,
            availability: [
              ...p.availability.filter((a) => a.effectiveFrom !== r.effectiveFrom),
              {
                effectiveFrom: r.effectiveFrom,
                weekly: r.weekly as any,
                exceptions: r.exceptions as any,
              },
            ],
          }
        : p,
    );
    const check = validateSchedule(ctx.external, people, ctx.leaves, ctx.rules);
    const ids = check.conflicts
      .filter((c) => c.employeeId === r.employeeId && c.code === 'AVAILABILITY')
      .map((c) => c.shiftId);
    res.json(ctx.external.filter((s) => ids.includes(s.id) && Date.parse(s.end) > Date.now()));
  }
});
requestRouter.post('/requests/:kind/:id/decision', allow('ADMIN', 'MANAGER'), async (req, res) => {
  const kind = z.enum(['leave', 'availability']).parse(req.params.kind),
    input = z
      .object({
        status: z.enum(['APPROVED', 'REJECTED']),
        version: z.number().int(),
        note: z.string().trim().min(3).max(1000),
      })
      .parse(req.body);
  const result = await transact(async (tx) => {
    const r =
      kind === 'leave'
        ? await tx.leaveRequest.findUniqueOrThrow({ where: { id: String(req.params.id) } })
        : await tx.availabilityRequest.findUniqueOrThrow({
            where: { id: String(req.params.id) },
          });
    const e = await employeeAccess(tx, req.user, r.employeeId);
    assert(req.user.employeeId !== e.id, 'You cannot approve or reject your own request.', 403);
    assert(
      r.status === 'PENDING' && r.version === input.version,
      'This request has already changed. Refresh and try again.',
      409,
    );
    assert(
      e.active || input.status !== 'APPROVED',
      'Cannot approve requests for an inactive employee.',
    );
    const data = {
      status: input.status,
      decisionNote: input.note,
      decidedBy: req.user.id,
      version: { increment: 1 },
    };
    if (kind === 'leave') {
      if (input.status === 'APPROVED')
        assert(
          (r as any).end > new Date(),
          'This leave period has ended. Reject the outdated request instead.',
        );
      await tx.leaveRequest.update({ where: { id: r.id }, data });
    } else {
      const a = r as any;
      const org = await tx.organisation.findUniqueOrThrow({ where: { id: 'crewx' } });
      if (input.status === 'APPROVED')
        assert(
          a.effectiveFrom >= DateTime.now().setZone(org.timezone).toISODate()!,
          'The effective date has passed. Reject this request and ask for a new date.',
        );
      await tx.availabilityRequest.update({ where: { id: r.id }, data });
      if (input.status === 'APPROVED')
        await tx.availability.upsert({
          where: {
            employeeId_effectiveFrom: { employeeId: e.id, effectiveFrom: a.effectiveFrom },
          },
          create: {
            employeeId: e.id,
            effectiveFrom: a.effectiveFrom,
            weekly: a.weekly,
            exceptions: a.exceptions,
          },
          update: { weekly: a.weekly, exceptions: a.exceptions },
        });
    }
    const repair =
      input.status === 'APPROVED'
        ? await repairEmployee(tx, req.user, e.id)
        : { removed: 0, affectedRosters: 0 };
    await notifyEmployees(
      tx,
      [e.id],
      `${kind === 'leave' ? 'Leave' : 'Availability'} request ${input.status.toLowerCase()}`,
      input.note,
      '/requests',
    );
    await audit(
      tx,
      req.user,
      `${kind}.${input.status.toLowerCase()}`,
      kind,
      r.id,
      { employeeId: e.id, note: input.note, repair },
      e.departmentIds[0],
    );
    await invalidateManagers(tx);
    return { ok: true, repair };
  });
  res.json(result);
});
requestRouter.post('/requests/:kind/:id/cancel', async (req, res) => {
  const kind = z.enum(['leave', 'availability']).parse(req.params.kind),
    input = z.object({ version: z.number().int() }).parse(req.body);
  await transact(async (tx) => {
    const r =
      kind === 'leave'
        ? await tx.leaveRequest.findUniqueOrThrow({ where: { id: String(req.params.id) } })
        : await tx.availabilityRequest.findUniqueOrThrow({ where: { id: String(req.params.id) } });
    const e = await employeeAccess(tx, req.user, r.employeeId);
    assert(r.version === input.version, 'This request has changed. Refresh first.', 409);
    assert(
      r.status === 'PENDING' || (kind === 'leave' && r.status === 'APPROVED'),
      'This request cannot be cancelled.',
    );
    if (kind === 'leave') {
      assert((r as any).end > new Date(), 'Historical leave cannot be cancelled.');
      await tx.leaveRequest.update({
        where: { id: r.id },
        data: { status: 'CANCELLED', version: { increment: 1 } },
      });
    } else
      await tx.availabilityRequest.update({
        where: { id: r.id },
        data: { status: 'CANCELLED', version: { increment: 1 } },
      });
    await audit(
      tx,
      req.user,
      `${kind}.cancelled`,
      kind,
      r.id,
      { employeeId: e.id },
      e.departmentIds[0],
    );
    await notifyManagers(
      tx,
      e.departmentIds,
      'Request cancelled',
      `${e.name} cancelled a ${kind} request. Existing assignments have been preserved.`,
    );
    await notifyEmployees(
      tx,
      [e.id],
      'Request cancelled',
      `Your ${kind} request has been cancelled.`,
      '/requests',
    );
    await invalidateManagers(tx);
  });
  res.json({ ok: true });
});
