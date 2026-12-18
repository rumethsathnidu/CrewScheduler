import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { DateTime } from 'luxon';
import { Bell, CheckCheck, ShieldCheck, History, ExternalLink } from 'lucide-react';
import { api, send } from '../api';
import { useAuth, useBootstrap, useToast } from '../context';
import type { Notification } from '../types';
import { roleNames } from '@crewx/shared/roles';
import {
  PageHeading,
  Loading,
  ErrorState,
  Empty,
  Avatar,
  Badge,
  Form,
  Field,
  Modal,
} from '../components/ui';
export function Notifications() {
  const query = useQuery({
      queryKey: ['notifications'],
      queryFn: () => api<Notification[]>('/notifications'),
    }),
    client = useQueryClient(),
    navigate = useNavigate(),
    toast = useToast(),
    { data: boot } = useBootstrap();
  return (
    <>
      <PageHeading
        eyebrow="Stay in the loop"
        title="Your inbox."
        description="Schedule changes, decisions, and the updates that matter."
        actions={
          <button
            className="button secondary"
            onClick={() =>
              void send('/notifications/read', {})
                .then(() => client.invalidateQueries())
                .catch((e) => toast(e.message, 'error'))
            }
          >
            <CheckCheck size={16} /> Mark all as read
          </button>
        }
      />
      <section className="panel notification-list">
        {query.isLoading ? (
          <Loading />
        ) : query.error ? (
          <ErrorState error={query.error} retry={() => void query.refetch()} />
        ) : query.data?.length ? (
          query.data.map((n) => (
            <button
              className={`notification-row ${n.readAt ? '' : 'unread'}`}
              key={n.id}
              onClick={() =>
                void send('/notifications/read', { id: n.id })
                  .then(async () => {
                    await client.invalidateQueries();
                    navigate(n.link);
                  })
                  .catch((e) => toast(e.message, 'error'))
              }
            >
              <span className="notification-symbol">
                <Bell size={19} />
              </span>
              <span>
                <strong>
                  {n.title}
                  {!n.readAt && <span className="unread-dot" />}
                </strong>
                <span>{n.message}</span>
                <small>
                  {DateTime.fromISO(n.createdAt, { zone: boot!.organisation.timezone }).toFormat(
                    'd LLL yyyy · HH:mm',
                  )}
                </small>
              </span>
              <ExternalLink size={16} />
            </button>
          ))
        ) : (
          <Empty
            title="All quiet for now"
            description="New updates will appear here, even if you were offline when they happened."
          />
        )}
      </section>
    </>
  );
}
export function Activity() {
  const query = useQuery({ queryKey: ['audit'], queryFn: () => api<any[]>('/audit') }),
    { data: boot } = useBootstrap(),
    [detail, setDetail] = useState<any>(null);
  return (
    <>
      <PageHeading
        eyebrow="A clear record of what changed"
        title="Nothing lost in the shuffle."
        description="Accountable decisions, from the first draft to the published roster."
      />
      <section className="panel table-panel">
        <div className="panel-heading">
          <div>
            <h2>Activity log</h2>
            <p>The latest 200 events within your access</p>
          </div>
          <History size={20} />
        </div>
        {query.isLoading ? (
          <Loading />
        ) : query.error ? (
          <ErrorState error={query.error} retry={() => void query.refetch()} />
        ) : query.data?.length ? (
          <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  <th>Person</th>
                  <th>Action</th>
                  <th>Record</th>
                  <th>When</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {query.data.map((e) => (
                  <tr key={e.id}>
                    <td>
                      <div className="person-cell">
                        <Avatar name={e.actorName} size="small" />
                        <strong>{e.actorName}</strong>
                      </div>
                    </td>
                    <td>{e.action.replaceAll('.', ' ').replaceAll('_', ' ')}</td>
                    <td>
                      <Badge>{e.entityType}</Badge>
                    </td>
                    <td className="muted">
                      {DateTime.fromISO(e.createdAt, {
                        zone: boot!.organisation.timezone,
                      }).toFormat('d LLL · HH:mm')}
                    </td>
                    <td>
                      <button className="text-button" onClick={() => setDetail(e)}>
                        Details
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <Empty title="A clean slate" description="Changes to the workspace will appear here." />
        )}
      </section>
      {detail && (
        <Modal
          title={detail.action.replaceAll('.', ' ')}
          subtitle={`By ${detail.actorName}`}
          onClose={() => setDetail(null)}
        >
          <pre className="audit-details">{JSON.stringify(detail.details, null, 2)}</pre>
        </Modal>
      )}
    </>
  );
}
export function Profile() {
  const { user, refresh } = useAuth(),
    toast = useToast(),
    [name, setName] = useState(user!.name),
    [currentPassword, setCurrent] = useState(''),
    [password, setPassword] = useState('');
  return (
    <>
      <PageHeading
        eyebrow="Your own corner of CrewX"
        title="Make yourself at home."
        description="Keep your profile current and your account secure."
      />
      <div className="profile-layout">
        <section className="panel profile-hero">
          <Avatar name={user!.name} size="large" />
          <h2>{user!.name}</h2>
          <p>{user!.email}</p>
          <Badge tone="amber">{roleNames[user!.role]}</Badge>
          <div className="profile-security">
            <ShieldCheck size={18} />
            <span>Access is scoped to your role and team.</span>
          </div>
        </section>
        <div>
          <section className="panel form-panel">
            <h2>Profile details</h2>
            <p>Your display name appears on requests and activity.</p>
            <Form
              onSubmit={async () => {
                await send('/auth/profile', { name }, 'PATCH');
                await refresh();
                toast('Profile updated.');
              }}
            >
              <Field label="Display name">
                <input
                  required
                  minLength={2}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                />
              </Field>
              <Field
                label="Email address"
                hint="Contact your System Admin to change account access."
              >
                <input disabled value={user!.email} />
              </Field>
            </Form>
          </section>
          {import.meta.env.MODE !== 'demo' && (
            <section className="panel form-panel">
              <h2>Change password</h2>
              <p>Updating your password signs you out on all devices.</p>
              <Form
                submitLabel="Update password"
                onSubmit={async () => {
                  await send('/auth/change-password', { currentPassword, password });
                  toast('Password updated. Sign in with your new password.');
                  window.dispatchEvent(new Event('auth-expired'));
                }}
              >
                <Field label="Current password">
                  <input
                    required
                    type="password"
                    autoComplete="current-password"
                    value={currentPassword}
                    onChange={(e) => setCurrent(e.target.value)}
                  />
                </Field>
                <Field label="New password" hint="Use at least 10 characters.">
                  <input
                    required
                    minLength={10}
                    type="password"
                    autoComplete="new-password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                  />
                </Field>
              </Form>
            </section>
          )}
        </div>
      </div>
    </>
  );
}
