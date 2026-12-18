export function allowedWebOrigins(origin: string, environment = process.env.NODE_ENV) {
  const allowed = new Set([origin]);
  if (environment === 'production') return allowed;

  const url = new URL(origin);
  // Vite prints 127.0.0.1 when bound to IPv4, while local setup uses localhost.
  // Only treat these two loopback names as aliases, on the configured port.
  if (url.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(url.hostname)) {
    url.hostname = url.hostname === 'localhost' ? '127.0.0.1' : 'localhost';
    allowed.add(url.origin);
  }
  return allowed;
}
