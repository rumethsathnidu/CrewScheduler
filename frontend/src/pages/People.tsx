import { useState } from 'react';
import { useSearchParams, Link } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus, Search, SlidersHorizontal, Mail, Clock3, CalendarDays, Pencil } from 'lucide-react';
import { api, send } from '../api';
import { useAuth, useBootstrap, useToast } from '../context';
import type { Employee } from '../types';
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
export function People() {
  const { user } = useAuth(),
    { data: boot } = useBootstrap(),
    toast = useToast(),
    client = useQueryClient(),
    [params, setParams] = useSearchParams(),
    [department, setDepartment] = useState(''),
    [status, setStatus] = useState('active'),
    [edit, setEdit] = useState<Employee | 'new' | null>(null),
    [detail, setDetail] = useState<Employee | null>(null);
  const q = params.get('q') || '',
    canEdit = user!.role === 'ADMIN',
    query = useQuery({ queryKey: ['employees'], queryFn: () => api<Employee[]>('/employees') });
  if (query.isLoading) return <Loading />;
  if (query.error) return <ErrorState error={query.error} retry={() => void query.refetch()} />;
  const all = query.data || [],
    filtered = all.filter(
      (e) =>
        (!q || `${e.name} ${e.jobTitle} ${e.code}`.toLowerCase().includes(q.toLowerCase())) &&
        (!department || e.departmentIds.includes(department)) &&
        (!status || (status === 'active') === e.active),
    );
  return (
    <>
      <PageHeading
        eyebrow="The people behind every shift"
        title="Your crew."
        description="A little context for every person on your team."
        actions={
          canEdit && (
            <button className="button primary" onClick={() => setEdit('new')}>
              <Plus size={17} /> Add employee
            </button>
          )
        }
      />
      <div className="section-tabs">
        <span className="active">
          Team directory <Badge>{all.length}</Badge>
        </span>
        <span className="tabs-note">{all.filter((e) => e.active).length} active team members</span>
      </div>
      <div className="filter-bar">
        <div className="search-input">
          <Search size={17} />
          <input
            aria-label="Search employees"
            placeholder="Search by name, role, or employee ID…"
            value={q}
            onChange={(e) => setParams(e.target.value ? { q: e.target.value } : {})}
          />
        </div>
        <select
          aria-label="Filter by department"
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
          aria-label="Filter by status"
          value={status}
          onChange={(e) => setStatus(e.target.value)}
        >
          <option value="active">Active employees</option>
          <option value="inactive">Inactive employees</option>
          <option value="">All statuses</option>
        </select>
        <span className="filter-count">
          <SlidersHorizontal size={15} />
          {filtered.length} people
        </span>
      </div>
      <section className="panel table-panel">
        {filtered.length ? (
          <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  <th>Team member</th>
                  <th>Department</th>
                  <th>Skills</th>
                  <th>Weekly target</th>
                  <th>Status</th>
                  <th>
                    <span className="sr-only">Actions</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((e) => (
                  <tr key={e.id}>
                    <td>
                      <button className="person-cell" onClick={() => setDetail(e)}>
                        <Avatar name={e.name} />
                        <span>
                          <strong>{e.name}</strong>
                          <small>
                            {e.jobTitle} · {e.code}
                          </small>
                        </span>
                      </button>
                    </td>
                    <td>
                      {e.departmentIds.map((id) => {
                        const d = boot!.departments.find((d) => d.id === id);
                        return (
                          <span key={id} className="department-label">
                            <span className={`department-mark ${d?.color}`} />
                            {d?.name || id}
                          </span>
                        );
                      })}
                    </td>
                    <td>
                      <div className="badge-list">
                        {e.skills.map((s) => (
                          <Badge key={s}>{s}</Badge>
                        ))}
                      </div>
                    </td>
                    <td>
                      <span className="numeric">{e.targetHours}</span>
                      <span className="muted"> h / week</span>
                    </td>
                    <td>
                      <Badge tone={e.active ? 'success' : 'neutral'}>
                        {e.active ? 'Active' : 'Inactive'}
                      </Badge>
                    </td>
                    <td>
                      {canEdit ? (
                        <button
                          className="icon-button"
                          onClick={() => setEdit(e)}
                          aria-label={`Edit ${e.name}`}
                        >
                          <Pencil size={16} />
                        </button>
                      ) : (
                        <button className="text-button" onClick={() => setDetail(e)}>
                          View
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <Empty
            title="No team members found"
            description="Try a different search or change your filters."
          />
        )}
        <div className="panel-bottom">
          <span>{filtered.length} team members</span>
          <span>People make the schedule work.</span>
        </div>
      </section>
      {edit && (
        <EmployeeEditor
          employee={edit === 'new' ? undefined : edit}
          onClose={() => setEdit(null)}
          onSaved={async () => {
            setEdit(null);
            await client.invalidateQueries();
            toast(
              edit === 'new'
                ? 'Employee added. Set up availability before assigning shifts.'
                : 'Employee updated. Future assignments were rechecked.',
            );
          }}
        />
      )}
      {detail && (
        <Modal title="Team member" onClose={() => setDetail(null)} drawer>
          <div className="profile-hero">
            <Avatar name={detail.name} size="large" />
            <h2>{detail.name}</h2>
            <p>{detail.jobTitle}</p>
            <Badge tone={detail.active ? 'success' : 'neutral'}>
              {detail.active ? 'Active' : 'Inactive'}
            </Badge>
          </div>
          <dl className="detail-list">
            <div>
              <dt>
                <Mail size={16} /> Email
              </dt>
              <dd>{detail.email}</dd>
            </div>
            <div>
              <dt>
                <Clock3 size={16} /> Weekly target
              </dt>
              <dd>{detail.targetHours} hours</dd>
            </div>
            <div>
              <dt>Maximum hours</dt>
              <dd>{detail.maxWeeklyHours} / week</dd>
            </div>
            <div>
              <dt>Skills</dt>
              <dd>{detail.skills.join(', ') || 'None recorded'}</dd>
            </div>
          </dl>
          <h3 className="subheading">Approved availability</h3>
          {detail.availability.length ? (
            detail.availability.map((a) => (
              <div className="availability-card" key={a.effectiveFrom}>
                <strong>From {a.effectiveFrom}</strong>
                <div className="weekly-pills">
                  {['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((day, i) => (
                    <span
                      className={a.weekly.some((w) => w.day === i + 1) ? 'available' : ''}
                      key={day}
                    >
                      {day}
                    </span>
                  ))}
                </div>
                <p>
                  {a.weekly
                    .map(
                      (w) =>
                        `${['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'][w.day - 1]} ${w.start}–${w.end}`,
                    )
                    .join(' · ')}
                </p>
                {a.exceptions.length > 0 && <small>{a.exceptions.length} date exceptions</small>}
              </div>
            ))
          ) : (
            <div className="notice warning">
              Availability has not been configured. This employee cannot yet be scheduled.
            </div>
          )}
          <Link
            className="button secondary full-width"
            to={`/requests?tab=availability&employee=${detail.id}`}
          >
            <CalendarDays size={16} /> Request availability change
          </Link>
        </Modal>
      )}
    </>
  );
}
function EmployeeEditor({
  employee,
  onClose,
  onSaved,
}: {
  employee?: Employee;
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const { data: boot } = useBootstrap(),
    [form, setForm] = useState({
      name: employee?.name || '',
      email: employee?.email || '',
      jobTitle: employee?.jobTitle || '',
      departmentIds: employee?.departmentIds || [boot!.departments[0]?.id].filter(Boolean),
      skills: employee?.skills.join(', ') || 'General',
      targetHours: employee?.targetHours || 40,
      maxWeeklyHours: employee?.maxWeeklyHours || 40,
      active: employee?.active ?? true,
    });
  const field = (key: string, value: unknown) => setForm((f) => ({ ...f, [key]: value }));
  return (
    <Modal
      title={employee ? 'Edit team member' : 'A new face on the team'}
      subtitle={
        employee
          ? 'Changes recheck future assignments and preserve history.'
          : 'Add their details, then set up approved availability.'
      }
      onClose={onClose}
    >
      <Form
        onCancel={onClose}
        submitLabel={employee ? 'Save changes' : 'Add employee'}
        onSubmit={async () => {
          await send(
            employee ? `/employees/${employee.id}` : '/employees',
            {
              ...form,
              skills: form.skills
                .split(',')
                .map((s) => s.trim())
                .filter(Boolean),
            },
            employee ? 'PATCH' : 'POST',
          );
          await onSaved();
        }}
      >
        <div className="form-grid">
          <Field label="Full name">
            <input required value={form.name} onChange={(e) => field('name', e.target.value)} />
          </Field>
          <Field label="Email address">
            <input
              required
              type="email"
              value={form.email}
              onChange={(e) => field('email', e.target.value)}
            />
          </Field>
        </div>
        <Field label="Job title">
          <input
            required
            value={form.jobTitle}
            onChange={(e) => field('jobTitle', e.target.value)}
            placeholder="e.g. Operations associate"
          />
        </Field>
        <fieldset>
          <legend>Departments</legend>
          <div className="checkbox-grid">
            {boot!.departments.map((d) => (
              <label className="checkbox-label" key={d.id}>
                <input
                  type="checkbox"
                  checked={form.departmentIds.includes(d.id)}
                  onChange={(e) =>
                    field(
                      'departmentIds',
                      e.target.checked
                        ? [...form.departmentIds, d.id]
                        : form.departmentIds.filter((id) => id !== d.id),
                    )
                  }
                />
                {d.name}
              </label>
            ))}
          </div>
        </fieldset>
        <Field label="Skills" hint="Separate skills with commas. Matching is case-sensitive.">
          <input value={form.skills} onChange={(e) => field('skills', e.target.value)} />
        </Field>
        <div className="form-grid">
          <Field label="Target hours / week">
            <input
              required
              type="number"
              min="1"
              max="80"
              value={form.targetHours}
              onChange={(e) => field('targetHours', Number(e.target.value))}
            />
          </Field>
          <Field label="Maximum hours / week">
            <input
              required
              type="number"
              min="1"
              max="80"
              value={form.maxWeeklyHours}
              onChange={(e) => field('maxWeeklyHours', Number(e.target.value))}
            />
          </Field>
        </div>
        {employee && (
          <label className="checkbox-label">
            <input
              type="checkbox"
              checked={form.active}
              onChange={(e) => field('active', e.target.checked)}
            />
            Active employee
          </label>
        )}
      </Form>
    </Modal>
  );
}
