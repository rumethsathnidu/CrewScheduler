import express from 'express';
import http from 'node:http';
import { resolve } from 'node:path';
import { existsSync } from 'node:fs';
import cors from 'cors';
import helmet from 'helmet';
import cookieParser from 'cookie-parser';
import { Server } from 'socket.io';
import { createAdapter } from '@socket.io/redis-adapter';
import { createClient } from 'redis';
import { ZodError } from 'zod';
import { Prisma } from '@prisma/client';
import { db, HttpError } from './db.js';
import { authenticate, requireAuth, allow } from './auth.js';
import { metrics, metricsSnapshot } from './metrics.js';
import { allowedWebOrigins } from './origins.js';
import { authRouter } from './routes/auth.js';
import { peopleRouter } from './routes/people.js';
import { scheduleRouter } from './routes/schedules.js';
import { requestRouter } from './routes/requests.js';
import { reportRouter } from './routes/reports.js';

if (
  !process.env.JWT_SECRET ||
  process.env.JWT_SECRET.length < 32 ||
  process.env.JWT_SECRET.startsWith('replace-with')
)
  throw new Error('Set a strong JWT_SECRET in .env. Run npm run setup for local development.');
if (process.env.NODE_ENV === 'production' && !process.env.SMTP_URL)
  throw new Error('Production requires SMTP_URL for password resets.');
export const app = express();
const server = http.createServer(app);
const origin = process.env.WEB_ORIGIN || 'http://localhost:5310';
const allowedOrigins = allowedWebOrigins(origin);
const corsOptions = {
  origin: (
    requestOrigin: string | undefined,
    callback: (error: Error | null, allow: boolean) => void,
  ) => callback(null, !requestOrigin || allowedOrigins.has(requestOrigin)),
  credentials: true,
};
app.set('trust proxy', 1);
app.use((_req, res, next) => {
  metrics.requests++;
  res.once('finish', () => {
    if (res.statusCode >= 500) metrics.serverErrors++;
  });
  next();
});
app.use(
  helmet({ contentSecurityPolicy: process.env.NODE_ENV === 'production' ? undefined : false }),
);
app.use(cors(corsOptions));
app.use('/api', (_req, res, next) => {
  res.set('Cache-Control', 'private, no-store');
  next();
});
app.use(express.json({ limit: '256kb' }));
app.use(cookieParser());
app.use((req, res, next) => {
  if (
    !['GET', 'HEAD', 'OPTIONS'].includes(req.method) &&
    req.headers.origin &&
    !allowedOrigins.has(req.headers.origin)
  ) {
    res.status(403).json({ error: 'Request origin is not allowed.' });
    return;
  }
  next();
});
app.get('/api/health', async (_req, res) => {
  try {
    await db.$queryRaw`SELECT 1`;
    res.json({ status: 'ok', service: 'crewx', time: new Date().toISOString() });
  } catch {
    res.status(503).json({ status: 'unavailable' });
  }
});
app.use('/api/v1/auth', authRouter);
app.get('/api/v1/metrics', requireAuth, allow('ADMIN'), async (_req, res) =>
  res.json({
    ...metricsSnapshot(),
    pendingNotifications: await db.outbox.count({ where: { deliveredAt: null } }),
  }),
);
app.use('/api/v1', requireAuth, peopleRouter, scheduleRouter, requestRouter, reportRouter);
app.use('/api', (_req, res) => res.status(404).json({ error: 'Endpoint not found.' }));
const web = resolve(existsSync('frontend/dist') ? 'frontend/dist' : '../frontend/dist');
if (existsSync(web)) {
  app.use(express.static(web));
  app.get('/{*path}', (_req, res) => res.sendFile(resolve(web, 'index.html')));
}
app.use((error: any, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
  if (error.type === 'entity.too.large') {
    res.status(413).json({ error: 'The request exceeds the 256 KB limit.' });
    return;
  }
  if (error.type === 'entity.parse.failed') {
    res.status(400).json({ error: 'The request body must be valid JSON.' });
    return;
  }
  if (error instanceof ZodError) {
    res
      .status(400)
      .json({ error: error.issues.map((e) => `${e.path.join('.')}: ${e.message}`).join('; ') });
    return;
  }
  if (error instanceof HttpError) {
    res.status(error.status).json({ error: error.message, details: error.details });
    return;
  }
  if (error instanceof Prisma.PrismaClientKnownRequestError) {
    if (error.code === 'P2002') {
      res.status(409).json({ error: 'That record already exists. Use a unique email or name.' });
      return;
    }
    if (error.code === 'P2025') {
      res.status(404).json({ error: 'This record no longer exists.' });
      return;
    }
  }
  console.error(
    JSON.stringify({ level: 'error', message: error.message, time: new Date().toISOString() }),
  );
  res.status(500).json({ error: 'Something went wrong. Please try again.' });
});
const io = new Server(server, {
  cors: corsOptions,
  allowRequest: (req, done) =>
    done(null, !req.headers.origin || allowedOrigins.has(req.headers.origin)),
});
io.use(async (socket, next) => {
  try {
    const raw = socket.handshake.headers.cookie || '',
      token = raw
        .split(';')
        .map((x) => x.trim())
        .find((x) => x.startsWith('crewx_session='))
        ?.slice('crewx_session='.length);
    const session = await authenticate(token);
    socket.data.token = token;
    socket.data.userId = session.userId;
    socket.join(`user:${session.userId}`);
    next();
  } catch {
    next(new Error('Not authorised'));
  }
});
if (process.env.REDIS_URL) {
  const pub = createClient({ url: process.env.REDIS_URL }),
    sub = pub.duplicate();
  await Promise.all([pub.connect(), sub.connect()]);
  io.adapter(createAdapter(pub, sub));
}
let delivering = false;
const outbox = setInterval(async () => {
  if (delivering) return;
  delivering = true;
  try {
    await db.$transaction(
      async (tx) => {
        const events = await tx.$queryRaw<
          any[]
        >`SELECT * FROM "Outbox" WHERE "deliveredAt" IS NULL ORDER BY "createdAt" LIMIT 100 FOR UPDATE SKIP LOCKED`;
        for (const e of events) {
          io.to(`user:${e.userId}`).emit(e.event, { ...e.payload, eventId: e.id });
        }
        if (events.length)
          await tx.outbox.updateMany({
            where: { id: { in: events.map((e) => e.id) } },
            data: { deliveredAt: new Date() },
          });
      },
      { timeout: 10000 },
    );
  } catch (e) {
    console.error('Notification delivery will retry.');
  } finally {
    delivering = false;
  }
}, 750);
outbox.unref();
const sessionCheck = setInterval(async () => {
  for (const socket of io.sockets.sockets.values())
    try {
      await authenticate(socket.data.token);
    } catch {
      socket.disconnect(true);
    }
}, 30000);
sessionCheck.unref();
server.listen(
  Number(process.env.PORT || 4310),
  process.env.NODE_ENV === 'production' ? '0.0.0.0' : '127.0.0.1',
  () => console.log(`CrewX API ready at http://localhost:${process.env.PORT || 4310}`),
);
async function shutdown() {
  clearInterval(outbox);
  clearInterval(sessionCheck);
  io.close();
  server.close();
  await db.$disconnect();
  process.exit(0);
}
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
