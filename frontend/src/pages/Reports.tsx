import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { DateTime } from 'luxon';
import { Download, Users, Clock3, CheckCheck, TriangleAlert, CalendarDays } from 'lucide-react';
import { api, qs } from '../api';
import { useBootstrap } from '../context';
import type { Report } from '../types';
import { PageHeading, Loading, ErrorState, Avatar, Badge, Empty } from '../components/ui';
export function Reports() {
  const { data: boot } = useBootstrap(),
    now = DateTime.now().setZone(boot!.organisation.timezone),
    [start, setStart] = useState(now.startOf('month').toISODate()!),
    [end, setEnd] = useState(now.endOf('month').toISODate()!),
    [department, setDepartment] = useState(''),
    [kind, setKind] = useState('shifts');
  const query = useQuery({
    queryKey: ['report-range', start, end, department],
    queryFn: () =>
      api<Report>(`/reports?${qs({ start, end, departmentId: department || undefined })}`),
  });
  const d = query.data;
  return (
    <>
      <PageHeading
        eyebrow="See the bigger picture"
        title="A week worth understanding."
        description="Turn published schedules into a clearer view of your workforce."
        actions={
          <a
            className="button primary"
            onClick={
              import.meta.env.MODE === 'demo'
                ? async (event) => {
                    event.preventDefault();
                    if (d) (await import('../demo/report')).download(d, kind);
                  }
                : undefined
            }
            href={
              import.meta.env.MODE === 'demo'
                ? '#export'
                : `/api/v1/reports?${qs({ start, end, departmentId: department || undefined, format: 'csv', kind })}`
            }
          >
            <Download size={16} /> Export CSV
          </a>
        }
      />
      <div className="filter-bar report-filters">
        <label>
          <CalendarDays size={16} />
          <span>From</span>
          <input
            aria-label="Report start date"
            type="date"
            value={start}
            onChange={(e) => setStart(e.target.value)}
          />
        </label>
        <label>
          <span>To</span>
          <input
            aria-label="Report end date"
            type="date"
            value={end}
            onChange={(e) => setEnd(e.target.value)}
          />
        </label>
        <select
          aria-label="Report department"
          value={department}
          onChange={(e) => setDepartment(e.target.value)}
        >
          <option value="">All departments</option>
          {boot!.departments.map((d) => (
            <option key={d.id} value={d.id}>
              {d.name}
            </option>
          ))}
        </select>
        <select
          aria-label="Export report type"
          value={kind}
          onChange={(e) => setKind(e.target.value)}
        >
          <option value="shifts">Employee shift report</option>
          <option value="coverage">Coverage report</option>
          <option value="leave">Leave report</option>
        </select>
      </div>
      {query.isLoading ? (
        <Loading />
      ) : query.error ? (
        <ErrorState error={query.error} retry={() => void query.refetch()} />
      ) : (
        d && (
          <>
            <div className="stats-grid">
              {[
                {
                  label: 'Active employees',
                  value: d.summary.activeEmployees,
                  note: 'In the selected departments',
                  icon: Users,
                },
                {
                  label: 'Scheduled hours',
                  value: d.summary.scheduledHours.toLocaleString(),
                  note: 'Published assignments only',
                  icon: Clock3,
                },
                {
                  label: 'Coverage',
                  value: `${d.summary.coverage}%`,
                  note: `${d.summary.assigned}/${d.summary.required} positions filled`,
                  icon: CheckCheck,
                },
                {
                  label: 'Coverage gaps',
                  value: d.summary.gaps,
                  note: 'Unfilled required positions',
                  icon: TriangleAlert,
                },
              ].map(({ label, value, note, icon: Icon }) => (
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
            <div className="dashboard-columns reports-charts">
              <section className="panel">
                <div className="panel-heading">
                  <div>
                    <h2>Coverage, department by department</h2>
                    <p>Assigned positions as a share of required coverage</p>
                  </div>
                </div>
                <div className="coverage-list">
                  {d.coverage.map((c) => (
                    <div className="coverage-row" key={c.id}>
                      <div>
                        <span className={`department-mark ${c.color}`} />
                        <strong>{c.name}</strong>
                        <span>{c.gaps} unfilled</span>
                        <b>{c.percentage}%</b>
                      </div>
                      <div className="progress-track tall">
                        <span className={c.color} style={{ width: `${c.percentage}%` }} />
                      </div>
                    </div>
                  ))}
                </div>
              </section>
              <section className="panel">
                <div className="panel-heading">
                  <div>
                    <h2>Leave requests</h2>
                    <p>Requests overlapping the selected dates</p>
                  </div>
                </div>
                <div className="leave-chart">
                  {d.leaveStats.map((l) => (
                    <div key={l.type}>
                      <strong>{l.type}</strong>
                      <div className="leave-chart-bars">
                        <span className="sage" style={{ flex: l.approved || 0.01 }}>
                          {l.approved} approved
                        </span>
                        <span className="amber" style={{ flex: l.pending || 0.01 }}>
                          {l.pending} pending
                        </span>
                      </div>
                      <small>
                        {l.rejected} rejected · {l.approvedDays} calendar days + {l.approvedHours}{' '}
                        timed hours approved
                      </small>
                    </div>
                  ))}
                </div>
              </section>
            </div>
            <section className="panel table-panel">
              <div className="panel-heading">
                <div>
                  <h2>Employee shift summary</h2>
                  <p>
                    {start} – {end} · Hours clipped to the selected date range
                  </p>
                </div>
                <Badge>{d.employees.length} employees</Badge>
              </div>
              {d.employees.length ? (
                <div className="table-scroll">
                  <table>
                    <thead>
                      <tr>
                        <th>Team member</th>
                        <th>Assigned shifts</th>
                        <th>Scheduled hours</th>
                        <th>Weekly contract target</th>
                        <th>Approved leave</th>
                      </tr>
                    </thead>
                    <tbody>
                      {d.employees.map((e) => (
                        <tr key={e.id}>
                          <td>
                            <div className="person-cell">
                              <Avatar name={e.name} size="small" />
                              <span>
                                <strong>{e.name}</strong>
                                <small>{e.jobTitle}</small>
                              </span>
                            </div>
                          </td>
                          <td className="numeric">{e.shifts}</td>
                          <td className="numeric">{e.hours}h</td>
                          <td>{e.targetHours}h / week</td>
                          <td>
                            {e.approvedDays} days + {e.approvedHours}h
                            <small className="cell-detail">{e.leaveRequests} requests</small>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <Empty
                  title="No employees in this selection"
                  description="Choose another department."
                />
              )}
              <div className="panel-bottom">
                <span>Scheduled hours are planning figures, not actual attendance or payroll.</span>
              </div>
            </section>
            <section className="panel table-panel" style={{ marginTop: 22 }}>
              <div className="panel-heading">
                <div>
                  <h2>Leave usage by department</h2>
                  <p>
                    Calendar days and timed hours are kept separate. Members of multiple departments
                    appear in each department.
                  </p>
                </div>
              </div>
              <div className="table-scroll">
                <table>
                  <thead>
                    <tr>
                      <th>Department</th>
                      <th>Approved calendar days</th>
                      <th>Approved timed hours</th>
                    </tr>
                  </thead>
                  <tbody>
                    {d.leaveByDepartment.map((department) => (
                      <tr key={department.id}>
                        <td>{department.name}</td>
                        <td>{department.approvedDays}</td>
                        <td>{department.approvedHours}h</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          </>
        )
      )}
    </>
  );
}
