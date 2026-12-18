import assert from 'node:assert/strict';
import { PrismaClient } from '@prisma/client';
import { randomBytes } from 'node:crypto';
import jwt from 'jsonwebtoken';
import { io, type Socket } from 'socket.io-client';
import { DateTime } from 'luxon';
import { setTimeout as delay } from 'node:timers/promises';
import { mkdir, writeFile } from 'node:fs/promises';
import { harness, Client } from './harness.js';

const h = await harness(4312);
const db = new PrismaClient({ datasources: { db: { url: h.databaseUrl } } });
const sockets: Socket[] = [];
let running = true;
let readers: Promise<void>[] = [];
const latencies: number[] = [];
let requests = 0;
let errors = 0;
try {
  // A single 80-person department makes each generation exercise the full target workforce.
  await db.employee.updateMany({ data: { departmentIds: ['operations'] } });
  await db.shiftTemplate.updateMany({
    where: { departmentId: 'operations' },
    data: { requiredCount: 12 },
  });
  const existing = await db.user.findMany();
  for (let i = existing.length; i < 100; i++) {
    await db.user.create({
      data: {
        name: `Load observer ${i}`,
        email: `load-${i}@crewx.demo`,
        passwordHash: existing[0].passwordHash,
        role: 'MANAGER',
        departmentIds: ['operations'],
      },
    });
  }
  const users = await db.user.findMany({ take: 100 });
  const clients: Client[] = [];
  // Create authenticated fixture sessions outside the timed workload; all requests still
  // pass through the real JWT, database-session, role, and CSRF middleware.
  for (const user of users) {
    const csrf = randomBytes(32).toString('hex');
    const session = await db.session.create({
      data: { userId: user.id, csrf, expiresAt: new Date(Date.now() + 3600000) },
    });
    const token = jwt.sign({ sid: session.id }, h.secret, {
      subject: user.id,
      expiresIn: '1h',
      algorithm: 'HS256',
    });
    const client = new Client(h.origin);
    client.cookie = `crewx_session=${token}`;
    client.csrf = csrf;
    client.user = user;
    clients.push(client);
  }
  await Promise.all(
    clients.map(
      (client) =>
        new Promise<void>((resolve, reject) => {
          const socket = io(h.origin, {
            transports: ['websocket'],
            extraHeaders: { Cookie: client.cookie },
            forceNew: true,
          });
          sockets.push(socket);
          const timer = setTimeout(() => reject(new Error('Socket connection timed out')), 10000);
          socket.once('connect', () => {
            clearTimeout(timer);
            resolve();
          });
          socket.once('connect_error', (error) => {
            clearTimeout(timer);
            reject(error);
          });
        }),
    ),
  );
  assert.equal(sockets.filter((s) => s.connected).length, 100);
  console.log(
    'Connected 100 distinct authenticated users. Running mixed reads and 20 weekly generations.',
  );
  const range = DateTime.now().setZone('Asia/Colombo').startOf('week');
  const paths = [
    '/employees',
    '/notifications',
    '/requests',
    `/rosters?start=${range.toISODate()}&end=${range.plus({ days: 6 }).toISODate()}`,
  ];
  readers = clients.map(async (client, index) => {
    await delay(index * 7);
    let i = 0;
    while (running) {
      const started = performance.now();
      try {
        const response = await client.raw(paths[i++ % paths.length]);
        await response.text();
        if (!response.ok) errors++;
      } catch {
        errors++;
      }
      latencies.push(performance.now() - started);
      requests++;
      await delay(1000 + index * 3);
    }
  });
  const manager = clients.find((c) => c.user.email === 'manager@crewx.demo')!;
  const samples: number[] = [];
  const engine: number[] = [];
  for (let i = 0; i < 20; i++) {
    const start = range.plus({ weeks: 6 + i });
    const began = performance.now();
    const result = await manager.call('/rosters/generate', 'POST', {
      departmentId: 'operations',
      start: start.toISODate(),
      end: start.plus({ days: 6 }).toISODate(),
    });
    samples.push(performance.now() - began);
    engine.push(result.durationMs);
    assert.equal(result.conflicts.length, 0);
    assert.equal(result.gaps.length, 0);
  }
  running = false;
  await Promise.all(readers);
  const percentile = (values: number[], p: number) =>
    Math.round([...values].sort((a, b) => a - b)[Math.ceil(values.length * p) - 1] || 0);
  const report = {
    measuredAt: new Date().toISOString(),
    node: process.version,
    platform: `${process.platform}/${process.arch}`,
    employeesPerGeneration: 80,
    concurrentUsers: 100,
    socketConnections: sockets.filter((s) => s.connected).length,
    generations: samples.length,
    generationHttpP95Ms: percentile(samples, 0.95),
    generationEngineP95Ms: percentile(engine, 0.95),
    readRequests: requests,
    readP95Ms: percentile(latencies, 0.95),
    errors,
    workload:
      '100 authenticated users, one mixed read every 1–1.3 seconds each, plus sequential 7-day roster generation; 252 required positions per week.',
  };
  await mkdir('test-results', { recursive: true });
  await writeFile('test-results/load.json', JSON.stringify(report, null, 2) + '\n');
  console.log(JSON.stringify(report, null, 2));
  assert.equal(errors, 0);
  assert.equal(report.socketConnections, 100);
  assert.ok(
    report.generationHttpP95Ms < 5000,
    'Weekly generation exceeded the five-second p95 target',
  );
  console.log('PASS load and weekly-generation acceptance targets');
} finally {
  running = false;
  await Promise.allSettled(readers);
  sockets.forEach((s) => s.disconnect());
  await db.$disconnect();
  await h.cleanup();
}
