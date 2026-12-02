import { createHash } from 'node:crypto';
import { Pool } from 'pg';

export interface GuildAccess { id: string; name: string; owner: boolean; permissions: string }
export interface DashboardSession { discordUserId: string; username: string; csrfToken: string; guilds: GuildAccess[]; expiresAt: number }
export interface SessionStore {
  get(token: string): Promise<DashboardSession | undefined>;
  put(token: string, session: DashboardSession): Promise<void>;
  delete(token: string): Promise<void>;
}

const hash = (token: string) => createHash('sha256').update(token).digest('hex');
export class PostgresSessionStore implements SessionStore {
  constructor(private readonly pool: Pool) {}
  async get(token: string): Promise<DashboardSession | undefined> {
    const result = await this.pool.query('SELECT session_json FROM warera_web_sessions WHERE id_hash=$1 AND expires_at > now()', [hash(token)]);
    return result.rows[0]?.session_json as DashboardSession | undefined;
  }
  async put(token: string, session: DashboardSession): Promise<void> {
    await this.pool.query('INSERT INTO warera_web_sessions(id_hash,session_json,expires_at) VALUES($1,$2,$3) ON CONFLICT(id_hash) DO UPDATE SET session_json=EXCLUDED.session_json, expires_at=EXCLUDED.expires_at', [hash(token), session, new Date(session.expiresAt)]);
  }
  async delete(token: string): Promise<void> { await this.pool.query('DELETE FROM warera_web_sessions WHERE id_hash=$1', [hash(token)]); }
}

export class MemorySessionStore implements SessionStore {
  private readonly sessions = new Map<string, DashboardSession>();
  async get(token: string): Promise<DashboardSession | undefined> { return this.sessions.get(hash(token)); }
  async put(token: string, session: DashboardSession): Promise<void> { this.sessions.set(hash(token), structuredClone(session)); }
  async delete(token: string): Promise<void> { this.sessions.delete(hash(token)); }
}
