/**
 * Product branding. The shared runtime ships AoN wording; a product with another game sets its brand once at startup and every
 * user-visible string (bot messages, slash-command descriptions, profile card, dashboard pages) is rewritten on the way out.
 * Pure string replacement: nothing else about a string changes, and the default brand leaves every string byte-identical.
 */
export interface Brand {
  /** Game name, e.g. "Age of Nations" / "WarEra". */ game: string;
  /** Bot name, e.g. "AoN Role Bot" / "WarEra Role Bot". */ bot: string;
  /** Public player-page URL template with `{id}`; omitted / null = the game has no VERIFIED player page, so no link is ever shown (never a guessed URL). */
  playerUrl?: string | null;
}

export const AON_BRAND: Brand = { game: 'Age of Nations', bot: 'AoN Role Bot', playerUrl: 'https://app.ageofnations.world/player/{id}' };
let current: Brand = AON_BRAND;

export function setBrand(b: Brand): void { current = b; }
export function getBrand(): Brand { return current; }

export function brandify(s: string): string {
  if (current === AON_BRAND) return s;
  return s.split('AoN Role Bot').join(current.bot).split('Age of Nations').join(current.game).replace(/\bAoN\b/g, current.game);
}

/** Applies `brandify` to every string inside a JSON-like value (slash-command bodies). */
export function brandifyJson<T>(v: T): T {
  if (current === AON_BRAND) return v;
  if (typeof v === 'string') return brandify(v) as unknown as T;
  if (Array.isArray(v)) return v.map((x) => brandifyJson(x)) as unknown as T;
  if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v as Record<string, unknown>).map(([k, x]) => [k, k === 'name' || k === 'value' ? x : brandifyJson(x)])) as T;
  return v;
}

/** Link to a player's public page in the current product's game, or null when no verified page exists for it. */
export function playerProfileUrl(playerId: string): string | null {
  const tpl = current.playerUrl ?? null;
  return tpl === null ? null : tpl.replace('{id}', encodeURIComponent(playerId));
}
