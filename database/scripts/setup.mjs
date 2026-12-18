import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { execFileSync } from 'node:child_process';
if (!existsSync('.env'))
  writeFileSync(
    '.env',
    readFileSync('.env.example', 'utf8').replace(
      'replace-with-a-random-secret-of-at-least-32-characters',
      randomBytes(48).toString('hex'),
    ),
    { mode: 0o600 },
  );
for (const cmd of ['db:local', 'db:generate', 'db:migrate', 'db:seed'])
  execFileSync('npm', ['run', cmd], { stdio: 'inherit' });
console.log('Ready. Run npm run dev and open http://localhost:5310');
