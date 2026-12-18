import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Sun, CloudSun, Moon, Plus, Pencil, Trash2, ShieldCheck, Clock3 } from 'lucide-react';
import { api, send } from '../api';
import { useAuth, useBootstrap, useToast } from '../context';
import type { User, Employee } from '../types';
import { roleNames } from '@crewx/shared/roles';
import {
  PageHeading,
  Loading,
  ErrorState,
  Empty,
  Avatar,
  Badge,
  Modal,
  Form,
  Field,
} from '../components/ui';
const weekdays = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
export function Settings() {
  const { user } = useAuth(),
    { data: boot } = useBootstrap(),
    admin = user!.role === 'ADMIN',
    client = useQueryClient(),
    toast = useToast(),
    [tab, setTab] = useState('templates'),
    [template, setTemplate] = useState<any>(null),
    [deleting, setDeleting] = useState<any>(null),
    [account, setAccount] = useState<User | 'new' | null>(null),
    [department, setDepartment] = useState(false);
  const templates = useQuery({ queryKey: ['templates'], queryFn: () => api<any[]>('/templates') }),
    users = useQuery({ queryKey: ['users'], queryFn: () => api<User[]>('/users'), enabled: admin }),
    employees = useQuery({ queryKey: ['employees'], queryFn: () => api<Employee[]>('/employees') });
  const saved = async (message: string) => {
    setTemplate(null);
    setAccount(null);
    setDepartment(false);
    setDeleting(null);
    await client.invalidateQueries();
    toast(message);
  };
  return (
    <>
      <PageHeading
        eyebrow="Make CrewX fit your team"
        title="The way your workplace works."
        description="Reusable shifts, clear rules, and the right access for everyone."
        actions={
          tab === 'templates' ? (
            <button className="button primary" onClick={() => setTemplate({})}>
              <Plus size={17} /> Add template
            </button>
          ) : tab === 'accounts' ? (
            <button className="button primary" onClick={() => setAccount('new')}>
              <Plus size={17} /> Add account
            </button>
          ) : undefined
        }
      />
      <div className="section-tabs">
        <button className={tab === 'templates' ? 'active' : ''} onClick={() => setTab('templates')}>
          Shift templates
        </button>
        <button className={tab === 'rules' ? 'active' : ''} onClick={() => setTab('rules')}>
          Organisation & rules
        </button>
        {admin && (
          <button className={tab === 'accounts' ? 'active' : ''} onClick={() => setTab('accounts')}>
            User accounts
          </button>
        )}
      </div>
      {tab === 'templates' &&
        (templates.isLoading ? (
          <Loading />
        ) : templates.error ? (
          <ErrorState error={templates.error} retry={() => void templates.refetch()} />
        ) : templates.data?.length ? (
          <div className="template-grid">
            {templates.data.map((t) => {
              const d = boot!.departments.find((d) => d.id === t.departmentId),
                Icon = t.name === 'Night' ? Moon : t.name === 'Afternoon' ? CloudSun : Sun;
              return (
                <section className="panel template-card" key={t.id}>
                  <div className="template-card-top">
                    <span className={`shift-symbol ${d?.color}`}>
                      <Icon size={22} />
                    </span>
                    <div>
                      <button
                        className="icon-button"
                        aria-label={`Edit ${d?.name} ${t.name} template`}
                        onClick={() => setTemplate(t)}
                      >
                        <Pencil size={16} />
                      </button>
                      <button
                        className="icon-button"
                        aria-label={`Delete ${d?.name} ${t.name} template`}
                        onClick={() => setDeleting(t)}
                      >
                        <Trash2 size={16} />
                      </button>
                    </div>
                  </div>
                  <h2>{t.name} shift</h2>
                  <p>{d?.name}</p>
                  <div className="template-time">
                    <Clock3 size={17} />
                    {t.startTime} – {t.endTime}
                  </div>
                  <div className="weekly-pills">
                    {weekdays.map((d, i) => (
                      <span className={t.days.includes(i + 1) ? 'available' : ''} key={d}>
                        {d}
                      </span>
                    ))}
                  </div>
                  <div className="template-meta">
                    <span>{t.requiredCount} people needed</span>
                    <span>{t.breakMinutes}m break</span>
                  </div>
                  <div className="badge-list">
                    {t.requiredSkills.map((s: string) => (
                      <Badge key={s}>{s}</Badge>
                    ))}
                  </div>
                </section>
              );
            })}
          </div>
        ) : (
          <section className="panel">
            <Empty
              title="Build your first shift pattern"
              description="Templates define the times, skills, and coverage your team needs."
            />
          </section>
        ))}
      {tab === 'rules' && (
        <div className="settings-layout">
          <OrganisationForm disabled={!admin} />
          <section className="panel form-panel">
            <div className="panel-heading">
              <div>
                <h2>Departments</h2>
                <p>The teams you schedule around.</p>
              </div>
              {admin && (
                <button
                  className="icon-button"
                  aria-label="Add department"
                  onClick={() => setDepartment(true)}
                >
                  <Plus size={18} />
                </button>
              )}
            </div>
            {boot!.departments.map((d) => (
              <div className="department-setting" key={d.id}>
                <span className={`department-mark ${d.color}`} />
                <strong>{d.name}</strong>
              </div>
            ))}
            <div className="notice">
              <ShieldCheck size={19} />
              <p>
                Managers can access only their assigned departments. Employees see their own shifts
                and requests.
              </p>
            </div>
          </section>
        </div>
      )}
      {tab === 'accounts' &&
        (users.isLoading ? (
          <Loading />
        ) : users.error ? (
          <ErrorState error={users.error} />
        ) : (
          <section className="panel table-panel">
            <div className="table-scroll">
              <table>
                <thead>
                  <tr>
                    <th>Account</th>
                    <th>Role</th>
                    <th>Department access</th>
                    <th>Status</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {users.data?.map((u) => (
                    <tr key={u.id}>
                      <td>
                        <div className="person-cell">
                          <Avatar name={u.name} />
                          <span>
                            <strong>{u.name}</strong>
                            <small>{u.email}</small>
                          </span>
                        </div>
                      </td>
                      <td>
                        <Badge>{roleNames[u.role]}</Badge>
                      </td>
                      <td>
                        {u.role === 'ADMIN'
                          ? 'Organisation-wide'
                          : u.departmentIds
                              .map((id) => boot!.departments.find((d) => d.id === id)?.name || id)
                              .join(', ')}
                      </td>
                      <td>
                        <Badge tone={u.active ? 'success' : 'neutral'}>
                          {u.active ? 'Active' : 'Inactive'}
                        </Badge>
                      </td>
                      <td>
                        <button
                          className="icon-button"
                          aria-label={`Edit account ${u.name}`}
                          onClick={() => setAccount(u)}
                        >
                          <Pencil size={16} />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        ))}
      {template && (
        <TemplateEditor
          item={template}
          onClose={() => setTemplate(null)}
          onSaved={() => saved('Shift template saved. Existing rosters are unchanged.')}
        />
      )}{' '}
      {account && (
        <AccountEditor
          user={account === 'new' ? undefined : account}
          employees={employees.data || []}
          onClose={() => setAccount(null)}
          onSaved={() =>
            saved('Account saved. Existing sessions were revoked for changed accounts.')
          }
        />
      )}{' '}
      {deleting && (
        <Modal
          title="Remove this template?"
          subtitle="Existing roster shifts and their history will stay in place."
          onClose={() => setDeleting(null)}
        >
          <Form
            submitLabel="Remove template"
            danger
            onCancel={() => setDeleting(null)}
            onSubmit={async () => {
              await send(`/templates/${deleting.id}`, {}, 'DELETE');
              await saved('Template removed.');
            }}
          >
            <p>
              {deleting.department.name} · {deleting.name} · {deleting.startTime}–{deleting.endTime}
            </p>
          </Form>
        </Modal>
      )}
      {department && (
        <DepartmentForm
          onClose={() => setDepartment(false)}
          onSaved={() => saved('Department added.')}
        />
      )}
    </>
  );
}
function OrganisationForm({ disabled }: { disabled: boolean }) {
  const { data: boot } = useBootstrap(),
    client = useQueryClient(),
    toast = useToast(),
    [form, setForm] = useState({
      ...boot!.organisation,
      leaveTypes: boot!.organisation.leaveTypes.join(', '),
    });
  const field = (key: string, value: unknown) => setForm((f) => ({ ...f, [key]: value }));
  return (
    <section className="panel form-panel">
      <h2>Organisation & scheduling rules</h2>
      <p>These are configurable workplace policies. Demo values are sample settings.</p>
      <Form
        disabled={disabled}
        onSubmit={async () => {
          if (disabled) throw new Error('Only a System Admin can change these settings.');
          await send(
            '/settings',
            {
              ...form,
              leaveTypes: form.leaveTypes
                .split(',')
                .map((s) => s.trim())
                .filter(Boolean),
            },
            'PATCH',
          );
          await client.invalidateQueries();
          toast('Settings updated. Future assignments were rechecked.');
        }}
      >
        <fieldset disabled={disabled}>
          <Field label="Organisation name">
            <input required value={form.name} onChange={(e) => field('name', e.target.value)} />
          </Field>
          <Field label="Timezone" hint="The timezone is fixed once rosters exist.">
            <input disabled value={form.timezone} />
          </Field>
          <div className="form-grid">
            <Field label="Maximum hours / week">
              <input
                type="number"
                min="1"
                max="80"
                required
                value={form.maxWeeklyHours}
                onChange={(e) => field('maxWeeklyHours', Number(e.target.value))}
              />
            </Field>
            <Field label="Minimum rest (hours)">
              <input
                type="number"
                min="0"
                max="48"
                required
                value={form.minRestHours}
                onChange={(e) => field('minRestHours', Number(e.target.value))}
              />
            </Field>
          </div>
          <Field label="Maximum consecutive working days">
            <input
              type="number"
              min="1"
              max="14"
              required
              value={form.maxConsecutiveDays}
              onChange={(e) => field('maxConsecutiveDays', Number(e.target.value))}
            />
          </Field>
          <Field
            label="Leave types"
            hint="Separate types with commas. Existing request history is retained."
          >
            <input
              required
              value={form.leaveTypes}
              onChange={(e) => field('leaveTypes', e.target.value)}
            />
          </Field>
        </fieldset>
        {disabled && <p className="muted">Only System Admins can update organisation settings.</p>}
      </Form>
    </section>
  );
}
function TemplateEditor({
  item,
  onClose,
  onSaved,
}: {
  item: any;
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const { data: boot } = useBootstrap(),
    [form, setForm] = useState({
      departmentId: item.departmentId || boot!.departments[0]?.id || '',
      name: item.name || '',
      startTime: item.startTime || '06:00',
      endTime: item.endTime || '14:00',
      requiredCount: item.requiredCount || 3,
      requiredSkills: item.requiredSkills?.join(', ') || 'General',
      breakMinutes: item.breakMinutes || 0,
      days: item.days || [1, 2, 3, 4, 5, 6, 7],
    });
  const field = (key: string, value: unknown) => setForm((f) => ({ ...f, [key]: value }));
  return (
    <Modal
      title={item.id ? 'Edit shift template' : 'Start with a shift pattern'}
      subtitle="Define staffing demand before assigning people."
      onClose={onClose}
    >
      <Form
        onCancel={onClose}
        submitLabel="Save template"
        onSubmit={async () => {
          await send(
            item.id ? `/templates/${item.id}` : '/templates',
            {
              ...form,
              requiredSkills: form.requiredSkills
                .split(',')
                .map((s: string) => s.trim())
                .filter(Boolean),
            },
            item.id ? 'PATCH' : 'POST',
          );
          await onSaved();
        }}
      >
        <div className="form-grid">
          <Field label="Name">
            <input
              required
              value={form.name}
              onChange={(e) => field('name', e.target.value)}
              placeholder="e.g. Morning"
            />
          </Field>
          <Field label="Department">
            <select
              value={form.departmentId}
              onChange={(e) => field('departmentId', e.target.value)}
            >
              {boot!.departments.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name}
                </option>
              ))}
            </select>
          </Field>
        </div>
        <div className="form-grid">
          <Field label="Start time">
            <input
              required
              type="time"
              value={form.startTime}
              onChange={(e) => field('startTime', e.target.value)}
            />
          </Field>
          <Field label="End time" hint="An earlier end time means the following day.">
            <input
              required
              type="time"
              value={form.endTime}
              onChange={(e) => field('endTime', e.target.value)}
            />
          </Field>
        </div>
        <div className="form-grid">
          <Field label="People needed">
            <input
              type="number"
              min="1"
              max="100"
              required
              value={form.requiredCount}
              onChange={(e) => field('requiredCount', Number(e.target.value))}
            />
          </Field>
          <Field label="Unpaid break (minutes)">
            <input
              type="number"
              min="0"
              max="240"
              required
              value={form.breakMinutes}
              onChange={(e) => field('breakMinutes', Number(e.target.value))}
            />
          </Field>
        </div>
        <Field label="Required skills" hint="Separate skills with commas.">
          <input
            value={form.requiredSkills}
            onChange={(e) => field('requiredSkills', e.target.value)}
          />
        </Field>
        <fieldset>
          <legend>Repeat on</legend>
          <div className="checkbox-grid">
            {weekdays.map((d, i) => (
              <label className="checkbox-label" key={d}>
                <input
                  type="checkbox"
                  checked={form.days.includes(i + 1)}
                  onChange={(e) =>
                    field(
                      'days',
                      e.target.checked
                        ? [...form.days, i + 1]
                        : form.days.filter((x: number) => x !== i + 1),
                    )
                  }
                />
                {d}
              </label>
            ))}
          </div>
        </fieldset>
      </Form>
    </Modal>
  );
}
function AccountEditor({
  user,
  employees,
  onClose,
  onSaved,
}: {
  user?: User;
  employees: Employee[];
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const { data: boot } = useBootstrap(),
    [form, setForm] = useState({
      name: user?.name || '',
      email: user?.email || '',
      role: user?.role || 'EMPLOYEE',
      departmentIds: user?.departmentIds || [],
      employeeId: user?.employeeId || '',
      active: user?.active ?? true,
      password: '',
    });
  const field = (key: string, value: unknown) => setForm((f) => ({ ...f, [key]: value }));
  return (
    <Modal
      title={user ? 'Edit account' : 'Create an account'}
      subtitle="Account roles control access; scheduling skills belong on the employee profile."
      onClose={onClose}
    >
      <Form
        onCancel={onClose}
        submitLabel="Save account"
        onSubmit={async () => {
          const { password, ...rest } = form;
          await send(
            user ? `/users/${user.id}` : '/users',
            { ...rest, employeeId: form.employeeId || null, ...(!user ? { password } : {}) },
            user ? 'PATCH' : 'POST',
          );
          await onSaved();
        }}
      >
        <Field label="Name">
          <input required value={form.name} onChange={(e) => field('name', e.target.value)} />
        </Field>
        <Field label="Email">
          <input
            type="email"
            required
            value={form.email}
            onChange={(e) => field('email', e.target.value)}
          />
        </Field>
        <div className="form-grid">
          <Field label="Role">
            <select value={form.role} onChange={(e) => field('role', e.target.value)}>
              {Object.entries(roleNames).map(([key, name]) => (
                <option value={key} key={key}>
                  {name}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Linked employee">
            <select
              required={form.role === 'EMPLOYEE'}
              value={form.employeeId}
              onChange={(e) => field('employeeId', e.target.value)}
            >
              <option value="">No linked employee</option>
              {employees.map((e) => (
                <option value={e.id} key={e.id} disabled={!e.active && form.active}>
                  {e.name}
                </option>
              ))}
            </select>
          </Field>
        </div>
        <fieldset>
          <legend>Department access (for managers)</legend>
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
        {!user && import.meta.env.MODE !== 'demo' && (
          <Field
            label="Initial password"
            hint="At least 10 characters. Share privately with the account holder."
          >
            <input
              type="password"
              autoComplete="new-password"
              minLength={10}
              required
              value={form.password}
              onChange={(e) => field('password', e.target.value)}
            />
          </Field>
        )}
        <label className="checkbox-label">
          <input
            type="checkbox"
            checked={form.active}
            onChange={(e) => field('active', e.target.checked)}
          />
          Account active
        </label>
      </Form>
    </Modal>
  );
}
function DepartmentForm({
  onClose,
  onSaved,
}: {
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const [name, setName] = useState(''),
    [color, setColor] = useState('sage');
  return (
    <Modal title="Add a department" onClose={onClose}>
      <Form
        onCancel={onClose}
        submitLabel="Add department"
        onSubmit={async () => {
          await send('/departments', { name, color });
          await onSaved();
        }}
      >
        <Field label="Name">
          <input required minLength={2} value={name} onChange={(e) => setName(e.target.value)} />
        </Field>
        <Field label="Colour">
          <select value={color} onChange={(e) => setColor(e.target.value)}>
            <option value="sage">Sage</option>
            <option value="blue">Blue</option>
            <option value="amber">Amber</option>
            <option value="rose">Rose</option>
          </select>
        </Field>
      </Form>
    </Modal>
  );
}
