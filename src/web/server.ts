import { Pool } from 'pg';
import { createDashboardApp } from './app.js';
import { PostgresSessionStore } from './sessions.js';

function required(name: string): string { const value = process.env[name]; if (!value) throw new Error(`${name} is required`); return value; }
const appBaseUrl = new URL(required('APP_BASE_URL'));
const sessionSecret = required('SESSION_SECRET');
if (sessionSecret.length < 32) throw new Error('SESSION_SECRET must be at least 32 characters');
if (appBaseUrl.protocol !== 'https:' && !['localhost', '127.0.0.1'].includes(appBaseUrl.hostname)) throw new Error('APP_BASE_URL must use HTTPS outside localhost');
const pool = new Pool({ connectionString: required('DATABASE_URL'), ssl: process.env.DATABASE_SSL === 'true' ? { rejectUnauthorized: true } : undefined });
const app = createDashboardApp({
  config: { appBaseUrl: appBaseUrl.origin, clientId: required('DISCORD_CLIENT_ID'), clientSecret: required('DISCORD_CLIENT_SECRET'), botToken: required('DISCORD_BOT_TOKEN'), redirectUri: process.env.DISCORD_OAUTH_REDIRECT_URI ?? `${appBaseUrl.origin}/auth/callback`, sessionSecret, secureCookies: appBaseUrl.protocol === 'https:' },
  sessions: new PostgresSessionStore(pool),
  guildConfig: {
    async get(guildId) { const row = await pool.query("SELECT locale FROM warera_guilds WHERE guild_id=$1", [guildId]); return { locale: row.rows[0]?.locale === 'ar' ? 'ar' : 'en' }; },
    async setLocale(guildId, locale, actorId) { const client = await pool.connect(); try { await client.query('BEGIN'); await client.query("INSERT INTO warera_guilds(guild_id,locale) VALUES($1,$2) ON CONFLICT(guild_id) DO UPDATE SET locale=EXCLUDED.locale,updated_at=now()", [guildId, locale]); await client.query("INSERT INTO warera_audit_events(guild_id,actor_discord_id,event_type,details) VALUES($1,$2,'guild_locale_updated',$3)", [guildId, actorId, { locale }]); await client.query('COMMIT'); } catch (e) { await client.query('ROLLBACK'); throw e; } finally { client.release(); } },
  },
});
const port = Number(process.env.PORT ?? 3000);
await app.listen({ host: '0.0.0.0', port });
process.on('SIGTERM', async () => { await app.close(); await pool.end(); });
