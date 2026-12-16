import type { BotConfig } from '@aon/bot';
import { DEFAULT_BASE_URL } from '@warera/client';

/**
 * WarEra product configuration. Deliberately separate from the AoN one: different variable names for everything game-specific,
 * and no AON_* variable is ever read here (so an AoN `.env` cannot leak into the WarEra bot or the other way round).
 * Shared names (DATABASE_URL, DISCORD_*) hold WarEra's OWN database and WarEra's OWN Discord application.
 * Fails fast with a list of problems; never echoes secret values.
 */
export interface WareraBotConfig extends BotConfig {
  /** Shared request budget, units per minute (server allows 100; default 80). */
  budgetPerMinute: number;
}

export function loadWareraConfig(env: Record<string, string | undefined>): WareraBotConfig {
  const problems = ['DATABASE_URL', 'DISCORD_BOT_TOKEN', 'DISCORD_CLIENT_ID'].filter((k) => !env[k]).map((k) => `${k} is required`);
  const api = env['WARERA_API_BASE_URL'] ?? DEFAULT_BASE_URL;
  try { if (new URL(api).protocol !== 'https:') problems.push('WARERA_API_BASE_URL must be https'); } catch { problems.push('WARERA_API_BASE_URL is not a valid URL'); }
  const budget = Number(env['WARERA_API_BUDGET_PER_MINUTE'] ?? 80);
  if (!Number.isInteger(budget) || budget < 1 || budget > 100) problems.push('WARERA_API_BUDGET_PER_MINUTE must be an integer 1-100');
  const port = Number(env['SERVER_PORT'] ?? env['PORT'] ?? 8080);
  if (!Number.isInteger(port) || port < 1 || port > 65535) problems.push('SERVER_PORT / PORT must be 1-65535');
  if (problems.length) throw new Error(`Invalid configuration:\n - ${problems.join('\n - ')}`);
  return {
    mediaBaseUrl: undefined, databaseUrl: env['DATABASE_URL']!, discordToken: env['DISCORD_BOT_TOKEN']!, clientId: env['DISCORD_CLIENT_ID']!,
    devGuildId: env['DISCORD_DEV_GUILD_ID'], apiBaseUrl: api, port, dbSsl: env['DATABASE_SSL'] === 'true', budgetPerMinute: budget,
  };
}
