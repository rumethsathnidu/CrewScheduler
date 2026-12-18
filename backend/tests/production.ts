import assert from 'node:assert/strict';
import { harness } from './harness.js';

// Exercise the compiled entry point and static hosting, independently of Vite.
// The SMTP value only satisfies startup configuration; no email is sent here.
const server = await harness(4315, { built: true });
try {
  const root = await fetch(server.origin);
  assert.equal(root.status, 200);
  assert.match(root.headers.get('content-type') || '', /text\/html/);
  assert.match(root.headers.get('content-security-policy') || '', /default-src 'self'/);
  const html = await root.text();
  assert.match(html, /<div id="root"><\/div>/);
  const assets = [...html.matchAll(/(?:src|href)="(\/assets\/[^"\s]+)"/g)].map((match) => match[1]);
  assert(assets.some((asset) => asset.endsWith('.js')));
  assert(assets.some((asset) => asset.endsWith('.css')));
  for (const asset of assets) {
    const response = await fetch(`${server.origin}${asset}`);
    assert.equal(response.status, 200, asset);
    assert(!response.headers.get('content-type')?.includes('text/html'), asset);
  }
  const deepLink = await fetch(`${server.origin}/schedule`);
  assert.equal(await deepLink.text(), html);
  const missingApi = await fetch(`${server.origin}/api/no-such-route`);
  assert.equal(missingApi.status, 404);
  assert.match(missingApi.headers.get('content-type') || '', /application\/json/);
  const configuredOrigin = 'http://localhost:4315';
  for (const origin of [server.origin, 'https://untrusted.example', 'null']) {
    const blocked = await fetch(`${server.origin}/api/v1/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: origin },
      body: JSON.stringify({ email: 'manager@crewx.demo', password: 'CrewX-demo-2026!' }),
    });
    assert.equal(blocked.status, 403, origin);
    assert.equal(blocked.headers.get('access-control-allow-origin'), null);
    assert.equal((await blocked.json()).error, 'Request origin is not allowed.');
  }
  const login = await fetch(`${server.origin}/api/v1/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Origin: configuredOrigin },
    body: JSON.stringify({ email: 'manager@crewx.demo', password: 'CrewX-demo-2026!' }),
  });
  assert.equal(login.status, 200);
  assert.equal(login.headers.get('access-control-allow-origin'), configuredOrigin);
  assert.match(login.headers.get('cache-control') || '', /no-store/);
  const oversized = await fetch(`${server.origin}/api/v1/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ data: 'x'.repeat(256 * 1024) }),
  });
  assert.equal(oversized.status, 413);
  const cookie = login.headers.getSetCookie()[0];
  assert.match(cookie, /HttpOnly/);
  assert.match(cookie, /Secure/);
  assert.match(cookie, /SameSite=Lax/);
  console.log(
    'Production smoke passed: compiled startup, database health, SPA/deep links, JS/CSS assets, CSP, JSON API 404, strict origin policy, and secure session cookie.',
  );
} finally {
  await server.cleanup();
}
