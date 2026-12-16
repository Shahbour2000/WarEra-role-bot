import { z } from 'zod';
import { WarEraClient } from './client.js';
import { findOwnedCompanyCode } from '../domain/account-linking.js';

const listPage = z.object({ items: z.array(z.string().min(1)), nextCursor: z.string().nullable().optional() }).passthrough();
const company = z.object({ _id: z.string().min(1), user: z.string().min(1), name: z.string() }).passthrough();
export type CompanyProofResult =
  | { status: 'verified'; companyId: string; companyName: string }
  | { status: 'not_found'; complete: true }
  | { status: 'unknown'; reason: string };

/** company.getCompanies has returned IDs without a terminal cursor in saved evidence. Missing pagination metadata is never treated as a complete negative. */
export class WarEraCompanyVerifier {
  constructor(private readonly client: WarEraClient, private readonly ownershipEvidenceConfirmed = false, private readonly maxPages = 100) {}

  async verifyOwnedCompanyCode(playerId: string, attemptId: string, codeHash: string): Promise<CompanyProofResult> {
    if (!this.ownershipEvidenceConfirmed) return { status: 'unknown', reason: 'company_ownership_semantics_not_confirmed' };
    const ids: string[] = []; const seenIds = new Set<string>(); const seenCursors = new Set<string>();
    let cursor: string | undefined; let listComplete = false; let listFailure: string | undefined;
    for (let pageNumber = 1; pageNumber <= this.maxPages; pageNumber++) {
      const input = { userId: playerId, perPage: 100, ...(cursor ? { cursor } : {}) };
      const response = await this.client.query('company.getCompanies', input, z.unknown());
      if (response.status !== 'ok') { listFailure = `company_list_${response.status}`; break; }
      const parsed = listPage.safeParse(response.data);
      if (!parsed.success) { listFailure = 'company_list_invalid_shape'; break; }
      let duplicate = false;
      for (const id of parsed.data.items) { if (seenIds.has(id)) { duplicate = true; continue; } seenIds.add(id); ids.push(id); }
      const next = parsed.data.nextCursor;
      if (next === undefined) { listFailure = 'company_list_termination_unproven'; break; }
      if (next === null || next === '') { listComplete = true; break; }
      if (duplicate || seenCursors.has(next)) { listFailure = duplicate ? 'company_list_duplicate_id' : 'company_list_cursor_loop'; break; }
      seenCursors.add(next); cursor = next;
    }
    if (!listComplete && !listFailure) listFailure = 'company_list_page_limit_exceeded';

    const owned: Array<{ id: string; ownerId: string; name: string }> = []; let detailsComplete = true;
    for (const companyId of ids) {
      const response = await this.client.query('company.getById', { companyId }, z.unknown());
      if (response.status !== 'ok') { detailsComplete = false; continue; }
      const parsed = company.safeParse(response.data);
      if (!parsed.success || parsed.data._id !== companyId) { detailsComplete = false; continue; }
      if (parsed.data.user === playerId) owned.push({ id: parsed.data._id, ownerId: parsed.data.user, name: parsed.data.name });
    }
    const proof = findOwnedCompanyCode(attemptId, codeHash, playerId, owned);
    if (proof) return { status: 'verified', ...proof };
    if (listComplete && detailsComplete) return { status: 'not_found', complete: true };
    return { status: 'unknown', reason: listFailure ?? (!detailsComplete ? 'company_details_incomplete' : 'company_list_incomplete') };
  }
}
