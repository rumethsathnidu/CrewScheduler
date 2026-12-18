import { backup, pg, postgresEnvironment } from './backup.mjs';
import { writeFileSync, mkdirSync } from 'node:fs';
const environment = postgresEnvironment();
const name = `crewx_restore_check_${process.pid}_${Date.now()}`;
const snapshot = backup();
const countsSql =
  'SELECT json_build_object(\'employees\',(SELECT count(*) FROM "Employee"),\'rosters\',(SELECT count(*) FROM "Roster"),\'users\',(SELECT count(*) FROM "User"),\'migrations\',(SELECT count(*) FROM "_prisma_migrations"))';
const expected = JSON.parse(pg('psql', ['-Atc', countsSql], environment));
let created = false;
try {
  pg('createdb', [name], { ...environment, PGDATABASE: 'postgres' });
  created = true;
  const target = { ...environment, PGDATABASE: name };
  pg(
    'pg_restore',
    ['--exit-on-error', '--no-owner', '--no-acl', '--dbname', name, snapshot.path],
    target,
  );
  const actual = JSON.parse(pg('psql', ['-Atc', countsSql], target));
  if (JSON.stringify(expected) !== JSON.stringify(actual))
    throw new Error(
      'Restored counts do not match. Run again while user/employee/roster creation is paused.',
    );
  const report = {
    status: 'passed',
    verifiedAt: new Date().toISOString(),
    bytes: snapshot.bytes,
    counts: actual,
  };
  mkdirSync('test-results', { recursive: true });
  writeFileSync('test-results/restore.json', JSON.stringify(report, null, 2) + '\n');
  console.log(JSON.stringify(report, null, 2));
} finally {
  if (created) pg('dropdb', ['--force', name], { ...environment, PGDATABASE: 'postgres' });
}
