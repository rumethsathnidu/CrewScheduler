import { Router } from 'express';
import { z } from 'zod';
import { DateTime } from 'luxon';
import { randomUUID } from 'node:crypto';
import { db, assert, transact, type Tx } from '../db.js';
import { allow, requireDepartment, type PublicUser } from '../auth.js';
import {
  audit,
  context,
  createDraft,
  invalidateManagers,
  makeShiftData,
  mapRevision,
  persistAssignments,
  revisionInclude,
  notifyEmployees,
  validateUpcoming,
} from '../domain.js';
import { generateSchedule, validateSchedule, eligibleEmployees, weekStart } from '../scheduler.js';
import { isoDate, type SchedulingShift } from '../../shared/src/index.js';
import { recordGeneration } from '../metrics.js';
export const scheduleRouter = Router();
scheduleRouter.post('/rosters/draft', allow('ADMIN', 'MANAGER'), async (req, res) => {
  const input = z.object({ departmentId: z.string(), date: isoDate }).parse(req.body);
  requireDepartment(req.user, input.departmentId);
  res.json(
    await transact(async (tx) => {
      const org = await tx.organisation.findUniqueOrThrow({ where: { id: 'crewx' } });
      const week = weekStart(input.date, org.timezone);
      const r = await tx.roster.upsert({
        where: { departmentId_weekStart: { departmentId: input.departmentId, weekStart: week } },
        create: { departmentId: input.departmentId, weekStart: week },
        update: {},
      });
      return mapRevision(await createDraft(tx, r.id, req.user));
    }),
  );
});
async function draft(tx: Tx, id: string, user: PublicUser, version: number) {
  const r = await tx.rosterRevision.findUniqueOrThrow({ where: { id }, include: revisionInclude });
  requireDepartment(user, r.roster.departmentId);
  assert(r.status === 'DRAFT', 'Create a draft before editing a published roster.', 409);
  assert(r.version === version, 'This roster changed. Refresh before saving.', 409);
  return r;
}
scheduleRouter.get('/rosters', async (req, res) => {
  const query = z
    .object({
      start: isoDate,
      end: isoDate,
      departmentId: z.string().optional(),
      view: z.enum(['draft', 'published']).default('draft'),
    })
    .parse(req.query);
  const org = await db.organisation.findUniqueOrThrow({ where: { id: 'crewx' } });
  const begin = weekStart(query.start, org.timezone),
    end = weekStart(query.end, org.timezone);
  assert(query.end >= query.start, 'The end date must be on or after the start date.');
  if (query.departmentId && req.user.role === 'MANAGER')
    requireDepartment(req.user, query.departmentId);
  const departmentId =
    query.departmentId ??
    (req.user.role === 'MANAGER' ? { in: req.user.departmentIds } : undefined);
  const publishedOnly = req.user.role === 'EMPLOYEE' || query.view === 'published';
  const rosters = await db.roster.findMany({
    where: { weekStart: { gte: begin, lte: end }, departmentId },
    include: {
      revisions: {
        where: { status: publishedOnly ? 'PUBLISHED' : { in: ['DRAFT', 'PUBLISHED'] } },
        include: revisionInclude,
      },
    },
  });
  const items = [];
  for (const r of rosters) {
    const revisions = r.revisions;
    const revision =
      (req.user.role !== 'EMPLOYEE' && query.view === 'draft'
        ? revisions.find((x) => x.status === 'DRAFT')
        : undefined) || revisions.find((x) => x.status === 'PUBLISHED');
    if (!revision) continue;
    if (req.user.role === 'MANAGER' && !req.user.departmentIds.includes(r.departmentId)) continue;
    const mapped = mapRevision(revision);
    if (req.user.role === 'EMPLOYEE') {
      mapped.shifts = mapped.shifts
        .filter((s: SchedulingShift) =>
          s.assignments.some((a) => a.employeeId === req.user.employeeId),
        )
        .map((s: SchedulingShift) => ({
          ...s,
          assignments: s.assignments.filter((a) => a.employeeId === req.user.employeeId),
        }));
      if (!mapped.shifts.length) continue;
    }
    items.push(mapped);
  }
  res.json(items);
});
scheduleRouter.post('/rosters/generate', allow('ADMIN', 'MANAGER'), async (req, res) => {
  const input = z
    .object({ departmentId: z.string(), start: isoDate, end: isoDate })
    .parse(req.body);
  requireDepartment(req.user, input.departmentId);
  const result = await transact(async (tx) => {
    const org = await tx.organisation.findUniqueOrThrow({ where: { id: 'crewx' } });
    let date = DateTime.fromISO(input.start, { zone: org.timezone });
    const end = DateTime.fromISO(input.end, { zone: org.timezone });
    assert(
      date.isValid && end.isValid && end >= date && end.diff(date, 'days').days <= 30,
      'Choose a date range of at most 31 days.',
    );
    const templates = await tx.shiftTemplate.findMany({
      where: { departmentId: input.departmentId },
    });
    assert(templates.length, 'Add a shift template for this department first.');
    const touched = new Map<string, any>();
    for (; date <= end; date = date.plus({ days: 1 })) {
      const day = date.toISODate()!,
        week = date.startOf('week').toISODate()!;
      const roster = await tx.roster.upsert({
        where: { departmentId_weekStart: { departmentId: input.departmentId, weekStart: week } },
        create: { departmentId: input.departmentId, weekStart: week },
        update: {},
      });
      const d = await createDraft(tx, roster.id, req.user);
      touched.set(d.id, d);
      for (const t of templates.filter((x) => x.days.includes(date.weekday))) {
        const data = makeShiftData(day, t, org.timezone),
          key = `${t.id}:${day}`;
        if (data.start < new Date()) continue;
        await tx.shift.upsert({
          where: { revisionId_key: { revisionId: d.id, key } },
          create: { ...data, key, revisionId: d.id },
          update: {},
        });
      }
    }
    const drafts = await tx.rosterRevision.findMany({
      where: { id: { in: [...touched.keys()] } },
      include: revisionInclude,
    });
    const ctx = await context(
      tx,
      drafts.map((x) => x.rosterId),
    );
    const shifts = drafts.flatMap((r) => mapRevision(r).shifts);
    const future = shifts.filter((s: SchedulingShift) => Date.parse(s.start) > Date.now());
    const started = shifts.filter((s: SchedulingShift) => Date.parse(s.start) <= Date.now());
    const generated = generateSchedule(future, ctx.people, ctx.leaves, ctx.rules, [
      ...ctx.external,
      ...started,
    ]);
    await persistAssignments(tx, generated.shifts);
    for (const d of drafts)
      await tx.rosterRevision.update({ where: { id: d.id }, data: { version: { increment: 1 } } });
    await audit(
      tx,
      req.user,
      'roster.generated',
      'department',
      input.departmentId,
      { ...input, durationMs: generated.durationMs, gaps: generated.gaps.length },
      input.departmentId,
    );
    await invalidateManagers(tx);
    return {
      revisions: [...touched.keys()],
      conflicts: generated.conflicts,
      gaps: generated.gaps,
      durationMs: generated.durationMs,
    };
  });
  recordGeneration(result.durationMs, result.gaps.length);
  res.json(result);
});
scheduleRouter.post('/rosters/:id/draft', allow('ADMIN', 'MANAGER'), async (req, res) => {
  res.json(
    await transact(async (tx) => {
      const r = await tx.roster.findUniqueOrThrow({ where: { id: String(req.params.id) } });
      requireDepartment(req.user, r.departmentId);
      return mapRevision(await createDraft(tx, r.id, req.user));
    }),
  );
});
scheduleRouter.get('/revisions/:id/validate', allow('ADMIN', 'MANAGER'), async (req, res) => {
  const r = await db.rosterRevision.findUniqueOrThrow({
    where: { id: String(req.params.id) },
    include: revisionInclude,
  });
  requireDepartment(req.user, r.roster.departmentId);
  const ctx = await context(db, [r.rosterId]);
  res.json(validateUpcoming(mapRevision(r).shifts, ctx));
});
scheduleRouter.get('/shifts/:id/candidates', allow('ADMIN', 'MANAGER'), async (req, res) => {
  const s = await db.shift.findUniqueOrThrow({
    where: { id: String(req.params.id) },
    include: { revision: { include: revisionInclude } },
  });
  requireDepartment(req.user, s.revision.roster.departmentId);
  const r = mapRevision(s.revision),
    ctx = await context(db, [r.rosterId]);
  res.json(
    eligibleEmployees(
      r.shifts.find((x: SchedulingShift) => x.id === s.id),
      [...ctx.external, ...r.shifts],
      ctx.people,
      ctx.leaves,
      ctx.rules,
    ),
  );
});
const shiftSchema = z.object({
  version: z.number().int(),
  name: z.string().trim().min(1).max(100),
  start: z.string().datetime(),
  end: z.string().datetime(),
  breakMinutes: z.number().int().min(0).max(240),
  requiredCount: z.number().int().min(1).max(100),
  requiredSkills: z.array(z.string().min(1)).max(20),
  assignments: z.array(z.object({ employeeId: z.string(), locked: z.boolean() })),
});
scheduleRouter.patch('/shifts/:id', allow('ADMIN', 'MANAGER'), async (req, res) => {
  const input = shiftSchema.parse(req.body);
  const result = await transact(async (tx) => {
    const s = await tx.shift.findUniqueOrThrow({ where: { id: String(req.params.id) } });
    const r = await draft(tx, s.revisionId, req.user, input.version);
    assert(s.start > new Date(), 'Started shifts cannot be edited.');
    assert(
      Date.parse(input.end) > Date.parse(input.start) + input.breakMinutes * 60000 &&
        Date.parse(input.start) > Date.now() &&
        Date.parse(input.end) - Date.parse(input.start) <= 24 * 3600000,
      'Choose a future shift of at most 24 hours whose duration exceeds its break.',
    );
    assert(
      weekStart(
        input.start,
        (await tx.organisation.findUniqueOrThrow({ where: { id: 'crewx' } })).timezone,
      ) === r.roster.weekStart,
      'Keep this shift within its roster week.',
    );
    const shifts = mapRevision(r).shifts.map((x: SchedulingShift) =>
      x.id === s.id ? { ...x, ...input } : x,
    );
    const ctx = await context(tx, [r.rosterId]);
    const check = validateUpcoming(shifts, ctx);
    if (check.conflicts.length) {
      const { HttpError } = await import('../db.js');
      throw new HttpError(422, 'Resolve the conflicts before saving.', check.conflicts);
    }
    const { version, assignments, ...data } = input;
    await tx.shift.update({
      where: { id: s.id },
      data: { ...data, start: new Date(data.start), end: new Date(data.end) },
    });
    await persistAssignments(tx, [shifts.find((x: SchedulingShift) => x.id === s.id)!]);
    await tx.rosterRevision.update({ where: { id: r.id }, data: { version: { increment: 1 } } });
    await audit(
      tx,
      req.user,
      'shift.updated',
      'shift',
      s.key,
      { before: { start: s.start, end: s.end }, after: data, assignments },
      r.roster.departmentId,
    );
    await invalidateManagers(tx);
    return { ok: true };
  });
  res.json(result);
});
scheduleRouter.post('/revisions/:id/shifts', allow('ADMIN', 'MANAGER'), async (req, res) => {
  const input = shiftSchema.parse(req.body);
  res.status(201).json(
    await transact(async (tx) => {
      const r = await draft(tx, String(req.params.id), req.user, input.version),
        ctx = await context(tx, [r.rosterId]);
      assert(
        Date.parse(input.start) > Date.now() &&
          Date.parse(input.end) > Date.parse(input.start) + input.breakMinutes * 60000 &&
          Date.parse(input.end) - Date.parse(input.start) <= 24 * 3600000,
        'Choose a future shift of at most 24 hours whose duration exceeds its break.',
      );
      assert(
        weekStart(input.start, ctx.rules.timezone) === r.roster.weekStart,
        'Choose a date in this roster week.',
      );
      const { version, assignments, ...data } = input;
      const candidate: SchedulingShift = {
        ...data,
        id: 'new',
        key: randomUUID(),
        departmentId: r.roster.departmentId,
        assignments,
      };
      const check = validateUpcoming([...mapRevision(r).shifts, candidate], ctx);
      if (check.conflicts.length) {
        const { HttpError } = await import('../db.js');
        throw new HttpError(422, 'Resolve the conflicts before saving.', check.conflicts);
      }
      const s = await tx.shift.create({
        data: {
          ...data,
          key: candidate.key,
          revisionId: r.id,
          assignments: { create: assignments },
        },
      });
      await tx.rosterRevision.update({ where: { id: r.id }, data: { version: { increment: 1 } } });
      await audit(tx, req.user, 'shift.created', 'shift', s.key, {}, r.roster.departmentId);
      await invalidateManagers(tx);
      return s;
    }),
  );
});
scheduleRouter.delete('/shifts/:id', allow('ADMIN', 'MANAGER'), async (req, res) => {
  const input = z.object({ version: z.number().int() }).parse(req.body);
  await transact(async (tx) => {
    const s = await tx.shift.findUniqueOrThrow({ where: { id: String(req.params.id) } });
    const r = await draft(tx, s.revisionId, req.user, input.version);
    assert(s.start > new Date(), 'Started shifts cannot be deleted.');
    await tx.shift.delete({ where: { id: s.id } });
    await tx.rosterRevision.update({ where: { id: r.id }, data: { version: { increment: 1 } } });
    await audit(
      tx,
      req.user,
      'shift.deleted',
      'shift',
      s.key,
      { name: s.name },
      r.roster.departmentId,
    );
    await invalidateManagers(tx);
  });
  res.json({ ok: true });
});
scheduleRouter.post('/revisions/:id/publish', allow('ADMIN', 'MANAGER'), async (req, res) => {
  const input = z
    .object({ version: z.number().int(), acknowledgement: z.string().max(1000).optional() })
    .parse(req.body);
  const result = await transact(async (tx) => {
    const raw = await draft(tx, String(req.params.id), req.user, input.version),
      r = mapRevision(raw),
      ctx = await context(tx, [r.rosterId]);
    const check = validateUpcoming(r.shifts, ctx);
    assert(!check.conflicts.length, 'Resolve all scheduling conflicts before publishing.', 422);
    assert(
      !check.gaps.length || (input.acknowledgement?.trim().length || 0) >= 8,
      'Acknowledge the unfilled positions and record your coverage plan.',
    );
    const old = await tx.rosterRevision.findFirst({
      where: { rosterId: r.rosterId, status: 'PUBLISHED' },
      include: revisionInclude,
    });
    const historicalSignature = (shifts: SchedulingShift[]) =>
      JSON.stringify(
        shifts
          .filter((s) => Date.parse(s.start) <= Date.now())
          .map((s) => ({
            key: s.key,
            name: s.name,
            start: s.start,
            end: s.end,
            breakMinutes: s.breakMinutes,
            requiredCount: s.requiredCount,
            requiredSkills: [...s.requiredSkills].sort(),
            employeeIds: s.assignments.map((a) => a.employeeId).sort(),
          }))
          .sort((a, b) => a.key.localeCompare(b.key)),
      );
    assert(
      historicalSignature(r.shifts) === historicalSignature(old ? mapRevision(old).shifts : []),
      'This draft changes shifts that have already started. Discard it and create a fresh draft.',
      409,
    );
    await tx.rosterRevision.updateMany({
      where: { rosterId: r.rosterId, status: 'PUBLISHED' },
      data: { status: 'ARCHIVED' },
    });
    await tx.rosterRevision.update({
      where: { id: r.id },
      data: {
        status: 'PUBLISHED',
        publishedAt: new Date(),
        gapAcknowledgement: input.acknowledgement,
        version: { increment: 1 },
      },
    });
    const previous = old ? mapRevision(old).shifts : [],
      all = [...previous, ...r.shifts] as SchedulingShift[],
      ids = [...new Set(all.flatMap((s) => s.assignments.map((a) => a.employeeId)))];
    for (const id of ids) {
      const signature = (shifts: SchedulingShift[]) =>
        JSON.stringify(
          shifts
            .filter((s) => s.assignments.some((a) => a.employeeId === id))
            .map((s) => `${s.key}|${s.name}|${s.start}|${s.end}|${s.breakMinutes}`)
            .sort(),
        );
      if (signature(previous) !== signature(r.shifts))
        await notifyEmployees(
          tx,
          [id],
          old ? 'Your schedule has changed' : 'Your schedule is ready',
          `${r.roster.department.name} · Week of ${r.roster.weekStart}. View your published shifts.`,
        );
    }
    await audit(
      tx,
      req.user,
      'roster.published',
      'roster',
      r.rosterId,
      { revisionId: r.id, gaps: check.gaps, acknowledgement: input.acknowledgement || null },
      r.roster.departmentId,
    );
    await invalidateManagers(tx);
    return { ok: true, gaps: check.gaps.length };
  });
  res.json(result);
});
scheduleRouter.delete('/revisions/:id', allow('ADMIN', 'MANAGER'), async (req, res) => {
  const input = z.object({ version: z.number().int() }).parse(req.body);
  await transact(async (tx) => {
    const r = await draft(tx, String(req.params.id), req.user, input.version);
    await tx.rosterRevision.delete({ where: { id: r.id } });
    await audit(tx, req.user, 'draft.discarded', 'roster', r.rosterId, {}, r.roster.departmentId);
    await invalidateManagers(tx);
  });
  res.json({ ok: true });
});
