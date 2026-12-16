import { afterEach, describe, expect, it } from 'vitest';
import { AON_BRAND, setBrand } from '@aon/core';
import { buildCommands, t } from '../src/index.js';

afterEach(() => setBrand(AON_BRAND));

const flat = (v: unknown): string[] => typeof v === 'string' ? [v] : Array.isArray(v) ? v.flatMap(flat) : v && typeof v === 'object' ? Object.values(v).flatMap(flat) : [];

describe('bot branding', () => {
  it('AoN: user-visible strings keep the Age of Nations wording', () => {
    expect(t('en', 'help')).toMatch(/Age of Nations|AoN/);
  });
  it('WarEra brand: no message of either language still names Age of Nations / AoN', () => {
    setBrand({ game: 'WarEra', bot: 'WarEra Role Bot' });
    for (const k of ['help', 'player_not_found', 'profile_not_linked', 'vt_instructions', 'em_no_identity'] as const) {
      for (const lang of ['en', 'ar'] as const) { const s = t(lang, k, { player: 'X', code: 'C' } as never); expect(s).not.toMatch(/Age of Nations|\bAoN\b/); }
    }
    expect(t('en', 'help')).toContain('WarEra');
  });
  it('WarEra brand: slash-command text is rebranded, command and option NAMES are untouched', async () => {
    const { brandifyJson } = await import('@aon/core');
    const aon = buildCommands(); const names = (cs: any[]) => cs.map((c) => [c.name, (c.options ?? []).map((o: any) => o.name)]);
    setBrand({ game: 'WarEra', bot: 'WarEra Role Bot' });
    const w = brandifyJson(buildCommands()) as any[];
    expect(names(w)).toEqual(names(aon as any[]));
    expect(flat(w).join('\n')).not.toMatch(/Age of Nations|\bAoN\b/);
  });
});
