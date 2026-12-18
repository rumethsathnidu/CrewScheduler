import { describe, expect, it, vi } from 'vitest';
import worker, { CrewApi } from '../../cloudflare/worker';

vi.mock('cloudflare:workers', () => ({
  DurableObject: class {
    constructor(
      public ctx: unknown,
      public env: unknown,
    ) {}
  },
}));

const origin = 'https://crew.example.org';
function fixture() {
  const fetch = vi.fn(async (_request: Request) => new Response('ok'));
  const getByName = vi.fn(() => ({ fetch }));
  const env = { WEB_ORIGIN: origin, API: { getByName } } as unknown as Parameters<
    typeof worker.fetch
  >[1];
  return { env, getByName, fetch };
}

describe('Cloudflare routing', () => {
  it('keeps the socket query and replaces the forwarded IP chain', async () => {
    const { env, getByName, fetch } = fixture();
    const url = origin + '/socket.io/?EIO=4&transport=polling';
    await worker.fetch(
      new Request(url, {
        headers: { 'CF-Connecting-IP': '192.0.2.5', 'X-Forwarded-For': '192.0.2.1' },
      }),
      env,
    );
    expect(getByName).toHaveBeenCalledWith('crewx');
    const forwarded = fetch.mock.calls[0][0];
    expect(forwarded.url).toBe(url);
    expect(forwarded.headers.get('X-Forwarded-For')).toBe('192.0.2.5');
  });
  it('keeps unrelated requests and unknown hosts out of the container', async () => {
    const { env, fetch } = fixture();
    expect((await worker.fetch(new Request(origin + '/missing.js'), env)).status).toBe(404);
    expect((await worker.fetch(new Request('https://other.example/api/health'), env)).status).toBe(
      403,
    );
    expect(fetch).not.toHaveBeenCalled();
  });
  it('does not replay a failed write', async () => {
    const { env, fetch } = fixture();
    fetch.mockRejectedValueOnce(new Error('offline'));
    const result = await worker.fetch(
      new Request(origin + '/api/v1/leave', { method: 'POST' }),
      env,
    );
    expect(result.status).toBe(503);
    expect(fetch).toHaveBeenCalledTimes(1);
  });
  it('shares one readiness probe and forwards request bodies after a cold start', async () => {
    const { env } = fixture();
    const service = vi.fn(
      async (r: Request | string) => new Response(typeof r === 'string' ? 'ok' : await r.text()),
    );
    const container = {
      running: false,
      images: { base: 'image' },
      start: vi.fn(() => {
        container.running = true;
      }),
      setInactivityTimeout: vi.fn(),
      getTcpPort: () => ({ fetch: service }),
    };
    const api = new CrewApi(
      { container } as unknown as ConstructorParameters<typeof CrewApi>[0],
      env,
    );
    const results = await Promise.all(
      ['first', 'second'].map((body) =>
        api.fetch(new Request(origin + '/api/v1/leave', { method: 'POST', body })),
      ),
    );
    expect(container.start).toHaveBeenCalledTimes(1);
    expect(service).toHaveBeenCalledTimes(3);
    expect(await Promise.all(results.map((r) => r.text()))).toEqual(['first', 'second']);
  });
});
