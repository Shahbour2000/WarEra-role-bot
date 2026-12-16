import { BOT_COMMANDS } from './commands.js';
import { z } from 'zod';

export class DiscordRest {
  constructor(private readonly token: string, private readonly fetcher: typeof fetch = fetch, private readonly base = 'https://discord.com/api/v10') {}
  async request(path: string, init: RequestInit = {}): Promise<unknown> {
    const response = await this.fetcher(`${this.base}${path}`, { ...init, headers: { authorization: `Bot ${this.token}`, 'content-type': 'application/json', ...init.headers } });
    if (!response.ok) throw new Error(`discord_http_${response.status}`);
    if (response.status === 204) return undefined;
    return response.json();
  }
  async registerCommands(applicationId: string): Promise<void> {
    await this.request(`/applications/${encodeURIComponent(applicationId)}/commands`, { method: 'PUT', body: JSON.stringify(BOT_COMMANDS) });
  }
  async reply(interaction: { id: string; token: string }, content: string, ephemeral = true): Promise<void> {
    await this.request(`/interactions/${encodeURIComponent(interaction.id)}/${encodeURIComponent(interaction.token)}/callback`, {
      method: 'POST', body: JSON.stringify({ type: 4, data: { content, flags: ephemeral ? 64 : 0 } }),
    });
  }
  async defer(interaction: { id: string; token: string }): Promise<void> {
    await this.request(`/interactions/${encodeURIComponent(interaction.id)}/${encodeURIComponent(interaction.token)}/callback`, { method: 'POST', body: JSON.stringify({ type: 5, data: { flags: 64 } }) });
  }
  async editReply(interaction: { application_id: string; token: string }, content: string | {content:string;components:unknown[]}): Promise<void> {
    const response = await this.fetcher(`${this.base}/webhooks/${encodeURIComponent(interaction.application_id)}/${encodeURIComponent(interaction.token)}/messages/@original`, {
      method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify(typeof content==='string'?{content}:content),
    });
    if (!response.ok) throw new Error(`discord_http_${response.status}`);
  }
  async validateAssignableRole(guildId: string, roleId: string): Promise<'ok' | 'unavailable' | 'unsafe' | 'hierarchy'> {
    try {
      const [bot, rolesRaw] = await Promise.all([
        this.request('/users/@me'),
        this.request(`/guilds/${encodeURIComponent(guildId)}/roles`),
      ]);
      const botId = z.object({ id: z.string() }).parse(bot).id;
      const roles = z.array(z.object({ id: z.string(), managed: z.boolean().optional(), permissions: z.string(), position: z.number().int() }).passthrough()).parse(rolesRaw);
      const member = z.object({ roles: z.array(z.string()) }).parse(await this.request(`/guilds/${encodeURIComponent(guildId)}/members/${encodeURIComponent(botId)}`));
      const target = roles.find(role => role.id === roleId);
      if (!target || roleId === guildId || target.managed) return 'unsafe';
      const privileged = (1n << 1n) | (1n << 2n) | (1n << 3n) | (1n << 4n) | (1n << 5n) | (1n << 13n) | (1n << 24n) | (1n << 28n) | (1n << 29n) | (1n << 40n);
      if ((BigInt(target.permissions) & privileged) !== 0n) return 'unsafe';
      const top = Math.max(0, ...roles.filter(role => member.roles.includes(role.id)).map(role => role.position));
      return target.position < top ? 'ok' : 'hierarchy';
    } catch { return 'unavailable'; }
  }
}
