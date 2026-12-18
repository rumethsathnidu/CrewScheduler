import { Router } from 'express';
import { z } from 'zod';
import { randomBytes } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import nodemailer from 'nodemailer';
import { rateLimit, ipKeyGenerator } from 'express-rate-limit';
import { db, assert, transact } from '../db.js';
import {
  issueSession,
  checkPassword,
  hashPassword,
  digest,
  publicUser,
  requireAuth,
  cookieOptions,
} from '../auth.js';
import { audit } from '../domain.js';
export const authRouter = Router();
const limit = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 300,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  message: { error: 'Too many attempts. Please try again in 15 minutes.' },
});
const accountLimit = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  keyGenerator: (req) =>
    `${ipKeyGenerator(req.ip || 'unknown')}:${String(req.body?.email || '')
      .toLowerCase()
      .slice(0, 254)}`,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  skipSuccessfulRequests: true,
  message: { error: 'Too many attempts for this account. Please try again in 15 minutes.' },
});
const password = z.string().min(10, 'Use at least 10 characters.').max(200);
authRouter.post('/login', limit, accountLimit, async (req, res) => {
  const input = z
    .object({ email: z.string().email(), password: z.string().max(200) })
    .parse(req.body);
  const user = await db.user.findUnique({ where: { email: input.email.toLowerCase() } });
  assert(
    user && user.active && checkPassword(input.password, user.passwordHash),
    'Email or password is incorrect.',
    401,
  );
  res.json(await issueSession(user, res));
});
authRouter.post('/forgot-password', limit, async (req, res) => {
  const input = z.object({ email: z.string().email() }).parse(req.body);
  const user = await db.user.findUnique({ where: { email: input.email.toLowerCase() } });
  if (user?.active) {
    const token = randomBytes(32).toString('hex');
    await db.passwordReset.create({
      data: {
        userId: user.id,
        tokenHash: digest(token),
        expiresAt: new Date(Date.now() + 30 * 60000),
      },
    });
    const link = `${process.env.WEB_ORIGIN || 'http://localhost:5310'}/reset-password?token=${token}`;
    const text = `Reset your CrewX password: ${link}\nThis single-use link expires in 30 minutes. If you did not request it, ignore this email.`;
    if (process.env.SMTP_URL) {
      await nodemailer.createTransport(process.env.SMTP_URL).sendMail({
        from: process.env.MAIL_FROM,
        to: user.email,
        subject: 'Reset your CrewX password',
        text,
      });
    } else if (process.env.NODE_ENV !== 'production') {
      const dir = resolve(process.env.INIT_CWD || process.cwd(), '.local/mail');
      await mkdir(dir, { recursive: true, mode: 0o700 });
      await writeFile(resolve(dir, `${Date.now()}.txt`), `To: ${user.email}\n${text}`, {
        mode: 0o600,
      });
    }
  }
  res.json({ message: 'If that account exists, a reset link has been sent.' });
});
authRouter.post('/reset-password', limit, async (req, res) => {
  const input = z.object({ token: z.string().min(32).max(200), password }).parse(req.body);
  await transact(async (tx) => {
    const token = await tx.passwordReset.findUnique({ where: { tokenHash: digest(input.token) } });
    assert(
      token && !token.usedAt && token.expiresAt > new Date(),
      'This reset link has expired or has already been used.',
    );
    await tx.user.update({
      where: { id: token.userId },
      data: { passwordHash: hashPassword(input.password) },
    });
    await tx.passwordReset.updateMany({
      where: { userId: token.userId, usedAt: null },
      data: { usedAt: new Date() },
    });
    await tx.session.deleteMany({ where: { userId: token.userId } });
  });
  res.json({ message: 'Password reset. You can now sign in.' });
});
authRouter.use(requireAuth);
authRouter.get('/me', (req, res) => res.json({ user: req.user, csrf: req.csrf }));
authRouter.post('/logout', async (req, res) => {
  await db.session.deleteMany({ where: { id: req.sessionId } });
  res.clearCookie('crewx_session', cookieOptions).json({ ok: true });
});
authRouter.patch('/profile', async (req, res) => {
  const data = z.object({ name: z.string().trim().min(2).max(100) }).parse(req.body);
  const u = await db.user.update({ where: { id: req.user.id }, data });
  res.json(publicUser(u));
});
authRouter.post('/change-password', async (req, res) => {
  const input = z.object({ currentPassword: z.string().max(200), password }).parse(req.body);
  await transact(async (tx) => {
    const u = await tx.user.findUniqueOrThrow({ where: { id: req.user.id } });
    assert(
      checkPassword(input.currentPassword, u.passwordHash),
      'Your current password is incorrect.',
    );
    await tx.user.update({
      where: { id: u.id },
      data: { passwordHash: hashPassword(input.password) },
    });
    await tx.session.deleteMany({ where: { userId: u.id } });
    await tx.passwordReset.updateMany({
      where: { userId: u.id, usedAt: null },
      data: { usedAt: new Date() },
    });
    await audit(tx, req.user, 'password.changed', 'user', u.id);
  });
  res.clearCookie('crewx_session', cookieOptions).json({ ok: true });
});
