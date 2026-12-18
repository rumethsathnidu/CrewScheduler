let csrf = '';
export const setCsrf = (token: string) => {
  csrf = token;
};
export class ApiError extends Error {
  constructor(
    message: string,
    public status: number,
    public details?: any,
  ) {
    super(message);
  }
}
export async function api<T = any>(path: string, options: RequestInit = {}): Promise<T> {
  if (import.meta.env.MODE === 'demo') {
    const { demoApi } = await import('./demo/api');
    return demoApi(path, options) as T;
  }
  const response = await fetch(`/api/v1${path}`, {
    ...options,
    credentials: 'include',
    headers: {
      ...(options.body ? { 'Content-Type': 'application/json' } : {}),
      'X-CSRF-Token': csrf,
      ...options.headers,
    },
  });
  const data = await response.json().catch(() => {
    throw new ApiError(
      'The service returned an unexpected response. Please retry.',
      response.status,
    );
  });
  if (!response.ok) {
    if (response.status === 401 && path !== '/auth/login')
      window.dispatchEvent(new Event('auth-expired'));
    throw new ApiError(data.error || 'The request failed.', response.status, data.details);
  }
  return data;
}
export const send = <T = any>(path: string, data: unknown, method = 'POST') =>
  api<T>(path, { method, body: JSON.stringify(data) });
export const qs = (data: Record<string, string | undefined>) =>
  new URLSearchParams(
    Object.entries(data).filter((x): x is [string, string] => x[1] !== undefined),
  ).toString();
