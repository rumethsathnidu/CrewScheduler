import { useState } from 'react';
import { Navigate, Link, useSearchParams } from 'react-router-dom';
import {
  Users,
  UserRound,
  ChevronRight,
  CalendarDays,
  ShieldCheck,
  Check,
  Sun,
  Moon,
} from 'lucide-react';
import { useAuth } from '../context';
import { send } from '../api';
import { Brand, Field, Form, Avatar } from '../components/ui';
export function Login() {
  const { user, login } = useAuth(),
    [email, setEmail] = useState(''),
    [password, setPassword] = useState(''),
    [forgot, setForgot] = useState(false),
    [message, setMessage] = useState('');
  if (user) return <Navigate to="/" replace />;
  return (
    <div className="login-page">
      <section className="login-story">
        <Brand />
        <div className="login-copy">
          <span className="small-pill">
            <span className="connection-dot online" /> Built around your people
          </span>
          <h1>
            Good teams.
            <br />
            Better schedules.
          </h1>
          <p>
            Bring your people, shifts, and plans together.
            <br />
            Make room for a smoother working week.
          </p>
        </div>
        <div className="login-roster">
          <div className="login-roster-title">
            <CalendarDays size={19} />
            <strong>Your week, in balance</strong>
            <span>
              Published <Check size={12} />
            </span>
          </div>
          <div className="mini-days">
            <span>Team</span>
            {['Mon', 'Tue', 'Wed', 'Thu'].map((d) => (
              <span key={d}>{d}</span>
            ))}
          </div>
          {['Amaya Silva', 'Nora Fernando', 'Daniel Reed'].map((n, i) => (
            <div className="mini-row" key={n}>
              <div>
                <Avatar name={n} size="small" />
                <strong>{n.split(' ')[0]}</strong>
              </div>
              {[0, 1, 2, 3].map((d) => (
                <span
                  key={d}
                  className={`mini-shift ${d === i ? 'off' : i === 1 ? 'blue' : 'sage'}`}
                >
                  {d === i ? (
                    'Day off'
                  ) : (
                    <>
                      {i === 1 ? <Moon size={12} /> : <Sun size={12} />}
                      <span>{i === 1 ? '14–22' : '06–14'}</span>
                    </>
                  )}
                </span>
              ))}
            </div>
          ))}
          <div className="mini-roster-footer">
            <span>
              <ShieldCheck size={15} /> Conflicts checked
            </span>
            <span>Ready for what’s next</span>
          </div>
        </div>
        <div className="login-footer">Thoughtful scheduling. Happier teams.</div>
      </section>
      <section className="login-form-side">
        <div className="login-form">
          <div className="mobile-brand">
            <Brand />
          </div>
          {import.meta.env.MODE === 'demo' ? (
            <DemoLogin />
          ) : (
            <>
              <span className="eyebrow">Your workspace awaits</span>
              <h2>{forgot ? 'Let’s get you back in.' : 'Welcome back.'}</h2>
              <p>
                {forgot
                  ? 'We’ll send you a link to reset your password.'
                  : 'Sign in to see what’s next for your team.'}
              </p>
              {message ? (
                <div className="notice success">{message}</div>
              ) : (
                <Form
                  submitLabel={forgot ? 'Send reset link' : 'Sign in to CrewX'}
                  onSubmit={async () => {
                    if (forgot) {
                      const r = await send('/auth/forgot-password', { email });
                      setMessage(r.message);
                    } else await login(email, password);
                  }}
                >
                  <Field label="Email address">
                    <input
                      type="email"
                      autoComplete="username"
                      required
                      placeholder="you@company.com"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                    />
                  </Field>
                  {!forgot && (
                    <Field label="Password">
                      <input
                        type="password"
                        autoComplete="current-password"
                        required
                        placeholder="Enter your password"
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                      />
                    </Field>
                  )}
                </Form>
              )}
              <button
                className="text-button forgot"
                onClick={() => {
                  setForgot(!forgot);
                  setMessage('');
                }}
              >
                {forgot ? 'Back to sign in' : 'Forgot your password?'}
              </button>
              {import.meta.env.DEV && !forgot && (
                <div className="demo-panel">
                  <strong>Take a look around</strong>
                  <p>A demo workspace with 80 synthetic team members.</p>
                  <div className="demo-roles">
                    {[
                      ['Manager', 'manager'],
                      ['Employee', 'employee'],
                      ['System Admin', 'admin'],
                    ].map(([name, role]) => (
                      <button
                        key={role}
                        className={email === `${role}@crewx.demo` ? 'selected' : ''}
                        onClick={() => {
                          setEmail(`${role}@crewx.demo`);
                          setPassword('CrewX-demo-2026!');
                        }}
                      >
                        {name}
                      </button>
                    ))}
                  </div>
                  <small>Select a role, then sign in. Demo changes are saved.</small>
                </div>
              )}
              <div className="secure-note">
                <ShieldCheck size={15} /> Secure access. The right information for your role.
              </div>
            </>
          )}
        </div>
      </section>
    </div>
  );
}
function DemoLogin() {
  const { login } = useAuth();
  const [busy, setBusy] = useState(false),
    [message, setMessage] = useState('');
  const roles = [
    {
      id: 'employee-0001',
      name: 'Manager',
      description: 'Plan shifts and review requests',
      Icon: Users,
    },
    {
      id: 'employee-0002',
      name: 'Employee',
      description: 'View your schedule and request leave',
      Icon: UserRound,
    },
    {
      id: 'admin',
      name: 'System Admin',
      description: 'Manage people, accounts and settings',
      Icon: ShieldCheck,
    },
  ];
  return (
    <>
      <span className="eyebrow">CrewX demo</span>
      <h2>Choose your role.</h2>
      <p>
        Explore a sample workplace with 80 team members. Switch roles anytime to see how changes
        look to your team.
      </p>
      <div className="demo-entry">
        {roles.map(({ id, name, description, Icon }) => (
          <button
            key={id}
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              try {
                await login(id, '');
              } catch (e) {
                setMessage((e as Error).message);
                setBusy(false);
              }
            }}
          >
            <Icon size={22} />
            <span>
              <strong>{name}</strong>
              <small>{description}</small>
            </span>
            <ChevronRight size={18} />
          </button>
        ))}
      </div>
      <p role="status">
        {message ||
          (busy ? 'Opening the demo…' : 'Changes stay in this tab. Use sample information only.')}
      </p>
      <button
        className="text-button"
        disabled={busy}
        onClick={async () => {
          if (!window.confirm('Clear all changes in this tab and restore the sample workspace?'))
            return;
          await send('/auth/reset-demo', {});
          setMessage('Demo reset. Choose a role to start again.');
        }}
      >
        Reset demo
      </button>
    </>
  );
}
export function ResetPassword() {
  const [params] = useSearchParams(),
    [password, setPassword] = useState(''),
    [done, setDone] = useState(false);
  if (import.meta.env.MODE === 'demo') return <Navigate to="/login" replace />;
  return (
    <div className="standalone">
      <Brand />
      <div className="panel reset-card">
        <h1>Choose a new password</h1>
        {done ? (
          <>
            <p>Your password has been reset.</p>
            <Link className="button primary" to="/login">
              Return to sign in
            </Link>
          </>
        ) : (
          <Form
            submitLabel="Reset password"
            onSubmit={async () => {
              await send('/auth/reset-password', { token: params.get('token'), password });
              setDone(true);
            }}
          >
            <Field label="New password" hint="At least 10 characters.">
              <input
                type="password"
                minLength={10}
                required
                autoComplete="new-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
            </Field>
          </Form>
        )}
      </div>
    </div>
  );
}
