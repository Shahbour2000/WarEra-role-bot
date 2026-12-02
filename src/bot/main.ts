import { Pool } from 'pg';
import { WarEraClient } from '../api/client.js';
import { OrganizationRepository } from '../db/organizations.js';
import { PlayerProfileRepository } from '../db/player-profiles.js';
import { createInteractionHandler } from './interaction-handler.js';
import { DiscordGateway } from './gateway.js';
import { DiscordRest } from './discord-rest.js';

function required(name: string): string { const value = process.env[name]; if (!value) throw new Error(`${name} is required`); return value; }
const token = required('DISCORD_BOT_TOKEN');
const applicationId = required('DISCORD_APPLICATION_ID');
const pool = new Pool({ connectionString: required('DATABASE_URL'), ssl: process.env.DATABASE_SSL === 'true' ? { rejectUnauthorized: true } : undefined });
const api = new WarEraClient();
const rest = new DiscordRest(token);
const db = Object.assign(pool, { playerProfiles: new PlayerProfileRepository(pool), organizations: new OrganizationRepository(pool) });
const handler = createInteractionHandler({ api, db, discord: rest, log: message => console.error(JSON.stringify({ level: 'error', message })) });
const gateway = new DiscordGateway({ token, onInteraction: handler, log: message => console.log(JSON.stringify({ level: 'info', message })), onFatal: message => { console.error(JSON.stringify({ level: 'fatal', message })); process.exitCode = 1; void pool.end(); } });

await rest.registerCommands(applicationId);
console.log(JSON.stringify({ level: 'info', event: 'commands_registered' }));
const shutdown = async () => { await gateway.stop(); await pool.end(); process.exit(0); };
process.once('SIGTERM', () => void shutdown());
process.once('SIGINT', () => void shutdown());
await gateway.start();
