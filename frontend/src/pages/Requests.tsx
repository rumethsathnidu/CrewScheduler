import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { DateTime } from 'luxon';
import { Plus, CalendarDays, Clock3, Check, Search, Trash2, TriangleAlert } from 'lucide-react';
import { api, send } from '../api';
import { useAuth, useBootstrap, useToast } from '../context';
import type { Employee, RequestItem } from '../types';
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
const days = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const statusTone = (s: string) =>
  s === 'APPROVED'
    ? 'success'
    : s === 'PENDING'
      ? 'warning'
      : s === 'REJECTED'
        ? 'error'
        : 'neutral';
export function Requests() {
  const { user } = useAuth(),
    { data: boot } = useBootstrap(),
    zone = boot!.organisation.timezone,
    staff = user!.role !== 'EMPLOYEE',
    client = useQueryClient(),
    toast = useToast(),
    [params] = useSearchParams(),
    [tab, setTab] = useState(params.get('tab') === 'availability' ? 'availability' : 'leave'),
    [status, setStatus] = useState('PENDING'),
    [search, setSearch] = useState(''),
    [create, setCreate] = useState(false),
    [detail, setDetail] = useState<RequestItem | null>(null);
  const query = useQuery({
      queryKey: ['requests'],
      queryFn: () => api<{ leaves: RequestItem[]; availability: RequestItem[] }>('/requests'),
    }),
    people = useQuery({ queryKey: ['employees'], queryFn: () => api<Employee[]>('/employees') });
  if (query.isLoading || people.isLoading) return <Loading />;
  if (query.error || people.error)
    return <ErrorState error={query.error || people.error} retry={() => void query.refetch()} />;
  const rows = (tab === 'leave' ? query.data?.leaves : query.data?.availability) || [],
    filtered = rows.filter(
      (r) =>
        (!status || r.status === status) &&
        r.employee.name.toLowerCase().includes(search.toLowerCase()),
    );
  return (
    <>
      <PageHeading
        eyebrow="Life happens. Keep plans in sync."
        title={staff ? 'A little give and take.' : 'Make room for your plans.'}
        description={
          staff
            ? 'Review time off and availability with the whole picture in view.'
            : 'Request time off or let your team know when you can work.'
        }
        actions={
          <button className="button primary" onClick={() => setCreate(true)}>
            <Plus size={17} />
            {tab === 'leave' ? 'Request leave' : 'Change availability'}
          </button>
        }
      />
      <div className="section-tabs">
        <button className={tab === 'leave' ? 'active' : ''} onClick={() => setTab('leave')}>
          <CalendarDays size={16} /> Leave requests{' '}
          <Badge>{query.data?.leaves.filter((r) => r.status === 'PENDING').length || 0}</Badge>
        </button>
        <button
          className={tab === 'availability' ? 'active' : ''}
          onClick={() => setTab('availability')}
        >
          <Clock3 size={16} /> Availability{' '}
          <Badge>
            {query.data?.availability.filter((r) => r.status === 'PENDING').length || 0}
          </Badge>
        </button>
        <span className="tabs-note">
          {staff
            ? 'Decisions are recorded in the activity log'
            : 'Your manager reviews every change'}
        </span>
      </div>
      <div className="filter-bar">
        <div className="search-input">
          <Search size={17} />
          <input
            aria-label="Search requests"
            placeholder="Search by team member…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
        <select
          aria-label="Request status"
          value={status}
          onChange={(e) => setStatus(e.target.value)}
        >
          <option value="PENDING">Pending requests</option>
          <option value="APPROVED">Approved</option>
          <option value="REJECTED">Rejected</option>
          <option value="CANCELLED">Cancelled</option>
          <option value="">Complete history</option>
        </select>
        <span className="filter-count">{filtered.length} requests</span>
      </div>
      <section className="panel table-panel">
        {filtered.length ? (
          <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  <th>Team member</th>
                  <th>{tab === 'leave' ? 'Leave type' : 'Change'}</th>
                  <th>{tab === 'leave' ? 'Dates' : 'Effective from'}</th>
                  <th>Submitted</th>
                  <th>Status</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {filtered.map((r) => (
                  <tr key={r.id}>
                    <td>
                      <div className="person-cell">
                        <Avatar name={r.employee.name} />
                        <span>
                          <strong>{r.employee.name}</strong>
                          <small>{r.employee.jobTitle}</small>
                        </span>
                      </div>
                    </td>
                    <td>{r.type || 'Working availability'}</td>
                    <td>
                      {r.start
                        ? `${DateTime.fromISO(r.start, { zone }).toFormat('d LLL')} – ${DateTime.fromISO(
                            r.end!,
                            { zone },
                          )
                            .minus({ seconds: r.allDay ? 1 : 0 })
                            .toFormat('d LLL')}`
                        : DateTime.fromISO(r.effectiveFrom!).toFormat('d LLL yyyy')}
                      {r.start && !r.allDay && (
                        <small className="cell-detail">
                          {DateTime.fromISO(r.start, { zone }).toFormat('HH:mm')}–
                          {DateTime.fromISO(r.end!, { zone }).toFormat('HH:mm')}
                        </small>
                      )}
                    </td>
                    <td className="muted">
                      {DateTime.fromISO(r.createdAt, { zone }).toFormat('d LLL')}
                    </td>
                    <td>
                      <Badge tone={statusTone(r.status)}>{r.status.toLowerCase()}</Badge>
                    </td>
                    <td>
                      <button className="button secondary small" onClick={() => setDetail(r)}>
                        {staff && r.status === 'PENDING' && r.employeeId !== user!.employeeId
                          ? 'Review'
                          : 'Details'}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <Empty
            title={status === 'PENDING' ? 'Nothing waiting here' : 'No requests found'}
            description={
              status === 'PENDING'
                ? 'New requests will appear here when they’re submitted.'
                : 'Try another status or search to find a request.'
            }
          />
        )}
        <div className="panel-bottom">
          <span>
            {tab === 'leave'
              ? 'Approved leave blocks conflicting assignments.'
              : 'Approved availability guides every new assignment.'}
          </span>
          <span>History stays intact.</span>
        </div>
      </section>
      {create &&
        (tab === 'leave' ? (
          <LeaveForm
            people={people.data || []}
            onClose={() => setCreate(false)}
            onSaved={async () => {
              setCreate(false);
              setStatus('PENDING');
              await client.invalidateQueries();
              toast('Leave request submitted for review.');
            }}
          />
        ) : (
          <AvailabilityForm
            people={people.data || []}
            initialEmployee={params.get('employee') || undefined}
            onClose={() => setCreate(false)}
            onSaved={async () => {
              setCreate(false);
              setStatus('PENDING');
              await client.invalidateQueries();
              toast('Availability change submitted for review.');
            }}
          />
        ))}
      {detail && (
        <RequestDetail
          item={detail}
          kind={tab}
          onClose={() => setDetail(null)}
          onSaved={async () => {
            setDetail(null);
            await client.invalidateQueries();
            toast('Request updated. Affected people have been notified.');
          }}
        />
      )}
    </>
  );
}
function LeaveForm({
  people,
  onClose,
  onSaved,
}: {
  people: Employee[];
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const { user } = useAuth(),
    { data: boot } = useBootstrap(),
    zone = boot!.organisation.timezone,
    today = DateTime.now().setZone(zone).toISODate()!,
    [employeeId, setEmployee] = useState(user!.employeeId || people[0]?.id || ''),
    [type, setType] = useState(boot!.organisation.leaveTypes[0]),
    [allDay, setAllDay] = useState(true),
    [start, setStart] = useState(today),
    [end, setEnd] = useState(today),
    [startTime, setStartTime] = useState('09:00'),
    [endTime, setEndTime] = useState('17:00'),
    [note, setNote] = useState('');
  return (
    <Modal
      title="A little time away"
      subtitle="Your current shifts stay in place until this request is approved."
      onClose={onClose}
    >
      <Form
        onCancel={onClose}
        submitLabel="Submit leave request"
        onSubmit={async () => {
          await send('/leave', {
            employeeId,
            type,
            allDay,
            start: DateTime.fromISO(allDay ? start : `${start}T${startTime}`, { zone })
              .toUTC()
              .toISO(),
            end: (allDay
              ? DateTime.fromISO(end, { zone }).plus({ days: 1 })
              : DateTime.fromISO(`${end}T${endTime}`, { zone })
            )
              .toUTC()
              .toISO(),
            note,
          });
          await onSaved();
        }}
      >
        <Field label="Team member">
          <select value={employeeId} required onChange={(e) => setEmployee(e.target.value)}>
            {people
              .filter((p) => p.active)
              .map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                  {p.id === user!.employeeId ? ' (you)' : ''}
                </option>
              ))}
          </select>
        </Field>
        <Field label="Leave type">
          <select value={type} onChange={(e) => setType(e.target.value)}>
            {boot!.organisation.leaveTypes.map((t) => (
              <option key={t}>{t}</option>
            ))}
          </select>
        </Field>
        <label className="checkbox-label">
          <input type="checkbox" checked={allDay} onChange={(e) => setAllDay(e.target.checked)} />
          Full days
        </label>
        <div className="form-grid">
          <Field label="First day">
            <input
              type="date"
              min={today}
              required
              value={start}
              onChange={(e) => {
                setStart(e.target.value);
                if (e.target.value > end) setEnd(e.target.value);
              }}
            />
          </Field>
          <Field label="Last day (inclusive)">
            <input
              type="date"
              min={start}
              required
              value={end}
              onChange={(e) => setEnd(e.target.value)}
            />
          </Field>
        </div>
        {!allDay && (
          <div className="form-grid">
            <Field label="Start time">
              <input
                type="time"
                required
                value={startTime}
                onChange={(e) => setStartTime(e.target.value)}
              />
            </Field>
            <Field label="End time">
              <input
                type="time"
                required
                value={endTime}
                onChange={(e) => setEndTime(e.target.value)}
              />
            </Field>
          </div>
        )}
        <Field label="Note (optional)" hint="Share only what your approver needs to know.">
          <textarea
            value={note}
            onChange={(e) => setNote(e.target.value)}
            maxLength={1000}
            placeholder="Anything helpful for planning cover…"
          />
        </Field>
      </Form>
    </Modal>
  );
}
function AvailabilityForm({
  people,
  initialEmployee,
  onClose,
  onSaved,
}: {
  people: Employee[];
  initialEmployee?: string;
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const { user } = useAuth(),
    { data: boot } = useBootstrap(),
    tomorrow = DateTime.now().setZone(boot!.organisation.timezone).plus({ days: 1 }).toISODate()!,
    [employeeId, setEmployee] = useState(
      initialEmployee || user!.employeeId || people[0]?.id || '',
    ),
    [effectiveFrom, setEffective] = useState(tomorrow),
    [weekly, setWeekly] = useState(
      people
        .find((p) => p.id === (initialEmployee || user!.employeeId || people[0]?.id))
        ?.availability.at(-1)?.weekly ||
        days.slice(0, 5).map((_, i) => ({ day: i + 1, start: '09:00', end: '17:00' })),
    ),
    [exceptions, setExceptions] = useState<
      { date: string; start: string; end: string; available: boolean }[]
    >([]),
    [note, setNote] = useState('');
  return (
    <Modal
      title="When can you work?"
      subtitle="Propose a weekly pattern and any date exceptions. Approval is required before it affects scheduling."
      onClose={onClose}
      wide
    >
      <Form
        onCancel={onClose}
        submitLabel="Submit availability"
        onSubmit={async () => {
          await send('/availability', { employeeId, effectiveFrom, weekly, exceptions, note });
          await onSaved();
        }}
      >
        <div className="form-grid">
          <Field label="Team member">
            <select
              required
              value={employeeId}
              onChange={(e) => {
                setEmployee(e.target.value);
                setWeekly(
                  people.find((p) => p.id === e.target.value)?.availability.at(-1)?.weekly || [],
                );
              }}
            >
              {people
                .filter((p) => p.active)
                .map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
            </select>
          </Field>
          <Field label="Effective from">
            <input
              type="date"
              min={tomorrow}
              required
              value={effectiveFrom}
              onChange={(e) => setEffective(e.target.value)}
            />
          </Field>
        </div>
        <h3 className="subheading">Recurring weekly availability</h3>
        <p className="field-hint">
          Use 24-hour times. 24:00 means the end of the day. Unchecked days are unavailable.
        </p>
        <div className="availability-week">
          {days.map((d, i) => {
            const window = weekly.find((w) => w.day === i + 1);
            return (
              <div key={d}>
                <label className="checkbox-label">
                  <input
                    type="checkbox"
                    checked={!!window}
                    onChange={(e) =>
                      setWeekly((w) =>
                        e.target.checked
                          ? [...w, { day: i + 1, start: '09:00', end: '17:00' }]
                          : w.filter((x) => x.day !== i + 1),
                      )
                    }
                  />
                  {d}
                </label>
                {window ? (
                  <>
                    <input
                      aria-label={`${d} available from`}
                      required
                      pattern="(?:[01][0-9]|2[0-3]):[0-5][0-9]|24:00"
                      value={window.start}
                      onChange={(e) =>
                        setWeekly((w) =>
                          w.map((x) => (x.day === i + 1 ? { ...x, start: e.target.value } : x)),
                        )
                      }
                    />
                    <span>to</span>
                    <input
                      aria-label={`${d} available until`}
                      required
                      pattern="(?:[01][0-9]|2[0-3]):[0-5][0-9]|24:00"
                      value={window.end}
                      onChange={(e) =>
                        setWeekly((w) =>
                          w.map((x) => (x.day === i + 1 ? { ...x, end: e.target.value } : x)),
                        )
                      }
                    />
                  </>
                ) : (
                  <span className="muted">Unavailable</span>
                )}
              </div>
            );
          })}
        </div>
        <div className="assignment-heading">
          <h3>Date exceptions</h3>
          <button
            type="button"
            className="text-button"
            onClick={() =>
              setExceptions((x) => [
                ...x,
                { date: effectiveFrom, start: '00:00', end: '24:00', available: false },
              ])
            }
          >
            <Plus size={15} /> Add date
          </button>
        </div>
        {exceptions.map((x, i) => (
          <div className="exception-row" key={i}>
            <input
              aria-label="Exception date"
              type="date"
              min={effectiveFrom}
              required
              value={x.date}
              onChange={(e) =>
                setExceptions((a) =>
                  a.map((v, j) => (j === i ? { ...v, date: e.target.value } : v)),
                )
              }
            />
            <input
              aria-label="Exception start time"
              required
              value={x.start}
              onChange={(e) =>
                setExceptions((a) =>
                  a.map((v, j) => (j === i ? { ...v, start: e.target.value } : v)),
                )
              }
            />
            <input
              aria-label="Exception end time"
              required
              value={x.end}
              onChange={(e) =>
                setExceptions((a) => a.map((v, j) => (j === i ? { ...v, end: e.target.value } : v)))
              }
            />
            <select
              aria-label="Exception availability"
              value={String(x.available)}
              onChange={(e) =>
                setExceptions((a) =>
                  a.map((v, j) => (j === i ? { ...v, available: e.target.value === 'true' } : v)),
                )
              }
            >
              <option value="false">Unavailable</option>
              <option value="true">Available</option>
            </select>
            <button
              type="button"
              className="icon-button"
              aria-label="Remove exception"
              onClick={() => setExceptions((a) => a.filter((_, j) => j !== i))}
            >
              <Trash2 size={15} />
            </button>
          </div>
        ))}
        <Field label="Note (optional)">
          <textarea
            maxLength={1000}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="What’s changing?"
          />
        </Field>
      </Form>
    </Modal>
  );
}
function RequestDetail({
  item,
  kind,
  onClose,
  onSaved,
}: {
  item: RequestItem;
  kind: string;
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const { user } = useAuth(),
    { data: boot } = useBootstrap(),
    zone = boot!.organisation.timezone,
    staff = user!.role !== 'EMPLOYEE',
    canDecide = staff && item.status === 'PENDING' && item.employeeId !== user!.employeeId,
    [decision, setDecision] = useState<'APPROVED' | 'REJECTED' | 'CANCELLED'>('APPROVED'),
    [note, setNote] = useState('');
  const impact = useQuery({
    queryKey: ['impact', kind, item.id],
    queryFn: () => api<any[]>(`/requests/${kind}/${item.id}/impact`),
    enabled: canDecide,
  });
  const canCancel =
    item.status === 'PENDING' ||
    (kind === 'leave' && item.status === 'APPROVED' && Date.parse(item.end!) > Date.now());
  return (
    <Modal
      title={kind === 'leave' ? 'Leave request' : 'Availability request'}
      subtitle={`${item.employee.name} · ${item.employee.jobTitle}`}
      onClose={onClose}
      drawer
    >
      <div className="request-detail-status">
        <Badge tone={statusTone(item.status)}>{item.status.toLowerCase()}</Badge>
        <small>Submitted {DateTime.fromISO(item.createdAt, { zone }).toFormat('d LLL yyyy')}</small>
      </div>
      <dl className="detail-list">
        {kind === 'leave' ? (
          <>
            <div>
              <dt>Leave type</dt>
              <dd>{item.type}</dd>
            </div>
            <div>
              <dt>Starts</dt>
              <dd>
                {DateTime.fromISO(item.start!, { zone }).toFormat(
                  item.allDay ? 'd LLL yyyy' : 'd LLL yyyy · HH:mm',
                )}
              </dd>
            </div>
            <div>
              <dt>Ends{item.allDay ? ' (inclusive)' : ''}</dt>
              <dd>
                {DateTime.fromISO(item.end!, { zone })
                  .minus({ seconds: item.allDay ? 1 : 0 })
                  .toFormat(item.allDay ? 'd LLL yyyy' : 'd LLL yyyy · HH:mm')}
              </dd>
            </div>
          </>
        ) : (
          <>
            <div>
              <dt>Effective from</dt>
              <dd>{item.effectiveFrom}</dd>
            </div>
            {item.weekly?.map((w, i) => (
              <div key={i}>
                <dt>{days[w.day - 1]}</dt>
                <dd>
                  {w.start}–{w.end}
                </dd>
              </div>
            ))}
            {item.exceptions?.map((x, i) => (
              <div key={`ex${i}`}>
                <dt>{x.date}</dt>
                <dd>
                  {x.available ? 'Available' : 'Unavailable'} {x.start}–{x.end}
                </dd>
              </div>
            ))}
          </>
        )}
      </dl>
      {item.note && (
        <div className="request-note">
          <h3>Request note</h3>
          <p>{item.note}</p>
        </div>
      )}
      {item.decisionNote && (
        <div className="request-note">
          <h3>Decision note</h3>
          <p>{item.decisionNote}</p>
        </div>
      )}
      {canDecide && (
        <>
          <h3 className="subheading">Published schedule impact</h3>
          {impact.isLoading ? (
            <Loading />
          ) : impact.error ? (
            <ErrorState error={impact.error} retry={() => void impact.refetch()} />
          ) : (
            <div className={`notice ${impact.data?.length ? 'warning' : 'success'}`}>
              <TriangleAlert size={17} />
              <div>
                <strong>{impact.data?.length || 0} assignments affected</strong>
                <p>
                  {impact.data?.length
                    ? 'Approval removes invalid assignments and prepares replacement suggestions for review.'
                    : 'No published shifts need to change.'}
                </p>
                {impact.data?.slice(0, 5).map((s) => (
                  <small key={s.id}>
                    {s.name} · {DateTime.fromISO(s.start, { zone }).toFormat('ccc d LLL · HH:mm')}
                    <br />
                  </small>
                ))}
              </div>
            </div>
          )}
        </>
      )}
      {(canDecide || canCancel) && (
        <Form
          onCancel={onClose}
          submitLabel={
            decision === 'CANCELLED'
              ? 'Cancel request'
              : canDecide
                ? 'Save decision'
                : 'Cancel request'
          }
          onSubmit={async () => {
            if (decision === 'CANCELLED' || !canDecide)
              await send(`/requests/${kind}/${item.id}/cancel`, { version: item.version });
            else {
              if (impact.isLoading || impact.error)
                throw new Error('Wait for the coverage impact to load before deciding.');
              await send(`/requests/${kind}/${item.id}/decision`, {
                version: item.version,
                status: decision,
                note,
              });
            }
            await onSaved();
          }}
        >
          {canDecide ? (
            <>
              <Field label="Decision">
                <select value={decision} onChange={(e) => setDecision(e.target.value as any)}>
                  <option value="APPROVED">Approve request</option>
                  <option value="REJECTED">Reject request</option>
                  <option value="CANCELLED">Cancel request</option>
                </select>
              </Field>
              {decision !== 'CANCELLED' && (
                <Field label="Decision note">
                  <textarea
                    required
                    minLength={3}
                    maxLength={1000}
                    value={note}
                    onChange={(e) => setNote(e.target.value)}
                    placeholder="Explain your decision and any arrangements for cover."
                  />
                </Field>
              )}
            </>
          ) : (
            <p className="muted">
              {item.status === 'PENDING'
                ? 'Awaiting another approver. You can cancel this request if your plans change.'
                : 'Cancelling this leave will notify your manager. It will not automatically add new shifts.'}
            </p>
          )}
        </Form>
      )}
    </Modal>
  );
}
