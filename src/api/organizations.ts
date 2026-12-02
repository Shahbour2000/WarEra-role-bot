import { z } from 'zod';
import { WarEraClient } from './client.js';
import { FetchResult } from './evidence.js';
import { collectCursorPages, PageCollection } from './pagination.js';
import { cursorPageSchema } from './schemas.js';
import { GovernmentSnapshot, MuSnapshot, normalizeGovernment, normalizeMu, normalizeParty, organizationWireSchema, PartySnapshot } from '../domain/organizations.js';

export class WarEraOrganizationClient {
  constructor(private readonly api: WarEraClient, private readonly now: () => Date = () => new Date()) {}

  async getParty(partyId: string): Promise<FetchResult<PartySnapshot>> {
    const response = await this.api.query('party.getById', { partyId }, z.unknown());
    if (response.status !== 'ok') return response;
    const data = normalizeParty(response.data, this.now().toISOString(), partyId);
    return data ? { status: 'ok', complete: true, data } : { status: 'incomplete', reason: 'invalid_or_mismatched_party' };
  }

  async listParties(): Promise<PageCollection<PartySnapshot> | { status: 'incomplete'; items: PartySnapshot[]; pages: number; reason: string }> {
    const result = await collectCursorPages(
      async cursor => {
        const response = await this.api.query('party.getManyPaginated', cursor ? { cursor } : {}, cursorPageSchema);
        return response;
      },
      organizationWireSchema,
      entity => entity._id,
    );
    if (result.status === 'incomplete') return { ...result, items: result.items.flatMap(item => {
      const party = normalizeParty(item, this.now().toISOString()); return party ? [party] : [];
    }) };
    return { ...result, items: result.items.map(item => normalizeParty(item, this.now().toISOString())!) };
  }

  async getMu(muId: string): Promise<FetchResult<MuSnapshot>> {
    const [muResponse, memberResponse] = await Promise.all([
      this.api.query('mu.getById', { muId }, z.unknown()),
      this.api.query('muMember.getByMu', { muId }, z.array(z.unknown())),
    ]);
    if (muResponse.status !== 'ok') return muResponse;
    const data = normalizeMu(muResponse.data, memberResponse.status === 'ok' ? memberResponse.data : undefined, this.now().toISOString(), muId);
    if (!data) return { status: 'incomplete', reason: 'invalid_or_mismatched_mu' };
    if (memberResponse.status !== 'ok') {
      data.sourceComplete = false;
      data.raw.memberRecordsFetch = memberResponse.status;
    }
    return { status: 'ok', complete: true, data };
  }

  async listMus(): Promise<PageCollection<MuSnapshot> | { status: 'incomplete'; items: MuSnapshot[]; pages: number; reason: string }> {
    const result = await collectCursorPages(
      async cursor => this.api.query('mu.getManyPaginated', cursor ? { cursor } : {}, cursorPageSchema),
      organizationWireSchema,
      entity => entity._id,
    );
    if (result.status === 'incomplete') return { ...result, items: result.items.flatMap(item => { const mu = normalizeMu(item); return mu ? [mu] : []; }) };
    return { ...result, items: result.items.map(item => normalizeMu(item)!) };
  }

  async getGovernment(countryId: string): Promise<FetchResult<GovernmentSnapshot>> {
    const response = await this.api.query('government.getByCountryId', { countryId }, z.unknown());
    if (response.status !== 'ok') return response;
    const data = normalizeGovernment(response.data, this.now().toISOString(), countryId);
    return data ? { status: 'ok', complete: true, data } : { status: 'incomplete', reason: 'invalid_or_mismatched_government' };
  }
}
