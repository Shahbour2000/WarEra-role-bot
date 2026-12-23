import { describe, expect, it } from 'vitest';
import { countryCodeForName } from '@aon/core';
import { fixture } from './helpers.js';

describe('every country the game lists resolves to the flag of the game’s own code', () => {
  it('fixture 029: name -> code matches', () => {
    const list = (fixture('029').response.body as any).result.data as Array<{ name: string; code: string }>;
    const wrong = list.filter((c) => countryCodeForName(c.name) !== (c.code === 'uk' ? 'GB' : c.code.toUpperCase())).map((c) => `${c.name}: game=${c.code} table=${countryCodeForName(c.name)}`);
    expect(wrong).toEqual([]);
  });
});
