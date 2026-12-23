import { describe, expect, it } from 'vitest';
import { loadWareraConfig } from '../src/config.js';

const base = { DATABASE_URL: 'postgresql://u:p@db.example/warera', DISCORD_BOT_TOKEN: 'tok', DISCORD_CLIENT_ID: '123456789012345678' };

describe('WarEra configuration', () => {
  it('minimal valid environment => defaults (WarEra API, 80/min budget, port 8080, SSL off like AoN)', () => {
    const c = loadWareraConfig(base);
    expect(c).toMatchObject({ databaseUrl: base.DATABASE_URL, discordToken: 'tok', clientId: '123456789012345678', apiBaseUrl: 'https://api2.warera.io/trpc', budgetPerMinute: 80, port: 8080, dbSsl: false });
    expect(c.mediaBaseUrl).toBeUndefined(); expect(c.devGuildId).toBeUndefined();
  });
  it('honours the documented WarEra variables', () => {
    const c = loadWareraConfig({ ...base, WARERA_API_BASE_URL: 'https://example.test/trpc', WARERA_API_BUDGET_PER_MINUTE: '50', SERVER_PORT: '9000', DATABASE_SSL: 'true', DISCORD_DEV_GUILD_ID: '42' });
    expect(c).toMatchObject({ apiBaseUrl: 'https://example.test/trpc', budgetPerMinute: 50, port: 9000, dbSsl: true, devGuildId: '42' });
  });
  it('SERVER_PORT wins over PORT; PORT is the fallback', () => {
    expect(loadWareraConfig({ ...base, SERVER_PORT: '9001', PORT: '9002' }).port).toBe(9001);
    expect(loadWareraConfig({ ...base, PORT: '9002' }).port).toBe(9002);
  });
  it('lists EVERY problem at once and never echoes a secret value', () => {
    let msg = ''; try { loadWareraConfig({ DISCORD_BOT_TOKEN: 'super-secret-token', WARERA_API_BASE_URL: 'http://insecure', WARERA_API_BUDGET_PER_MINUTE: '500', SERVER_PORT: '0' }); } catch (e) { msg = (e as Error).message; }
    expect(msg).toMatch(/DATABASE_URL is required/); expect(msg).toMatch(/DISCORD_CLIENT_ID is required/); expect(msg).toMatch(/must be https/);
    expect(msg).toMatch(/BUDGET_PER_MINUTE must be an integer 1-100/); expect(msg).toMatch(/SERVER_PORT \/ PORT must be 1-65535/);
    expect(msg).not.toContain('super-secret-token');
  });
  it('rejects a malformed API URL and non-integer budgets', () => {
    expect(() => loadWareraConfig({ ...base, WARERA_API_BASE_URL: 'not a url' })).toThrow(/not a valid URL/);
    expect(() => loadWareraConfig({ ...base, WARERA_API_BUDGET_PER_MINUTE: '12.5' })).toThrow(/integer/);
    expect(() => loadWareraConfig({ ...base, WARERA_API_BUDGET_PER_MINUTE: '0' })).toThrow(/integer/);
  });
  it('never reads any AON_* variable (an AoN environment cannot leak into the WarEra bot)', () => {
    const c = loadWareraConfig({ ...base, AON_API_BASE_URL: 'https://aon.example/api', AON_MEDIA_BASE_URL: 'https://aon.example/media' });
    expect(c.apiBaseUrl).toBe('https://api2.warera.io/trpc'); expect(c.mediaBaseUrl).toBeUndefined();
  });
});

describe('variables left empty', () => {
  it('fall back to their defaults', () => {
    const c = loadWareraConfig({ DATABASE_URL: 'postgres://x', DISCORD_BOT_TOKEN: 't', DISCORD_CLIENT_ID: '1', WARERA_API_BASE_URL: '', WARERA_API_BUDGET_PER_MINUTE: '', SERVER_PORT: '', PORT: '' });
    expect(c).toMatchObject({ apiBaseUrl: 'https://api2.warera.io/trpc', budgetPerMinute: 80, port: 8080 });
  });
});
