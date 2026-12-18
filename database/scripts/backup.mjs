import dotenv from 'dotenv';
import { spawnSync } from 'node:child_process';
import { mkdirSync, chmodSync, statSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

dotenv.config({ quiet: true });
export function postgresEnvironment(databaseUrl = process.env.DATABASE_URL) {
  if (!databaseUrl) throw new Error('DATABASE_URL is required.');
  const url = new URL(databaseUrl);
  return {
    ...process.env,
    PGHOST: url.hostname,
    PGPORT: url.port || '5432',
    PGUSER: decodeURIComponent(url.username),
    PGPASSWORD: decodeURIComponent(url.password),
    PGDATABASE: url.pathname.slice(1),
    PGSSLMODE: url.searchParams.get('sslmode') || process.env.PGSSLMODE || 'prefer',
  };
}
export function pg(command, args, environment = postgresEnvironment()) {
  const result = spawnSync(command, args, {
    env: environment,
    encoding: 'utf8',
    maxBuffer: 10 * 1024 * 1024,
  });
  if (result.error) throw new Error(`${command} is required: ${result.error.message}`);
  if (result.status !== 0) throw new Error(`${command} failed: ${result.stderr}`);
  return result.stdout.trim();
}
export function backup() {
  process.umask(0o077);
  const dir = resolve(process.env.BACKUP_DIR || '.local/backups');
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const path = resolve(dir, `crewx-${new Date().toISOString().replaceAll(':', '-')}.dump`);
  pg('pg_dump', ['--format=custom', '--no-owner', '--no-acl', '--file', path]);
  chmodSync(path, 0o600);
  return { path, bytes: statSync(path).size };
}
if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const result = backup();
  console.log(JSON.stringify({ status: 'backed-up', ...result, time: new Date().toISOString() }));
}
