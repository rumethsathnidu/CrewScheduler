import { PrismaClient, Prisma } from '@prisma/client';
import dotenv from 'dotenv';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
dotenv.config({
  path: process.env.ENV_FILE || resolve(existsSync('.env') ? '.env' : '../.env'),
  quiet: true,
} as any);
export const db = new PrismaClient();
export type Tx = Prisma.TransactionClient;
export async function transact<T>(fn: (tx: Tx) => Promise<T>): Promise<T> {
  return db.$transaction(
    async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(7334001)`;
      return fn(tx);
    },
    { timeout: 20000, maxWait: 10000 },
  );
}
export class HttpError extends Error {
  constructor(
    public status: number,
    message: string,
    public details?: unknown,
  ) {
    super(message);
  }
}
export function assert(value: unknown, message: string, status = 400): asserts value {
  if (!value) throw new HttpError(status, message);
}
