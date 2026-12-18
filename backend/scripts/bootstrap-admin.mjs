import dotenv from 'dotenv';
import { PrismaClient } from '@prisma/client';
import { randomBytes, scryptSync } from 'node:crypto';
dotenv.config({ quiet: true });
const { ADMIN_EMAIL, ADMIN_PASSWORD, ADMIN_NAME, ORGANISATION_NAME, ORGANISATION_TIMEZONE } =
  process.env;
if (!ADMIN_EMAIL || !ADMIN_NAME || !ADMIN_PASSWORD || ADMIN_PASSWORD.length < 12)
  throw new Error(
    'Provide ADMIN_EMAIL, ADMIN_NAME, and ADMIN_PASSWORD (at least 12 characters) through private environment variables.',
  );
if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(ADMIN_EMAIL))
  throw new Error('Invalid administrator email.');
const db = new PrismaClient();
try {
  await db.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(7334001)`;
    if (await tx.user.count())
      throw new Error(
        'Bootstrap is only allowed on a database with no users. Manage existing accounts through an administrator.',
      );
    const timezone = ORGANISATION_TIMEZONE || 'Asia/Colombo';
    new Intl.DateTimeFormat('en', { timeZone: timezone }).format();
    await tx.organisation.upsert({
      where: { id: 'crewx' },
      update: {},
      create: { id: 'crewx', name: ORGANISATION_NAME || 'My organisation', timezone },
    });
    const salt = randomBytes(16).toString('hex');
    const passwordHash = `${salt}:${scryptSync(ADMIN_PASSWORD, salt, 64).toString('hex')}`;
    const user = await tx.user.create({
      data: {
        name: ADMIN_NAME,
        email: ADMIN_EMAIL.toLowerCase(),
        passwordHash,
        role: 'ADMIN',
        departmentIds: [],
      },
    });
    await tx.auditEvent.create({
      data: {
        actorId: user.id,
        actorName: user.name,
        action: 'organisation.bootstrapped',
        entityType: 'organisation',
        entityId: 'crewx',
        details: {},
      },
    });
  });
  console.log(
    'Initial administrator created. Remove the ADMIN_PASSWORD environment variable after this one-time command.',
  );
} finally {
  await db.$disconnect();
}
