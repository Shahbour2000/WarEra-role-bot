import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const root = (f: string) => readFileSync(new URL(`../../../${f}`, import.meta.url), 'utf8');

describe('this repository starts the WarEra bot by default', () => {
  it('root npm start', () => { expect(JSON.parse(root('package.json')).scripts.start).toBe('npm start -w @warera/bot'); });
  it.each(['Dockerfile', 'Dockerfile.warera'])('%s', (f) => {
    const cmd = root(f).split('\n').find((l) => l.startsWith('CMD '))!;
    expect(cmd).toContain('packages/warera-bot/src/main.ts');
  });
});
