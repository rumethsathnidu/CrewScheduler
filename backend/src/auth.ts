import { randomBytes, scryptSync, timingSafeEqual, createHash } from 'node:crypto';
import jwt from 'jsonwebtoken';
import type { Request, Response, NextFunction } from 'express';
import type { Prisma, User } from '@prisma/client';
import { db, assert, HttpError } from './db.js';
export type PublicUser = Omit<User, 'passwordHash'>;
declare global {
  namespace Express {
    interface Request {
      user: PublicUser;
      sessionId: string;
      csrf: string;
    }
  }
}
export const hashPassword = (password: string) => {
  const salt = randomBytes(16).toString('hex');
  return `${salt}:${scryptSync(password, salt, 64).toString('hex')}`;
};
export function checkPassword(password: string, hash: string) {
  const [salt, stored] = hash.split(':');
  const actual = scryptSync(password, salt, 64),
    expected = Buffer.from(stored, 'hex');
  return expected.length === actual.length && timingSafeEqual(actual, expected);
}
export const digest = (s: string) => createHash('sha256').update(s).digest('hex');
export function publicUser(user: User): PublicUser {
  const { passwordHash, ...safe } = user;
  return safe;
}
export const cookieOptions = {
  httpOnly: true,
  secure: process.env.NODE_ENV === 'production',
  sameSite: 'lax' as const,
  path: '/',
};
function secret() {
  const value = process.env.JWT_SECRET;
  assert(value && value.length >= 32, 'JWT_SECRET must contain at least 32 characters', 500);
  return value;
}
export async function authenticate(token: string | undefined) {
  if (!token) throw new HttpError(401, 'Please sign in to continue.');
  let payload: jwt.JwtPayload;
  try {
    payload = jwt.verify(token, secret(), { algorithms: ['HS256'] }) as jwt.JwtPayload;
  } catch {
    throw new HttpError(401, 'Your session has expired. Please sign in again.');
  }
  const session = await db.session.findUnique({
    where: { id: payload.sid },
    include: { user: true },
  });
  if (
    !session ||
    session.userId !== payload.sub ||
    !session.user.active ||
    session.expiresAt < new Date()
  )
    throw new HttpError(401, 'Your session has expired. Please sign in again.');
  return session;
}
export async function issueSession(user: User, res: Response) {
  const csrf = randomBytes(32).toString('hex');
  const session = await db.session.create({
    data: { userId: user.id, csrf, expiresAt: new Date(Date.now() + 8 * 3600000) },
  });
  res.cookie(
    'crewx_session',
    jwt.sign({ sid: session.id }, secret(), {
      subject: user.id,
      algorithm: 'HS256',
      expiresIn: '8h',
    }),
    { ...cookieOptions, maxAge: 8 * 3600000 },
  );
  return { user: publicUser(user), csrf };
}
export async function requireAuth(req: Request, _res: Response, next: NextFunction) {
  try {
    const s = await authenticate(req.cookies.crewx_session);
    req.user = publicUser(s.user);
    req.sessionId = s.id;
    req.csrf = s.csrf;
    if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method))
      assert(
        req.headers['x-csrf-token'] === s.csrf,
        'Invalid request token. Refresh and try again.',
        403,
      );
    next();
  } catch (error) {
    next(error);
  }
}
export const allow =
  (...roles: User['role'][]) =>
  (req: Request, _res: Response, next: NextFunction) =>
    roles.includes(req.user.role)
      ? next()
      : next(new HttpError(403, 'You do not have permission for this action.'));
export function canManageDepartment(user: PublicUser, departmentId: string) {
  return (
    user.role === 'ADMIN' || (user.role === 'MANAGER' && user.departmentIds.includes(departmentId))
  );
}
export function requireDepartment(user: PublicUser, id: string) {
  assert(canManageDepartment(user, id), 'This department is outside your access.', 403);
}
export function employeeScope(user: PublicUser): Prisma.EmployeeWhereInput {
  if (user.role === 'ADMIN') return {};
  const allowed: Prisma.EmployeeWhereInput[] = [];
  if (user.employeeId) allowed.push({ id: user.employeeId });
  if (user.role === 'MANAGER') allowed.push({ departmentIds: { hasSome: user.departmentIds } });
  return { OR: allowed };
}

export function canSeeEmployee(
  user: PublicUser,
  employee: { id: string; departmentIds: string[] },
) {
  return (
    user.role === 'ADMIN' ||
    user.employeeId === employee.id ||
    (user.role === 'MANAGER' &&
      employee.departmentIds.some((id) => user.departmentIds.includes(id)))
  );
}
