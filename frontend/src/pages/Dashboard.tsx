import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { DateTime } from 'luxon';
import {
  CalendarDays,
  Users,
  Clock3,
  ClipboardList,
  CheckCheck,
  Sun,
  CloudSun,
  Moon,
  Plus,
  SlidersHorizontal,
  Check,
  TriangleAlert,
} from 'lucide-react';
import { api, qs } from '../api';
import { useAuth, useBootstrap } from '../context';
import type { Report, Employee, RequestItem, Revision } from '../types';
import { Avatar, Badge, Empty, Loading, ErrorState, PageHeading } from '../components/ui';
export function Dashboard() {
  const { user } = useAuth(),
    { data: boot } = useBootstrap(),
    zone = boot!.organisation.timezone,
    today = DateTime.now().setZone(zone),
    staff = user!.role !== 'EMPLOYEE';
  const report = useQuery({
    queryKey: ['reports', today.startOf('week').toISODate()],
    queryFn: () =>
      api<Report>(
        `/reports?${qs({ start: today.startOf('week').toISODate()!, end: today.endOf('week').toISODate()! })}`,
      ),
    enabled: staff,
  });
  const employees = useQuery({
    queryKey: ['employees'],
    queryFn: () => api<Employee[]>('/employees'),
  });
  const requests = useQuery({
    queryKey: ['requests'],
    queryFn: () => api<{ leaves: RequestItem[]; availability: RequestItem[] }>('/requests'),
  });
  const schedules = useQuery({
    queryKey: ['rosters', 'dashboard', today.toISODate()],
    queryFn: () =>
      api<Revision[]>(
        `/rosters?${qs({ start: today.toISODate()!, end: today.plus({ days: 14 }).toISODate()!, view: 'published' })}`,
      ),
  });
  if (
    employees.isLoading ||
    requests.isLoading ||
    schedules.isLoading ||
    (staff && report.isLoading)
  )
    return <Loading />;
  const error = employees.error || requests.error || schedules.error || report.error;
  if (error)
    return (
      <ErrorState
        error={error}
        retry={() => {
          void employees.refetch();
          void schedules.refetch();
          void requests.refetch();
          void report.refetch();
        }}
      />
    );
  const pending = [...(requests.data?.leaves || []), ...(requests.data?.availability || [])].filter(
      (r) => r.status === 'PENDING',
    ),
    allShifts = (schedules.data || []).flatMap((r) => r.shifts),
    todayShifts = allShifts.filter(
      (s) => DateTime.fromISO(s.start, { zone }).toISODate() === today.toISODate(),
    ),
    upcoming = allShifts
      .filter((s) => DateTime.fromISO(s.end) > today)
      .sort((a, b) => a.start.localeCompare(b.start)),
    sum = report.data?.summary;
  const greet =
    today.hour < 12 ? 'Good morning' : today.hour < 17 ? 'Good afternoon' : 'Good evening';
  return (
    <>
      <PageHeading
        eyebrow={today.toFormat('cccc, d LLLL yyyy')}
        title={`${greet}, ${user!.name.split(' ')[0]}.`}
        description={
          staff
            ? 'Here’s how your team’s week is coming together.'
            : 'A clear view of your week, and room to plan ahead.'
        }
        actions={
          <Link className="button primary" to={staff ? '/schedule' : '/requests'}>
            {staff ? <CalendarDays size={17} /> : <Plus size={17} />}{' '}
            {staff ? 'Open schedule' : 'Request time off'}
          </Link>
        }
      />
      <div className="dashboard-summary">
        <div className="summary-copy">
          <span className="summary-icon">
            <CheckCheck size={24} />
          </span>
          <div>
            <h2>
              {staff
                ? sum?.gaps
                  ? `${sum.gaps} positions need a little attention.`
                  : 'Your published week is covered.'
                : upcoming.length
                  ? 'Your next shift is on the horizon.'
                  : 'You’re all caught up.'}
            </h2>
            <p>
              {staff
                ? 'Review coverage, check requests, and get the next roster ready.'
                : upcoming[0]
                  ? `${upcoming[0].name} · ${DateTime.fromISO(upcoming[0].start, { zone }).toFormat('cccc, d LLL · HH:mm')}`
                  : 'Your published shifts will appear here when your manager shares them.'}
            </p>
          </div>
        </div>
        <Link to="/schedule" className="button secondary">
          {staff ? 'Review roster' : 'My schedule'}
        </Link>
      </div>
      <div className="stats-grid">
        {(staff
          ? [
              {
                label: 'Active team members',
                value: sum?.activeEmployees || 0,
                note: `Across ${boot!.departments.length} departments`,
                icon: Users,
              },
              {
                label: 'Shift coverage',
                value: `${sum?.coverage || 0}%`,
                note: `${sum?.assigned || 0} of ${sum?.required || 0} positions filled`,
                icon: CheckCheck,
              },
              {
                label: 'Scheduled hours',
                value: (sum?.scheduledHours || 0).toLocaleString(),
                note: 'Published hours this week',
                icon: Clock3,
              },
              {
                label: 'Pending requests',
                value: pending.length,
                note: 'Waiting for a decision',
                icon: ClipboardList,
              },
            ]
          : [
              {
                label: 'Upcoming shifts',
                value: upcoming.length,
                note: 'Next two weeks',
                icon: CalendarDays,
              },
              {
                label: 'Scheduled hours',
                value: Math.round(
                  upcoming.reduce(
                    (n, s) =>
                      n + (Date.parse(s.end) - Date.parse(s.start)) / 3600000 - s.breakMinutes / 60,
                    0,
                  ),
                ),
                note: 'Across your upcoming shifts',
                icon: Clock3,
              },
              {
                label: 'Pending requests',
                value: pending.length,
                note: 'Your leave and availability',
                icon: ClipboardList,
              },
              {
                label: 'Approved leave',
                value: requests.data?.leaves.filter((l) => l.status === 'APPROVED').length || 0,
                note: 'View details in Requests',
                icon: CheckCheck,
              },
            ]
        ).map(({ label, value, note, icon: Icon }) => (
          <section className="stat-card" key={label}>
            <div className="stat-label">
              {label}
              <Icon size={17} />
            </div>
            <div className="stat-value">{value}</div>
            <div className="stat-note">{note}</div>
          </section>
        ))}
      </div>
      <div className="dashboard-columns">
        <section className="panel today-panel">
          <div className="panel-heading">
            <div>
              <h2>{staff ? 'Today’s shifts' : 'Coming up next'}</h2>
              <p>
                {staff
                  ? `${today.toFormat('cccc, d LLL')} · Published schedule`
                  : 'Your confirmed shifts, in order'}
              </p>
            </div>
            <Link className="text-button" to={`/schedule?date=${today.toISODate()}`}>
              View schedule
            </Link>
          </div>
          {(staff ? todayShifts : upcoming).length ? (
            <div className="today-shifts">
              {(staff ? todayShifts : upcoming).slice(0, staff ? 6 : 4).map((s) => {
                const d = boot!.departments.find((d) => d.id === s.departmentId),
                  Icon = s.name === 'Night' ? Moon : s.name === 'Afternoon' ? CloudSun : Sun;
                return (
                  <div className="today-shift" key={s.id}>
                    <div className={`shift-symbol ${d?.color || 'sage'}`}>
                      <Icon size={20} />
                    </div>
                    <div className="today-shift-info">
                      <strong>{s.name} shift</strong>
                      <span>
                        {DateTime.fromISO(s.start, { zone }).toFormat(
                          staff ? 'HH:mm' : 'ccc d LLL · HH:mm',
                        )}{' '}
                        – {DateTime.fromISO(s.end, { zone }).toFormat('HH:mm')}
                        <i /> {d?.name}
                      </span>
                    </div>
                    <div className="avatar-stack">
                      {s.assignments.slice(0, 3).map((a) => (
                        <Avatar
                          key={a.employeeId}
                          name={
                            employees.data?.find((e) => e.id === a.employeeId)?.name ||
                            'Team member'
                          }
                          size="small"
                        />
                      ))}
                    </div>
                    {staff && (
                      <Badge tone={s.assignments.length < s.requiredCount ? 'warning' : 'success'}>
                        {s.assignments.length}/{s.requiredCount}
                      </Badge>
                    )}
                  </div>
                );
              })}
            </div>
          ) : (
            <Empty
              title="No shifts here today"
              description="Your team’s published shifts will appear here."
            />
          )}
          <div className="panel-bottom">
            <span>
              <span className="connection-dot online" /> Published shifts only
            </span>
            <span>
              {staff ? 'Draft changes stay in Schedule' : 'You’ll be notified when things change'}
            </span>
          </div>
        </section>
        <section className="panel requests-panel">
          <div className="panel-heading">
            <div>
              <h2>{staff ? 'Needs your attention' : 'Your requests'}</h2>
              <p>{staff ? 'A few things to keep moving' : 'We’ll keep you posted on decisions'}</p>
            </div>
            <Badge tone="warning">{pending.length}</Badge>
          </div>
          {pending.length ? (
            <div className="request-preview-list">
              {pending.slice(0, 3).map((r) => (
                <Link to="/requests" key={r.id} className="request-preview">
                  <Avatar name={r.employee.name} />
                  <div>
                    <strong>{r.employee.name}</strong>
                    <span>{r.type || 'Availability change'}</span>
                    <small>
                      {r.start
                        ? DateTime.fromISO(r.start, { zone }).toFormat('d LLL')
                        : r.effectiveFrom}
                      {r.end
                        ? ` – ${DateTime.fromISO(r.end, { zone }).minus({ seconds: 1 }).toFormat('d LLL')}`
                        : ''}
                    </small>
                  </div>
                  <span className="request-indicator" />
                </Link>
              ))}
            </div>
          ) : (
            <Empty title="Nothing pending" description="You’re up to date with requests." />
          )}
          <Link className="panel-link" to="/requests">
            {staff ? 'Review all requests' : 'View request history'}
          </Link>
        </section>
      </div>
      {staff ? (
        <div className="dashboard-bottom">
          <section className="panel coverage-panel">
            <div className="panel-heading">
              <div>
                <h2>Coverage by department</h2>
                <p>Assigned positions in the published week</p>
              </div>
              <Link className="text-button" to="/reports">
                Full report
              </Link>
            </div>
            <div className="coverage-list">
              {report.data?.coverage.map((c) => (
                <div className="coverage-row" key={c.id}>
                  <div>
                    <span className={`department-mark ${c.color}`} />
                    <strong>{c.name}</strong>
                    <span>
                      {c.assigned}/{c.required} filled
                    </span>
                    <b>{c.percentage}%</b>
                  </div>
                  <div className="progress-track">
                    <span className={c.color} style={{ width: `${c.percentage}%` }} />
                  </div>
                </div>
              ))}
            </div>
          </section>
          <section className="planning-card">
            <div className="planning-icon">
              <SlidersHorizontal size={22} />
            </div>
            <Badge tone="amber">Next week, thoughtfully planned</Badge>
            <h2>
              A head start on
              <br />
              your next roster.
            </h2>
            <p>
              Start with your shift templates. We’ll match available people and flag anything that
              needs a decision.
            </p>
            <Link className="button primary" to="/schedule">
              <CalendarDays size={16} /> Plan next week
            </Link>
            <div className="planning-decoration" aria-hidden="true">
              {Array.from({ length: 21 }, (_, i) => (
                <span key={i} className={i % 4 === 0 ? 'lit' : ''} />
              ))}
            </div>
          </section>
        </div>
      ) : (
        <section className="panel personal-note">
          <Check size={22} />
          <div>
            <h2>Plans changing?</h2>
            <p>
              Submit your availability or request leave. Your current schedule stays in place until
              your manager reviews the change.
            </p>
          </div>
          <Link to="/requests" className="button secondary">
            Manage requests
          </Link>
        </section>
      )}
    </>
  );
}
