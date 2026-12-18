import React from 'react';
import ReactDOM from 'react-dom/client';
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { QueryClientProvider } from '@tanstack/react-query';
import '@fontsource/inter/latin-400.css';
import '@fontsource/inter/latin-500.css';
import '@fontsource/inter/latin-600.css';
import '@fontsource/manrope/latin-500.css';
import '@fontsource/manrope/latin-600.css';
import '@fontsource/manrope/latin-700.css';
import '@fontsource/manrope/latin-800.css';
import './styles.css';
import { AuthProvider, ToastProvider, queryClient, useAuth } from './context';
import { Shell } from './components/Shell';
import { Loading, Empty } from './components/ui';
import { Login, ResetPassword } from './pages/Login';
const Dashboard = React.lazy(() =>
  import('./pages/Dashboard').then((m) => ({ default: m.Dashboard })),
);
const Schedule = React.lazy(() =>
  import('./pages/Schedule').then((m) => ({ default: m.Schedule })),
);
const People = React.lazy(() => import('./pages/People').then((m) => ({ default: m.People })));
const Requests = React.lazy(() =>
  import('./pages/Requests').then((m) => ({ default: m.Requests })),
);
const Reports = React.lazy(() => import('./pages/Reports').then((m) => ({ default: m.Reports })));
const Settings = React.lazy(() =>
  import('./pages/Settings').then((m) => ({ default: m.Settings })),
);
const Activity = React.lazy(() => import('./pages/Account').then((m) => ({ default: m.Activity })));
const Notifications = React.lazy(() =>
  import('./pages/Account').then((m) => ({ default: m.Notifications })),
);
const Profile = React.lazy(() => import('./pages/Account').then((m) => ({ default: m.Profile })));
function Guard({ children, staff = false }: { children: React.ReactNode; staff?: boolean }) {
  const { user, loading } = useAuth();
  if (loading) return <Loading />;
  if (!user) return <Navigate to="/login" replace />;
  if (staff && user.role === 'EMPLOYEE') return <Navigate to="/" replace />;
  return children;
}
function App() {
  return (
    <BrowserRouter>
      <QueryClientProvider client={queryClient}>
        <AuthProvider>
          <ToastProvider>
            <a className="skip-link" href="#main-content">
              Skip to content
            </a>
            <React.Suspense fallback={<Loading />}>
              <Routes>
                <Route path="/login" element={<Login />} />
                <Route path="/reset-password" element={<ResetPassword />} />
                <Route
                  element={
                    <Guard>
                      <Shell />
                    </Guard>
                  }
                >
                  <Route index element={<Dashboard />} />
                  <Route path="schedule" element={<Schedule />} />
                  <Route
                    path="people"
                    element={
                      <Guard staff>
                        <People />
                      </Guard>
                    }
                  />
                  <Route path="requests" element={<Requests />} />
                  <Route
                    path="reports"
                    element={
                      <Guard staff>
                        <Reports />
                      </Guard>
                    }
                  />
                  <Route
                    path="settings"
                    element={
                      <Guard staff>
                        <Settings />
                      </Guard>
                    }
                  />
                  <Route
                    path="activity"
                    element={
                      <Guard staff>
                        <Activity />
                      </Guard>
                    }
                  />
                  <Route path="notifications" element={<Notifications />} />
                  <Route path="profile" element={<Profile />} />
                  <Route
                    path="*"
                    element={
                      <Empty
                        title="This page is off the roster"
                        description="Choose a page from the navigation to get back to your workspace."
                      />
                    }
                  />
                </Route>
              </Routes>
            </React.Suspense>
          </ToastProvider>
        </AuthProvider>
      </QueryClientProvider>
    </BrowserRouter>
  );
}
ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
