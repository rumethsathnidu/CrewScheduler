import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { QueryClient, useQuery, useQueryClient } from '@tanstack/react-query';
import { io } from 'socket.io-client';
import { api, setCsrf, send } from './api';
import type { User, Bootstrap } from './types';
export const queryClient = new QueryClient({
  defaultOptions: { queries: { retry: 1, staleTime: 15000, refetchOnWindowFocus: true } },
});
interface AuthState {
  user: User | null;
  loading: boolean;
  connected: boolean;
  login: (email: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
  refresh: () => Promise<void>;
}
const Auth = createContext<AuthState>(null!);
export const useAuth = () => useContext(Auth);
export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null),
    [loading, setLoading] = useState(true),
    [connected, setConnected] = useState(false);
  const client = useQueryClient();
  const refresh = async () => {
    try {
      const r = await api<{ user: User; csrf: string }>('/auth/me');
      setCsrf(r.csrf);
      setUser(r.user);
    } catch {
      setCsrf('');
      client.clear();
      setUser(null);
    } finally {
      setLoading(false);
    }
  };
  useEffect(() => {
    void refresh();
    const expired = () => {
      setUser(null);
      setCsrf('');
      client.clear();
    };
    window.addEventListener('auth-expired', expired);
    return () => window.removeEventListener('auth-expired', expired);
  }, []);
  useEffect(() => {
    if (!user || import.meta.env.MODE === 'demo') return;
    const socket = io({ withCredentials: true });
    socket.on('connect', () => {
      setConnected(true);
      void client.invalidateQueries();
    });
    socket.on('disconnect', (reason) => {
      setConnected(false);
      if (reason === 'io server disconnect') void refresh();
    });
    socket.on('connect_error', () => setConnected(false));
    socket.on('notification', () => {
      void client.invalidateQueries();
    });
    socket.on('refresh', () => {
      void client.invalidateQueries();
    });
    return () => {
      socket.disconnect();
      setConnected(false);
    };
  }, [user?.id]);
  const login = async (email: string, password: string) => {
    const r = await send<{ user: User; csrf: string }>('/auth/login', { email, password });
    client.clear();
    setCsrf(r.csrf);
    setUser(r.user);
  };
  const logout = async () => {
    await send('/auth/logout', {});
    setCsrf('');
    setUser(null);
    client.clear();
  };
  return (
    <Auth.Provider value={{ user, loading, connected, login, logout, refresh }}>
      {children}
    </Auth.Provider>
  );
}
export function useBootstrap() {
  return useQuery({ queryKey: ['bootstrap'], queryFn: () => api<Bootstrap>('/bootstrap') });
}
const ToastContext = createContext<(message: string, tone?: 'success' | 'error') => void>(() => {});
export const useToast = () => useContext(ToastContext);
export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<{ id: number; message: string; tone: string }[]>([]);
  const toast = (message: string, tone = 'success') => {
    const id = Date.now() + Math.random();
    setToasts((x) => [...x, { id, message, tone }]);
    window.setTimeout(() => setToasts((x) => x.filter((t) => t.id !== id)), 6000);
  };
  return (
    <ToastContext.Provider value={toast}>
      {children}
      <div className="toast-stack" aria-live="polite">
        {toasts.map((t) => (
          <button
            key={t.id}
            className={`toast ${t.tone}`}
            onClick={() => setToasts((x) => x.filter((y) => y.id !== t.id))}
          >
            {t.message}
          </button>
        ))}
      </div>
    </ToastContext.Provider>
  );
}
