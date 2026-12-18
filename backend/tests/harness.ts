import { PrismaClient } from '@prisma/client';
import { execFileSync, spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import dotenv from 'dotenv';
dotenv.config({ quiet: true } as any);
export async function harness(port: number, options: { built?: boolean } = {}) {
  const base = new URL(process.env.DATABASE_URL!),
    testName = `crewx_test_${process.pid}_${Date.now()}`;
  base.pathname = '/postgres';
  const admin = new PrismaClient({ datasources: { db: { url: base.toString() } } });
  await admin.$executeRawUnsafe(`CREATE DATABASE "${testName}"`);
  base.pathname = `/${testName}`;
  const secret = randomBytes(48).toString('hex'),
    env = {
      ...process.env,
      DATABASE_URL: base.toString(),
      NODE_ENV: 'test',
      PORT: String(port),
      WEB_ORIGIN: `http://localhost:${port}`,
      JWT_SECRET: secret,
    };
  let child: ReturnType<typeof spawn> | undefined;
  const cleanup = async () => {
    if (child && !child.killed) {
      child.kill('SIGTERM');
      await Promise.race([new Promise((r) => child!.once('exit', r)), delay(3000)]);
    }
    await admin.$executeRawUnsafe(`DROP DATABASE IF EXISTS "${testName}" WITH (FORCE)`);
    await admin.$disconnect();
  };
  try {
    execFileSync(
      process.execPath,
      [
        'node_modules/prisma/build/index.js',
        'migrate',
        'deploy',
        '--schema',
        'database/prisma/schema.prisma',
      ],
      { env, stdio: 'pipe' },
    );
    execFileSync(process.execPath, ['--import', 'tsx', 'database/seed.ts'], {
      env,
      stdio: 'pipe',
    });
    child = spawn(
      process.execPath,
      options.built
        ? ['backend/dist/src/index.js']
        : ['--import', 'tsx', 'backend/src/index.ts'],
      {
        env: options.built
          ? { ...env, NODE_ENV: 'production', SMTP_URL: 'smtp://127.0.0.1:1025' }
          : env,
        stdio: ['ignore', 'pipe', 'pipe'],
      },
    );
    child.stderr?.on('data', (x) => process.stderr.write(x));
    const origin = `http://127.0.0.1:${port}`;
    let ready = false;
    for (let i = 0; i < 100; i++) {
      try {
        if ((await fetch(`${origin}/api/health`)).ok) {
          ready = true;
          break;
        }
      } catch {}
      await delay(100);
    }
    if (!ready) throw new Error('Test server did not start');
    return { origin, cleanup, databaseUrl: base.toString(), secret };
  } catch (e) {
    await cleanup();
    throw e;
  }
}
export class Client {
  cookie = '';
  csrf = '';
  user: any;
  constructor(public origin: string) {}
  async raw(path: string, method = 'GET', body?: unknown, csrf = true) {
    return fetch(`${this.origin}/api/v1${path}`, {
      method,
      headers: {
        ...(body ? { 'Content-Type': 'application/json' } : {}),
        ...(this.cookie ? { Cookie: this.cookie } : {}),
        ...(csrf ? { 'X-CSRF-Token': this.csrf } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    });
  }
  async call(path: string, method = 'GET', body?: unknown) {
    const r = await this.raw(path, method, body);
    const data = await r.json();
    if (!r.ok) throw new Error(`${method} ${path}: ${r.status} ${JSON.stringify(data)}`);
    return data;
  }
  async login(email: string) {
    const r = await this.raw('/auth/login', 'POST', { email, password: 'CrewX-demo-2026!' });
    const body = await r.json();
    if (!r.ok) throw new Error(JSON.stringify(body));
    this.cookie = r.headers.getSetCookie()[0].split(';')[0];
    this.csrf = body.csrf;
    this.user = body.user;
    return this;
  }
}
