import { describe, expect, it } from 'vitest';
import { allowedWebOrigins } from '../src/origins';

describe('web origin policy', () => {
  it.each(['localhost', '127.0.0.1'])(
    'allows either local hostname when configured with %s',
    (host) => {
      const allowed = allowedWebOrigins(`http://${host}:5310`, 'development');
      expect([...allowed].sort()).toEqual(['http://127.0.0.1:5310', 'http://localhost:5310']);
      for (const origin of [
        'http://localhost:5311',
        'http://127.0.0.1:4310',
        'https://localhost:5310',
        'http://localhost.attacker.example:5310',
        'http://192.168.1.2:5310',
        'null',
      ])
        expect(allowed.has(origin)).toBe(false);
    },
  );

  it.each(['http://localhost:5310', 'http://127.0.0.1:5310', 'https://crew.example.com'])(
    'keeps production restricted to %s',
    (origin) => expect([...allowedWebOrigins(origin, 'production')]).toEqual([origin]),
  );

  it('does not add local origins to a non-local configuration', () => {
    expect([...allowedWebOrigins('https://crew.example.com', 'development')]).toEqual([
      'https://crew.example.com',
    ]);
  });
});
