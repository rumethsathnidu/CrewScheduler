import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { DateTime } from 'luxon';
import {
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  Plus,
  Table2,
  WandSparkles,
  Send,
  LockKeyhole,
  UnlockKeyhole,
  Sun,
  CloudSun,
  Moon,
  TriangleAlert,
  CheckCheck,
  Trash2,
  Copy,
  Users,
} from 'lucide-react';
import { api, send, qs } from '../api';
import { useAuth, useBootstrap, useToast } from '../context';
import type { Employee, Revision, Shift } from '../types';
import {
  Avatar,
  Badge,
  Empty,
  Loading,
  ErrorState,
  PageHeading,
  Modal,
  Form,
  Field,
} from '../components/ui';
type EditState = {
  revision: Revision;
  shift: Shift | null;
  date: string;
  override?: Partial<Shift>;
};
const shiftTone = (name: string) =>
  name.toLowerCase().includes('night')
    ? 'rose'
    : name.toLowerCase().includes('afternoon')
      ? 'blue'
      : 'sage';
export function Schedule() {
  const { user } = useAuth(),
    { data: boot } = useBootstrap(),
    zone = boot!.organisation.timezone,
    staff = user!.role !== 'EMPLOYEE',
    [params] = useSearchParams(),
    client = useQueryClient(),
    toast = useToast();
  const [date, setDate] = useState(
      (/^\d{4}-\d{2}-\d{2}$/.test(params.get('date') || '') &&
        DateTime.fromISO(params.get('date')!, { zone }).isValid &&
        params.get('date')) ||
        DateTime.now()
          .setZone(zone)
          .startOf('week')
          .plus({ weeks: staff ? 1 : 0 })
          .toISODate()!,
    ),
    [period, setPeriod] = useState<'day' | 'week' | 'month'>('week'),
    [format, setFormat] = useState<'calendar' | 'table'>('calendar'),
    [department, setDepartment] = useState(boot!.departments[0]?.id || ''),
    [stage, setStage] = useState<'draft' | 'published'>(staff ? 'draft' : 'published'),
    [editing, setEditing] = useState<EditState | null>(null),
    [generate, setGenerate] = useState(false),
    [publishing, setPublishing] = useState<Revision | null>(null),
    [discard, setDiscard] = useState<Revision | null>(null),
    [busy, setBusy] = useState(false);
  const cursor = DateTime.fromISO(date, { zone }),
    start = cursor.startOf(period),
    end = cursor.endOf(period),
    startDate = start.toISODate()!,
    endDate = end.toISODate()!;
  const employees = useQuery({
      queryKey: ['employees'],
      queryFn: () => api<Employee[]>('/employees'),
    }),
    rosters = useQuery({
      queryKey: ['rosters', department, startDate, endDate, stage],
      queryFn: () =>
        api<Revision[]>(
          `/rosters?${qs({ start: startDate, end: endDate, departmentId: staff && department ? department : undefined, view: stage })}`,
        ),
    });
  const revisions = rosters.data || [],
    shifts = revisions
      .flatMap((r) => r.shifts)
      .filter((s) => {
        const d = DateTime.fromISO(s.start, { zone }).toISODate()!;
        return d >= startDate && d <= endDate;
      }),
    crew = (employees.data || []).filter(
      (e) =>
        (!staff || e.departmentIds.includes(department)) &&
        (e.active || shifts.some((s) => s.assignments.some((a) => a.employeeId === e.id))),
    ),
    days = Array.from({ length: period === 'day' ? 1 : period === 'week' ? 7 : end.day }, (_, i) =>
      start.plus({ days: i }),
    );
  const assigned = shifts.reduce((n, s) => n + s.assignments.length, 0),
    required = shifts.reduce((n, s) => n + s.requiredCount, 0),
    gaps = required - assigned,
    drafts = revisions.filter((r) => r.status === 'DRAFT');
  async function openShift(shift: Shift, override?: Partial<Shift>) {
    try {
      let revision = revisions.find((r) => r.shifts.some((s) => s.id === shift.id))!;
      if (staff && Date.parse(shift.start) > Date.now() && revision.status === 'PUBLISHED')
        revision = await send<Revision>(`/rosters/${revision.rosterId}/draft`, {});
      if (staff && Date.parse(shift.start) > Date.now()) setStage('draft');
      const target = revision.shifts.find((s) => s.key === shift.key)!;
      setEditing({
        revision,
        shift: target,
        date: DateTime.fromISO(target.start, { zone }).toISODate()!,
        override,
      });
      await client.invalidateQueries({ queryKey: ['rosters'] });
    } catch (e) {
      toast((e as Error).message, 'error');
    }
  }
  async function newShift() {
    setBusy(true);
    try {
      const selected =
        start < DateTime.now().setZone(zone).startOf('day')
          ? DateTime.now().setZone(zone).plus({ days: 1 })
          : start;
      const revision = await send<Revision>('/rosters/draft', {
        departmentId: department,
        date: selected.toISODate(),
      });
      setEditing({ revision, shift: null, date: selected.toISODate()! });
      await client.invalidateQueries({ queryKey: ['rosters'] });
    } catch (e) {
      toast((e as Error).message, 'error');
    } finally {
      setBusy(false);
    }
  }
  const chip = (s: Shift, employeeId?: string) => {
    const Icon = s.name === 'Night' ? Moon : s.name === 'Afternoon' ? CloudSun : Sun;
    return (
      <button
        key={`${s.id}-${employeeId || 'gap'}`}
        className={`shift-chip ${shiftTone(s.name)} ${employeeId ? '' : 'unfilled'}`}
        onClick={() => void openShift(s)}
        draggable={staff && !!employeeId && Date.parse(s.start) > Date.now()}
        onDragStart={(e) =>
          e.dataTransfer.setData('application/crewx', JSON.stringify({ shiftId: s.id, employeeId }))
        }
      >
        <span className="shift-chip-title">
          <Icon size={12} />
          {s.name}
          {s.assignments.find((a) => a.employeeId === employeeId)?.locked && (
            <LockKeyhole size={11} />
          )}
        </span>
        <span className="shift-chip-time">
          {DateTime.fromISO(s.start, { zone }).toFormat('HH:mm')}–
          {DateTime.fromISO(s.end, { zone }).toFormat('HH:mm')}
          {DateTime.fromISO(s.end, { zone }).toISODate() !==
            DateTime.fromISO(s.start, { zone }).toISODate() && <sup>+1</sup>}
        </span>
        {!employeeId && (
          <span className="shift-chip-gap">{s.requiredCount - s.assignments.length} to fill</span>
        )}
      </button>
    );
  };
  return (
    <>
      <PageHeading
        eyebrow="A clear plan for every person"
        title={staff ? 'Make the week work.' : 'Your shifts, at a glance.'}
        description={
          staff
            ? 'Build a balanced roster. Keep your team in the loop.'
            : 'Published shifts you can plan around.'
        }
        actions={
          staff && (
            <>
              <button
                className="button secondary"
                disabled={busy || !department}
                onClick={() => void newShift()}
              >
                <Plus size={16} /> Add shift
              </button>
              <button
                className="button primary"
                disabled={!department}
                onClick={() => setGenerate(true)}
              >
                <WandSparkles size={16} /> Generate roster
              </button>
            </>
          )
        }
      />
      <div className="schedule-toolbar">
        <div className="date-navigation">
          <button
            className="icon-button"
            aria-label={`Previous ${period}`}
            onClick={() =>
              setDate(
                cursor
                  .minus({
                    [period === 'day' ? 'days' : period === 'week' ? 'weeks' : 'months']: 1,
                  })
                  .toISODate()!,
              )
            }
          >
            <ChevronLeft size={19} />
          </button>
          <h2>
            {period === 'month'
              ? cursor.toFormat('LLLL yyyy')
              : period === 'day'
                ? cursor.toFormat('d LLLL yyyy')
                : `${start.toFormat('d')} – ${end.toFormat('d LLL yyyy')}`}
          </h2>
          <button
            className="icon-button"
            aria-label={`Next ${period}`}
            onClick={() =>
              setDate(
                cursor
                  .plus({ [period === 'day' ? 'days' : period === 'week' ? 'weeks' : 'months']: 1 })
                  .toISODate()!,
              )
            }
          >
            <ChevronRight size={19} />
          </button>
          <button
            className="button small secondary"
            onClick={() => setDate(DateTime.now().setZone(zone).toISODate()!)}
          >
            Today
          </button>
        </div>
        <div className="schedule-view-controls">
          <div className="segmented" aria-label="Schedule period">
            {(['day', 'week', 'month'] as const).map((p) => (
              <button
                key={p}
                onClick={() => setPeriod(p)}
                className={period === p ? 'selected' : ''}
              >
                {p[0].toUpperCase() + p.slice(1)}
              </button>
            ))}
          </div>
          <div className="segmented icon-segment">
            <button
              aria-label="Calendar view"
              className={format === 'calendar' ? 'selected' : ''}
              onClick={() => setFormat('calendar')}
            >
              <CalendarDays size={17} />
            </button>
            <button
              aria-label="Table view"
              className={format === 'table' ? 'selected' : ''}
              onClick={() => setFormat('table')}
            >
              <Table2 size={17} />
            </button>
          </div>
        </div>
      </div>
      <div className="roster-controls">
        <div>
          {staff && (
            <select
              aria-label="Schedule department"
              value={department}
              onChange={(e) => setDepartment(e.target.value)}
            >
              {boot!.departments.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name}
                </option>
              ))}
            </select>
          )}
          {staff && (
            <div className="segmented">
              <button
                className={stage === 'draft' ? 'selected' : ''}
                onClick={() => setStage('draft')}
              >
                Working roster
              </button>
              <button
                className={stage === 'published' ? 'selected' : ''}
                onClick={() => setStage('published')}
              >
                Published
              </button>
            </div>
          )}
        </div>
        <div className="roster-status">
          <Badge tone={drafts.length ? 'warning' : 'success'}>
            {drafts.length ? 'Unpublished draft' : 'Published view'}
          </Badge>
          <span>
            {assigned} assigned{staff && ` · ${gaps} unfilled`}
          </span>
        </div>
      </div>
      {rosters.isLoading || employees.isLoading ? (
        <Loading />
      ) : rosters.error || employees.error ? (
        <ErrorState error={rosters.error || employees.error} retry={() => void rosters.refetch()} />
      ) : !shifts.length ? (
        <section className="panel">
          <Empty
            title={staff ? 'A fresh start for this roster' : 'No published shifts here yet'}
            description={
              staff
                ? 'Generate shifts from your templates, or add the first shift yourself.'
                : 'Try a different week. We’ll notify you when your manager publishes your shifts.'
            }
            action={
              staff && (
                <button className="button primary" onClick={() => setGenerate(true)}>
                  <WandSparkles size={16} /> Generate roster
                </button>
              )
            }
          />
        </section>
      ) : format === 'table' ? (
        <section className="panel table-panel">
          <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  <th>Date</th>
                  <th>Shift</th>
                  <th>Time</th>
                  <th>Assigned crew</th>
                  {staff && <th>Coverage</th>}
                  <th />
                </tr>
              </thead>
              <tbody>
                {[...shifts]
                  .sort((a, b) => a.start.localeCompare(b.start))
                  .map((s) => (
                    <tr key={s.id}>
                      <td>{DateTime.fromISO(s.start, { zone }).toFormat('ccc, d LLL')}</td>
                      <td>
                        <Badge tone={shiftTone(s.name)}>{s.name}</Badge>
                      </td>
                      <td className="numeric">
                        {DateTime.fromISO(s.start, { zone }).toFormat('HH:mm')}–
                        {DateTime.fromISO(s.end, { zone }).toFormat('HH:mm')}
                      </td>
                      <td>
                        {s.assignments
                          .map(
                            (a) =>
                              employees.data?.find((e) => e.id === a.employeeId)?.name ||
                              'Team member',
                          )
                          .join(', ') || 'Unassigned'}
                      </td>
                      {staff && (
                        <td>
                          <Badge
                            tone={s.assignments.length === s.requiredCount ? 'success' : 'warning'}
                          >
                            {s.assignments.length}/{s.requiredCount}
                          </Badge>
                        </td>
                      )}
                      <td>
                        <button className="text-button" onClick={() => void openShift(s)}>
                          {staff && Date.parse(s.start) > Date.now() ? 'Edit' : 'Details'}
                        </button>
                      </td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>
        </section>
      ) : period === 'month' ? (
        <div className="month-grid">
          {Array.from({ length: start.weekday - 1 }, (_, i) => (
            <div className="month-empty" key={`empty${i}`} />
          ))}
          {days.map((day) => {
            const dayShifts = shifts.filter(
                (s) => DateTime.fromISO(s.start, { zone }).toISODate() === day.toISODate(),
              ),
              g = dayShifts.reduce((n, s) => n + s.requiredCount - s.assignments.length, 0);
            return (
              <button
                className={`month-day ${day.hasSame(DateTime.now().setZone(zone), 'day') ? 'today' : ''}`}
                key={day.toISODate()}
                onClick={() => {
                  setDate(day.toISODate()!);
                  setPeriod('day');
                }}
              >
                <strong>
                  {day.toFormat('d')}
                  <small>{day.toFormat('ccc')}</small>
                </strong>
                <span>{dayShifts.length} shifts</span>
                {dayShifts.slice(0, 3).map((s) => (
                  <span className={`month-shift ${shiftTone(s.name)}`} key={s.id}>
                    {s.name} · {DateTime.fromISO(s.start, { zone }).toFormat('HH:mm')}
                  </span>
                ))}
                {staff && g > 0 && <small className="amber-text">{g} positions unfilled</small>}
              </button>
            );
          })}
        </div>
      ) : (
        <>
          <section className="roster-board">
            <div className="roster-scroll">
              <table className={`roster-table ${period === 'day' ? 'day-view' : ''}`}>
                <thead>
                  <tr>
                    <th>
                      <span className="crew-heading">
                        <Users size={16} /> Team members
                      </span>
                      <small>
                        {crew.length} people · {zone.split('/')[1].replaceAll('_', ' ')}
                      </small>
                    </th>
                    {days.map((d) => (
                      <th
                        key={d.toISODate()}
                        className={d.hasSame(DateTime.now().setZone(zone), 'day') ? 'today' : ''}
                      >
                        <span>{d.toFormat('ccc')}</span>
                        <strong>{d.toFormat('dd')}</strong>
                        <small>
                          {shifts
                            .filter(
                              (s) =>
                                DateTime.fromISO(s.start, { zone }).toISODate() === d.toISODate(),
                            )
                            .reduce((n, s) => n + s.assignments.length, 0)}{' '}
                          assigned
                        </small>
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {staff && (
                    <tr className="unfilled-row">
                      <th>
                        <span>
                          <TriangleAlert size={16} /> Unfilled positions
                        </span>
                        <small>Review before publishing</small>
                      </th>
                      {days.map((d) => (
                        <td key={d.toISODate()}>
                          {shifts
                            .filter(
                              (s) =>
                                DateTime.fromISO(s.start, { zone }).toISODate() === d.toISODate() &&
                                s.assignments.length < s.requiredCount,
                            )
                            .map((s) => chip(s))}
                        </td>
                      ))}
                    </tr>
                  )}
                  {crew.map((e) => {
                    const own = shifts.filter((s) =>
                        s.assignments.some((a) => a.employeeId === e.id),
                      ),
                      hours = Math.round(
                        own.reduce(
                          (n, s) =>
                            n +
                            (Date.parse(s.end) - Date.parse(s.start)) / 3600000 -
                            s.breakMinutes / 60,
                          0,
                        ),
                      );
                    return (
                      <tr key={e.id}>
                        <th>
                          <div className="roster-person">
                            <Avatar name={e.name} size="small" />
                            <div>
                              <strong>{e.name}</strong>
                              <span>
                                {hours}h scheduled{' '}
                                <span className="subtle">/ {e.targetHours}h target</span>
                              </span>
                            </div>
                          </div>
                        </th>
                        {days.map((d) => {
                          const assigned = own.filter(
                            (s) =>
                              DateTime.fromISO(s.start, { zone }).toISODate() === d.toISODate(),
                          );
                          return (
                            <td
                              key={d.toISODate()}
                              onDragOver={(event) => {
                                if (staff) event.preventDefault();
                              }}
                              onDrop={(event) => {
                                event.preventDefault();
                                try {
                                  const payload = JSON.parse(
                                      event.dataTransfer.getData('application/crewx'),
                                    ),
                                    shift = shifts.find((s) => s.id === payload.shiftId)!;
                                  if (!shift) return;
                                  const oldStart = DateTime.fromISO(shift.start, { zone }),
                                    newStart = d.set({
                                      hour: oldStart.hour,
                                      minute: oldStart.minute,
                                    }),
                                    newEnd = newStart.plus({
                                      milliseconds: Date.parse(shift.end) - Date.parse(shift.start),
                                    });
                                  void openShift(shift, {
                                    start: newStart.toUTC().toISO()!,
                                    end: newEnd.toUTC().toISO()!,
                                    assignments: shift.assignments.map((a) =>
                                      a.employeeId === payload.employeeId
                                        ? { employeeId: e.id, locked: true }
                                        : a,
                                    ),
                                  });
                                } catch {
                                  toast('Drag a shift from this roster.', 'error');
                                }
                              }}
                            >
                              {assigned.length ? (
                                assigned.map((s) => chip(s, e.id))
                              ) : (
                                <span className="day-off">—</span>
                              )}
                            </td>
                          );
                        })}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <div className="roster-legend">
              <div>
                <span className="legend-item">
                  <i className="sage" />
                  Morning
                </span>
                <span className="legend-item">
                  <i className="blue" />
                  Afternoon
                </span>
                <span className="legend-item">
                  <i className="rose" />
                  Night
                </span>
              </div>
              {staff && (
                <span>
                  <LockKeyhole size={12} /> Locked assignments stay in place · Drag a shift to
                  propose a move
                </span>
              )}
            </div>
          </section>
          <div className="mobile-agenda">
            {days.map((d) => (
              <section key={d.toISODate()} className="panel">
                <h3>{d.toFormat('cccc, d LLL')}</h3>
                {shifts
                  .filter((s) => DateTime.fromISO(s.start, { zone }).toISODate() === d.toISODate())
                  .map((s) => (
                    <button className="agenda-shift" key={s.id} onClick={() => void openShift(s)}>
                      <Badge tone={shiftTone(s.name)}>{s.name}</Badge>
                      <span>
                        {DateTime.fromISO(s.start, { zone }).toFormat('HH:mm')}–
                        {DateTime.fromISO(s.end, { zone }).toFormat('HH:mm')}
                      </span>
                      <small>
                        {staff
                          ? `${s.assignments.length}/${s.requiredCount} assigned`
                          : 'Published'}
                      </small>
                    </button>
                  ))}
              </section>
            ))}
          </div>
        </>
      )}
      {staff && drafts.length > 0 && (
        <div className="publish-bar">
          <div>
            <CheckCheck size={20} />
            <span>
              <strong>Your changes are still a draft.</strong>
              <small>Employees see their published schedule until you share these changes.</small>
            </span>
          </div>
          <div>
            {drafts.length === 1 && (
              <button className="text-button" onClick={() => setDiscard(drafts[0])}>
                Discard draft
              </button>
            )}
            {drafts.map((r) => (
              <button className="button primary" key={r.id} onClick={() => setPublishing(r)}>
                <Send size={16} />
                {drafts.length === 1
                  ? 'Review & publish'
                  : `Publish ${DateTime.fromISO(r.roster.weekStart).toFormat('d LLL')}`}
              </button>
            ))}
          </div>
        </div>
      )}
      {generate && (
        <Modal
          title="Give your roster a head start"
          subtitle="Fill shifts from your department’s templates. Existing assignments and manual locks stay in place."
          onClose={() => setGenerate(false)}
        >
          <Form
            submitLabel="Generate draft"
            onCancel={() => setGenerate(false)}
            onSubmit={async () => {
              const result = await send('/rosters/generate', {
                departmentId: department,
                start: startDate,
                end: endDate,
              });
              setGenerate(false);
              setStage('draft');
              await client.invalidateQueries();
              toast(
                `Draft generated in ${(result.durationMs / 1000).toFixed(2)}s. ${result.gaps.length} shifts need coverage.`,
              );
            }}
          >
            <dl className="detail-list">
              <div>
                <dt>Department</dt>
                <dd>{boot!.departments.find((d) => d.id === department)?.name}</dd>
              </div>
              <div>
                <dt>Period</dt>
                <dd>
                  {start.toFormat('d LLL')} – {end.toFormat('d LLL yyyy')}
                </dd>
              </div>
              <div>
                <dt>Rules</dt>
                <dd>
                  {boot!.organisation.maxWeeklyHours}h weekly limit ·{' '}
                  {boot!.organisation.minRestHours}h rest
                </dd>
              </div>
            </dl>
            <div className="notice">
              Unfillable positions remain open with explanations. Employees are notified only after
              publication.
            </div>
          </Form>
        </Modal>
      )}
      {editing &&
        (staff && (!editing.shift || Date.parse(editing.shift.start) > Date.now()) ? (
          <ShiftEditor
            state={editing}
            employees={employees.data || []}
            onClose={() => setEditing(null)}
            onSaved={async () => {
              setEditing(null);
              await client.invalidateQueries();
              toast('Draft updated. Review and publish when you’re ready.');
            }}
          />
        ) : (
          <Modal title={editing.shift!.name + ' shift'} onClose={() => setEditing(null)}>
            <dl className="detail-list">
              <div>
                <dt>Starts</dt>
                <dd>
                  {DateTime.fromISO(editing.shift!.start, { zone }).toFormat('ccc, d LLL · HH:mm')}
                </dd>
              </div>
              <div>
                <dt>Ends</dt>
                <dd>
                  {DateTime.fromISO(editing.shift!.end, { zone }).toFormat('ccc, d LLL · HH:mm')}
                </dd>
              </div>
              <div>
                <dt>Break</dt>
                <dd>{editing.shift!.breakMinutes} minutes</dd>
              </div>
            </dl>
          </Modal>
        ))}
      {publishing && (
        <PublishDialog
          revision={publishing}
          onClose={() => setPublishing(null)}
          onSaved={async () => {
            setPublishing(null);
            await client.invalidateQueries();
            toast('Roster published. Affected employees have been notified.');
          }}
        />
      )}
      {discard && (
        <Modal
          title="Discard this draft?"
          subtitle="The currently published roster will remain in place."
          onClose={() => setDiscard(null)}
        >
          <Form
            danger
            submitLabel="Discard draft"
            onCancel={() => setDiscard(null)}
            onSubmit={async () => {
              await send(`/revisions/${discard.id}`, { version: discard.version }, 'DELETE');
              setDiscard(null);
              await client.invalidateQueries();
              toast('Draft discarded.');
            }}
          >
            <p>Unpublished edits to the week of {discard.roster.weekStart} will be removed.</p>
          </Form>
        </Modal>
      )}
    </>
  );
}

function ShiftEditor({
  state,
  employees,
  onClose,
  onSaved,
}: {
  state: EditState;
  employees: Employee[];
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const { data: boot } = useBootstrap(),
    zone = boot!.organisation.timezone,
    s = state.shift,
    initial = { ...s, ...state.override },
    [name, setName] = useState(initial.name || 'Morning'),
    [start, setStart] = useState(
      initial.start
        ? DateTime.fromISO(initial.start, { zone }).toFormat("yyyy-MM-dd'T'HH:mm")
        : `${state.date}T06:00`,
    ),
    [end, setEnd] = useState(
      initial.end
        ? DateTime.fromISO(initial.end, { zone }).toFormat("yyyy-MM-dd'T'HH:mm")
        : `${state.date}T14:00`,
    ),
    [count, setCount] = useState(initial.requiredCount || 1),
    [breaks, setBreaks] = useState(initial.breakMinutes || 0),
    [skills, setSkills] = useState(initial.requiredSkills?.join(', ') || 'General'),
    [assignments, setAssignments] = useState(initial.assignments || []),
    [deleting, setDeleting] = useState(false);
  const candidates = useQuery({
    queryKey: ['candidates', s?.id],
    queryFn: () =>
      api<{ id: string; eligible: boolean; reason: string | null }[]>(
        `/shifts/${s!.id}/candidates`,
      ),
    enabled: !!s,
  });
  const changedTime =
    !!s &&
    (start !== DateTime.fromISO(s.start, { zone }).toFormat("yyyy-MM-dd'T'HH:mm") ||
      end !== DateTime.fromISO(s.end, { zone }).toFormat("yyyy-MM-dd'T'HH:mm") ||
      skills !== s.requiredSkills.join(', '));
  return (
    <Modal
      title={s ? 'Shape this shift' : 'Add a shift'}
      subtitle="Changes stay in your draft until you publish."
      onClose={onClose}
      drawer
    >
      <Form
        submitLabel={s ? 'Save draft changes' : 'Add to draft'}
        onCancel={onClose}
        onSubmit={async () => {
          if (deleting) {
            await send(`/shifts/${s!.id}`, { version: state.revision.version }, 'DELETE');
          } else
            await send(
              s ? `/shifts/${s.id}` : `/revisions/${state.revision.id}/shifts`,
              {
                version: state.revision.version,
                name,
                start: DateTime.fromISO(start, { zone }).toUTC().toISO(),
                end: DateTime.fromISO(end, { zone }).toUTC().toISO(),
                breakMinutes: breaks,
                requiredCount: count,
                requiredSkills: skills
                  .split(',')
                  .map((x) => x.trim())
                  .filter(Boolean),
                assignments,
              },
              s ? 'PATCH' : 'POST',
            );
          await onSaved();
        }}
      >
        {deleting ? (
          <div className="notice warning">
            This shift and its draft assignments will be removed. Click Save draft changes to
            confirm.
          </div>
        ) : (
          <>
            <Field label="Shift name">
              <input required value={name} onChange={(e) => setName(e.target.value)} />
            </Field>
            <div className="form-grid">
              <Field label="Starts">
                <input
                  type="datetime-local"
                  required
                  value={start}
                  onChange={(e) => setStart(e.target.value)}
                />
              </Field>
              <Field label="Ends">
                <input
                  type="datetime-local"
                  required
                  value={end}
                  onChange={(e) => setEnd(e.target.value)}
                />
              </Field>
            </div>
            <div className="form-grid">
              <Field label="People needed">
                <input
                  type="number"
                  required
                  min="1"
                  max="100"
                  value={count}
                  onChange={(e) => setCount(Number(e.target.value))}
                />
              </Field>
              <Field label="Unpaid break (minutes)">
                <input
                  type="number"
                  min="0"
                  max="240"
                  value={breaks}
                  onChange={(e) => setBreaks(Number(e.target.value))}
                />
              </Field>
            </div>
            <Field label="Required skills" hint="Separate skills with commas.">
              <input value={skills} onChange={(e) => setSkills(e.target.value)} />
            </Field>
            <div className="assignment-heading">
              <h3>Assign your crew</h3>
              <Badge tone={assignments.length < count ? 'warning' : 'success'}>
                {assignments.length}/{count}
              </Badge>
            </div>
            <p className="field-hint">
              {changedTime
                ? 'Eligibility will be checked against your changed times when saving.'
                : 'Choose eligible people. Lock an assignment to preserve it during generation.'}
            </p>
            <div className="candidate-list">
              {employees
                .filter(
                  (e) => e.active && e.departmentIds.includes(state.revision.roster.departmentId),
                )
                .map((e) => {
                  const selected = assignments.find((a) => a.employeeId === e.id),
                    candidate = candidates.data?.find((c) => c.id === e.id),
                    disabled = !changedTime && candidate && !candidate.eligible && !selected;
                  return (
                    <div className={`candidate ${disabled ? 'unavailable' : ''}`} key={e.id}>
                      <label>
                        <input
                          type="checkbox"
                          checked={!!selected}
                          disabled={disabled}
                          onChange={(ev) =>
                            setAssignments((a) =>
                              ev.target.checked
                                ? [...a, { employeeId: e.id, locked: true }]
                                : a.filter((x) => x.employeeId !== e.id),
                            )
                          }
                        />
                        <Avatar name={e.name} size="small" />
                        <span>
                          <strong>{e.name}</strong>
                          <small>{(!changedTime && candidate?.reason) || e.jobTitle}</small>
                        </span>
                      </label>
                      {selected && (
                        <button
                          type="button"
                          className={`icon-button ${selected.locked ? 'locked' : ''}`}
                          aria-label={`${selected.locked ? 'Unlock' : 'Lock'} ${e.name}`}
                          onClick={() =>
                            setAssignments((a) =>
                              a.map((x) =>
                                x.employeeId === e.id ? { ...x, locked: !x.locked } : x,
                              ),
                            )
                          }
                        >
                          {selected.locked ? (
                            <LockKeyhole size={16} />
                          ) : (
                            <UnlockKeyhole size={16} />
                          )}
                        </button>
                      )}
                    </div>
                  );
                })}
            </div>
          </>
        )}
      </Form>
      {s && (
        <button
          type="button"
          className="text-button danger-text delete-shift"
          onClick={() => setDeleting(!deleting)}
        >
          <Trash2 size={15} />
          {deleting ? 'Keep this shift' : 'Delete this shift'}
        </button>
      )}
    </Modal>
  );
}
function PublishDialog({
  revision,
  onClose,
  onSaved,
}: {
  revision: Revision;
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const [ack, setAck] = useState(''),
    query = useQuery({
      queryKey: ['validation', revision.id, revision.version],
      queryFn: () =>
        api<{
          conflicts: { shiftId: string; message: string }[];
          gaps: { shiftId: string; missing: number; reasons: Record<string, number> }[];
        }>(`/revisions/${revision.id}/validate`),
    });
  return (
    <Modal
      title="One last look before sharing"
      subtitle={`Publish ${revision.roster.department.name} · Week of ${revision.roster.weekStart}`}
      onClose={onClose}
    >
      {query.isLoading ? (
        <Loading />
      ) : query.error ? (
        <ErrorState error={query.error} retry={() => void query.refetch()} />
      ) : (
        <Form
          disabled={!!query.data?.conflicts.length}
          submitLabel="Publish & notify team"
          onCancel={onClose}
          onSubmit={async () => {
            await send(`/revisions/${revision.id}/publish`, {
              version: revision.version,
              acknowledgement: ack || undefined,
            });
            await onSaved();
          }}
        >
          {query.data!.conflicts.length > 0 ? (
            <div className="notice error">
              <strong>{query.data!.conflicts.length} conflicts must be resolved.</strong>
              {query.data!.conflicts.map((c, i) => (
                <p key={i}>{c.message}</p>
              ))}
            </div>
          ) : (
            <div className="notice success">
              <CheckCheck size={18} /> All assigned shifts pass the scheduling rules.
            </div>
          )}
          {query.data!.gaps.length > 0 ? (
            <>
              <h3 className="subheading">Positions still needing cover</h3>
              <div className="gap-list">
                {query.data!.gaps.map((g) => {
                  const s = revision.shifts.find((s) => s.id === g.shiftId)!;
                  return (
                    <div key={g.shiftId}>
                      <strong>
                        {s.name} · {DateTime.fromISO(s.start).toFormat('ccc d LLL')}
                      </strong>
                      <span>{g.missing} unfilled</span>
                      <small>
                        {Object.entries(g.reasons)
                          .filter(([k]) => k !== 'AVAILABLE')
                          .map(([k, v]) => `${v} ${k.toLowerCase().replaceAll('_', ' ')}`)
                          .join(' · ')}
                      </small>
                    </div>
                  );
                })}
              </div>
              <Field
                label="Coverage acknowledgement"
                hint="Explain how you will manage these gaps. This is recorded in the audit log."
              >
                <textarea
                  required
                  minLength={8}
                  value={ack}
                  onChange={(e) => setAck(e.target.value)}
                  placeholder="I have reviewed the gaps and will…"
                />
              </Field>
            </>
          ) : (
            <p>
              Every required position is filled. Affected employees will receive a notification.
            </p>
          )}
        </Form>
      )}
    </Modal>
  );
}
