import { describe, expect, it } from 'vitest';
import { DiscordGateway } from '../src/bot/gateway.js';

class FakeSocket extends EventTarget {
  static latest: FakeSocket | undefined;
  readyState = 1;
  sent: string[] = [];
  constructor(readonly url: string) { super(); FakeSocket.latest = this; }
  send(value: string): void { this.sent.push(value); }
  close(code = 1000, reason = ''): void {
    this.readyState = 3;
    const event = new Event('close'); Object.assign(event, { code, reason }); this.dispatchEvent(event);
  }
  open(): void { this.dispatchEvent(new Event('open')); }
  message(value: unknown): void { const event = new Event('message'); Object.defineProperty(event, 'data', { value: JSON.stringify(value) }); this.dispatchEvent(event); }
}

describe('Discord gateway protocol', () => {
  it('discovers the gateway, identifies with only guild intent and shuts down cleanly', async () => {
    FakeSocket.latest = undefined;
    const gateway = new DiscordGateway({ token: 'bot-secret', WebSocketCtor: FakeSocket as unknown as typeof WebSocket,
      fetcher: async () => Response.json({ url: 'wss://gateway.discord.test' }), onInteraction: async () => undefined });
    const running = gateway.start();
    for (let i = 0; i < 20 && !FakeSocket.latest; i++) await new Promise(resolve => setTimeout(resolve, 0));
    const socket = FakeSocket.latest as unknown as FakeSocket; expect(socket?.url).toBe('wss://gateway.discord.test?v=10&encoding=json');
    socket!.open(); socket!.message({ op: 10, d: { heartbeat_interval: 60_000 } });
    await new Promise(resolve => setTimeout(resolve, 0));
    const identify = socket!.sent.map(value => JSON.parse(value) as { op: number; d: { intents: number; token: string } }).find(value => value.op === 2);
    expect(identify?.d.intents).toBe(1); expect(identify?.d.token).toBe('bot-secret');
    socket!.message({ op: 0, t: 'READY', s: 1, d: { session_id: 'session-1', resume_gateway_url: 'wss://resume.discord.test' } });
    await gateway.stop(); await running;
  });
});


