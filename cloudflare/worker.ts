import { DurableObject } from 'cloudflare:workers';

interface Env {
  API: DurableObjectNamespace<CrewApi>;
  DATABASE_URL: string;
  JWT_SECRET: string;
  SMTP_URL: string;
  MAIL_FROM: string;
  WEB_ORIGIN: string;
}

const port = 4310;
export class CrewApi extends DurableObject<Env> {
  private ready?: Promise<void>;

  private async boot() {
    const api = this.ctx.container!;
    if (!api.running) {
      const { DATABASE_URL, JWT_SECRET, SMTP_URL, MAIL_FROM, WEB_ORIGIN } = this.env;
      api.start({
        image: api.images.base,
        instance: 'standard-1',
        enableInternet: true,
        env: { DATABASE_URL, JWT_SECRET, SMTP_URL, MAIL_FROM, WEB_ORIGIN },
      });
    }
    await api.setInactivityTimeout(600_000);
    const service = api.getTcpPort(port);
    const deadline = Date.now() + 30000;
    while (Date.now() < deadline && api.running) {
      try {
        const probe = await service.fetch('http://container/api/health', {
          signal: AbortSignal.timeout(2000),
        });
        await probe.body?.cancel();
        if (probe.ok) return;
      } catch {
        // Only retry readiness checks. Replaying a write could duplicate it.
      }
      await scheduler.wait(500);
    }
    throw new Error('API startup timed out');
  }

  async fetch(request: Request): Promise<Response> {
    const api = this.ctx.container!;
    if (!api.running) this.ready = undefined;
    this.ready ??= this.boot().catch((error) => {
      this.ready = undefined;
      throw error;
    });
    await this.ready;
    const url = new URL(request.url);
    url.protocol = 'http:';
    url.host = 'container';
    const forwarded = new Request(url, request);
    forwarded.headers.delete('host');
    return api.getTcpPort(port).fetch(forwarded);
  }
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (!/^\/(api|socket\.io)(\/|$)/.test(url.pathname)) return new Response(null, { status: 404 });
    if (url.origin !== env.WEB_ORIGIN) return new Response('Unknown origin', { status: 403 });
    const headers = new Headers(request.headers);
    // Express trusts one proxy. Never forward a caller-provided proxy chain.
    headers.delete('Forwarded');
    headers.delete('X-Forwarded-For');
    const ip = headers.get('CF-Connecting-IP');
    if (ip) headers.set('X-Forwarded-For', ip);
    try {
      // Keep polling, WebSocket upgrades and notification delivery on one instance.
      return await env.API.getByName('crewx').fetch(new Request(request, { headers }));
    } catch {
      return Response.json(
        { error: 'Service temporarily unavailable. Please retry.' },
        {
          status: 503,
          headers: { 'Cache-Control': 'no-store', 'Retry-After': '5' },
        },
      );
    }
  },
} satisfies ExportedHandler<Env>;
