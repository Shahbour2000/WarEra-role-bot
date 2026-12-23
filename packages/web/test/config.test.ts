import { describe, expect, it } from 'vitest';
import { loadWebConfig } from '../src/config.js';

const env = { APP_BASE_URL: 'https://x.example', DISCORD_CLIENT_ID: '1', DISCORD_CLIENT_SECRET: 's', SESSION_SECRET: 'k'.repeat(32), DISCORD_BOT_TOKEN: 't' };

describe('web configuration', () => {
  it('a variable left empty (as in the template) means "use the default"', () => {
    const c = loadWebConfig({ ...env, DISCORD_OAUTH_REDIRECT_URI: '', SESSION_TTL_HOURS: '' });
    expect(c.redirectUri).toBe('https://x.example/auth/callback');
    expect(c.sessionTtlMs).toBe(6 * 3_600_000);
  });
  it('a session lifetime that is not a positive number is refused', () => {
    for (const v of ['abc', '0', '-1']) expect(() => loadWebConfig({ ...env, SESSION_TTL_HOURS: v })).toThrow(/SESSION_TTL_HOURS/);
  });
});
