import type { DiscordInteraction } from './commands.js';

interface GatewayInfo { url: string; shards?: number; session_start_limit?: { remaining?: number; reset_after?: number } }
interface GatewayFrame { op: number; d?: unknown; s?: number | null; t?: string | null }
export interface GatewayOptions { token: string; onInteraction: (interaction: DiscordInteraction) => Promise<void>; fetcher?: typeof fetch; WebSocketCtor?: typeof WebSocket; log?: (event: string) => void; onFatal?: (event: string) => void; random?: () => number }
const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

/** Single-shard Discord Gateway client for GUILDS and GUILD_MESSAGES-free application commands. */
export class DiscordGateway {
  private stopped = false;
  private socket?: WebSocket;
  private heartbeat: ReturnType<typeof setInterval> | undefined;
  private seq: number | null = null;
  private sessionId: string | undefined;
  private resumeUrl: string | undefined;
  private reconnectDelay = 1_000;
  private runPromise?: Promise<void>;
  private readonly fetcher: typeof fetch;
  private readonly WebSocketCtor: typeof WebSocket;
  private readonly random: () => number;
  private readonly log: (event: string) => void;
  private readonly onFatal: (event: string) => void;

  constructor(private readonly options: GatewayOptions) {
    this.fetcher = options.fetcher ?? fetch;
    this.WebSocketCtor = options.WebSocketCtor ?? WebSocket;
    this.random = options.random ?? Math.random;
    this.log = options.log ?? (() => undefined);
    this.onFatal = options.onFatal ?? this.log;
  }
  start(): Promise<void> { if (!this.runPromise) this.runPromise = this.loop(); return this.runPromise; }
  async stop(): Promise<void> {
    this.stopped = true;
    if (this.heartbeat) clearInterval(this.heartbeat);
    this.socket?.close(1000, 'shutdown');
    await this.runPromise;
  }
  private async gatewayInfo(): Promise<GatewayInfo> {
    const response = await this.fetcher('https://discord.com/api/v10/gateway/bot', { headers: { authorization: `Bot ${this.options.token}` } });
    if (!response.ok) {
      const event = `discord_gateway_discovery_${response.status}`;
      if (response.status === 401 || response.status === 403) { this.stopped = true; this.onFatal(event); }
      throw new Error(event);
    }
    const data = await response.json() as GatewayInfo;
    if (!data.url) throw new Error('discord_gateway_url_missing');
    return data;
  }
  private async loop(): Promise<void> {
    while (!this.stopped) {
      try { const info = await this.gatewayInfo(); await this.connect(info.url); this.reconnectDelay = 1_000; }
      catch (error) { this.log(`gateway_connection_error:${error instanceof Error ? error.message : 'unknown'}`); }
      if (!this.stopped) { await sleep(this.reconnectDelay); this.reconnectDelay = Math.min(this.reconnectDelay * 2, 60_000); }
    }
  }
  private connect(baseUrl: string): Promise<void> {
    return new Promise((resolve, reject) => {
      const canResume = !!this.sessionId && this.seq !== null;
      const url = `${canResume && this.resumeUrl ? this.resumeUrl : baseUrl}?v=10&encoding=json`;
      const socket = new this.WebSocketCtor(url); this.socket = socket;
      let opened = false; let settled = false; let heartbeatAck = true; let heartbeatMs = 0;
      const finish = (error?: Error) => { if (settled) return; settled = true; if (this.heartbeat) clearInterval(this.heartbeat); this.heartbeat = undefined; if (error) reject(error); else resolve(); };
      const send = (op: number, d: unknown) => { if (socket.readyState === 1) socket.send(JSON.stringify({ op, d })); };
      socket.addEventListener('open', () => { opened = true; });
      socket.addEventListener('message', event => {
        try {
          const frame = JSON.parse(String(event.data)) as GatewayFrame;
          if (typeof frame.s === 'number') this.seq = frame.s;
          if (frame.op === 10) {
            const interval = (frame.d as { heartbeat_interval?: number } | undefined)?.heartbeat_interval;
            if (!interval || interval < 1_000) throw new Error('discord_heartbeat_interval_invalid');
            heartbeatMs = interval;
            this.heartbeat = setInterval(() => {
              if (!heartbeatAck) { socket.close(4000, 'heartbeat_timeout'); return; }
              heartbeatAck = false; send(1, this.seq);
            }, heartbeatMs);
            if (canResume && this.sessionId) send(6, { token: this.options.token, session_id: this.sessionId, seq: this.seq });
            else send(2, { token: this.options.token, intents: 1, properties: { os: process.platform, browser: 'warera-role-bot', device: 'warera-role-bot' } });
          } else if (frame.op === 1) { heartbeatAck = false; send(1, this.seq); }
          else if (frame.op === 11) heartbeatAck = true;
          else if (frame.op === 7) socket.close(4000, 'server_reconnect');
          else if (frame.op === 9) { this.sessionId = undefined; this.seq = null; void sleep(1_000 + this.random() * 4_000).then(() => socket.close(4000, 'invalid_session')); }
          else if (frame.op === 0 && frame.t === 'READY') {
            const ready = frame.d as { session_id?: string; resume_gateway_url?: string };
            this.sessionId = ready.session_id; this.resumeUrl = ready.resume_gateway_url;
            this.log('gateway_ready');
          } else if (frame.op === 0 && frame.t === 'RESUMED') this.log('gateway_resumed');
          else if (frame.op === 0 && frame.t === 'INTERACTION_CREATE') {
            void this.options.onInteraction(frame.d as DiscordInteraction).catch(error => this.log(`interaction_dispatch_error:${error instanceof Error ? error.message : 'unknown'}`));
          }
        } catch (error) { this.log(`gateway_frame_error:${error instanceof Error ? error.message : 'invalid_json'}`); }
      });
      socket.addEventListener('error', () => { if (!opened) finish(new Error('discord_gateway_socket_error')); });
      socket.addEventListener('close', event => {
        if (this.heartbeat) clearInterval(this.heartbeat); this.heartbeat = undefined;
        const code = event.code;
        if (code === 4004 || code === 4010 || code === 4011 || code === 4012 || code === 4013 || code === 4014) { finish(new Error(`discord_gateway_fatal_${code}`)); this.stopped = true; this.onFatal(`discord_gateway_fatal_${code}`); return; }
        if (code === 4007 || code === 4009) { this.sessionId = undefined; this.seq = null; }
        finish();
      });
    });
  }
}

