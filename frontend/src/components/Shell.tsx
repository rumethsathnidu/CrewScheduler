import { useState } from 'react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import {
  LayoutDashboard,
  CalendarDays,
  Users,
  ClipboardList,
  ChartNoAxesCombined,
  Settings,
  History,
  Bell,
  Search,
  Menu,
  LogOut,
  ChevronDown,
  PanelLeftClose,
  UserRound,
  Building2,
} from 'lucide-react';
import { useQuery } from '@tanstack/react-query';
import { DateTime } from 'luxon';
import { useAuth, useBootstrap, useToast } from '../context';
import { api } from '../api';
import type { Notification } from '../types';
import { roleNames } from '@crewx/shared/roles';
import { Avatar, Brand, Loading, ErrorState } from './ui';
export function Shell() {
  const { user, connected, logout } = useAuth(),
    { data, error, isLoading, refetch } = useBootstrap(),
    [open, setOpen] = useState(false),
    [search, setSearch] = useState(''),
    navigate = useNavigate(),
    location = useLocation(),
    toast = useToast();
  const notices = useQuery({
    queryKey: ['notifications'],
    queryFn: () => api<Notification[]>('/notifications'),
  });
  if (isLoading) return <Loading />;
  if (error || !data) return <ErrorState error={error} retry={() => void refetch()} />;
  const demo = import.meta.env.MODE === 'demo';
  const employee = user!.role === 'EMPLOYEE';
  const nav = [
    { to: '/', label: 'Overview', icon: LayoutDashboard },
    { to: '/schedule', label: employee ? 'My schedule' : 'Schedule', icon: CalendarDays },
    ...(!employee ? [{ to: '/people', label: 'People', icon: Users }] : []),
    { to: '/requests', label: 'Requests', icon: ClipboardList },
    ...(!employee
      ? [
          { to: '/reports', label: 'Reports', icon: ChartNoAxesCombined },
          { to: '/activity', label: 'Activity log', icon: History },
        ]
      : []),
  ];
  const unread = notices.data?.filter((n) => !n.readAt).length || 0;
  const active =
    nav.find((x) => x.to === location.pathname)?.label ||
    { '/settings': 'Settings', '/notifications': 'Notifications', '/profile': 'My profile' }[
      location.pathname
    ] ||
    'Workspace';
  return (
    <div className="app-shell">
      {open && (
        <button
          className="sidebar-scrim"
          aria-label="Close navigation"
          onClick={() => setOpen(false)}
        />
      )}
      <aside className={`sidebar ${open ? 'is-open' : ''}`}>
        <div className="sidebar-brand">
          <Brand />
          <button
            className="icon-button mobile-only"
            onClick={() => setOpen(false)}
            aria-label="Close navigation"
          >
            <PanelLeftClose size={18} />
          </button>
        </div>
        <div className="organisation">
          <span className="organisation-icon">
            <Building2 size={20} />
          </span>
          <div>
            <strong>{data.organisation.name}</strong>
            <span>Team workspace</span>
          </div>
          <ChevronDown size={14} />
        </div>
        <div className="nav-caption">Workspace</div>
        <nav>
          {nav.map(({ to, label, icon: Icon }) => (
            <NavLink
              key={to}
              to={to}
              end={to === '/'}
              onClick={() => setOpen(false)}
              className={({ isActive }) => `nav-link ${isActive ? 'active' : ''}`}
            >
              <Icon size={19} />
              <span>{label}</span>
            </NavLink>
          ))}
        </nav>
        <div className="sidebar-bottom">
          <div className="workspace-note">
            <span className={`connection-dot ${demo || connected ? 'online' : ''}`} />
            <div>
              <strong>
                {demo ? 'Demo workspace' : connected ? 'Everything in sync' : 'Reconnecting…'}
              </strong>
              <span>
                {demo
                  ? 'Saved in this tab'
                  : connected
                    ? 'Your team, up to date'
                    : 'Changes are saved on the server'}
              </span>
            </div>
          </div>
          {user!.role !== 'EMPLOYEE' && (
            <NavLink
              to="/settings"
              onClick={() => setOpen(false)}
              className={({ isActive }) => `nav-link ${isActive ? 'active' : ''}`}
            >
              <Settings size={19} />
              <span>Settings & templates</span>
            </NavLink>
          )}
          <button className="account" onClick={() => navigate('/profile')}>
            <Avatar name={user!.name} />
            <div>
              <strong>{user!.name}</strong>
              <span>{roleNames[user!.role]}</span>
            </div>
            <UserRound size={16} />
          </button>
          <button
            className="sign-out"
            onClick={() => void logout().catch((e) => toast(e.message, 'error'))}
          >
            <LogOut size={15} /> {demo ? 'Switch role' : 'Sign out'}
          </button>
        </div>
      </aside>
      <div className="main-shell">
        <header className="topbar">
          <div className="breadcrumb">
            <button
              className="icon-button mobile-only"
              onClick={() => setOpen(true)}
              aria-label="Open navigation"
            >
              <Menu size={21} />
            </button>
            <span className="breadcrumb-root">Workspace</span>
            <span className="slash">/</span>
            <strong>{active}</strong>
          </div>
          <div className="topbar-actions">
            {!employee && (
              <form
                className="global-search"
                onSubmit={(e) => {
                  e.preventDefault();
                  navigate(`/people?q=${encodeURIComponent(search)}`);
                }}
              >
                <Search size={17} />
                <input
                  aria-label="Search people"
                  placeholder="Search your team…"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                />
                <kbd>↵</kbd>
              </form>
            )}
            <span className="topbar-date">
              {DateTime.now().setZone(data.organisation.timezone).toFormat('ccc, d LLL')}
            </span>
            <button
              className="icon-button notification-button"
              aria-label={`Notifications${unread ? `, ${unread} unread` : ''}`}
              onClick={() => navigate('/notifications')}
            >
              <Bell size={20} />
              {unread > 0 && <span />}
            </button>
            <Avatar name={user!.name} size="small" />
          </div>
        </header>
        <main id="main-content" className="main-content">
          <Outlet />
        </main>
        <footer className="app-footer">
          <span>CrewX · A little more clarity in every shift.</span>
          <span>
            {data.organisation.timezone} <span className="footer-divider">/</span>{' '}
            {data.organisation.name}
          </span>
        </footer>
      </div>
    </div>
  );
}
