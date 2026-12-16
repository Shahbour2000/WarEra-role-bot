import { createHash, randomInt, timingSafeEqual, randomUUID } from 'node:crypto';

export const ACCOUNT_VERIFICATION = { ttlMs: 30 * 60_000, maxChecks: 10, minCheckIntervalMs: 20_000, maxAttemptsPerDay: 8 } as const;
const alphabet = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';
const prefix = 'WERA';
export function generateAccountVerificationCode(rand: (max: number) => number = max => randomInt(max)): string {
  let body = ''; for (let i = 0; i < 10; i++) body += alphabet[rand(alphabet.length)]!;
  return `${prefix}-${body}`;
}
export const newVerificationAttemptId = (): string => randomUUID();
export const normalizeVerificationCode = (value: string): string => value.normalize('NFKC').toUpperCase().replace(/[^A-Z0-9]/g, '');
export function hashVerificationCode(attemptId: string, code: string): string {
  return createHash('sha256').update(`warera-account-proof:v1:${attemptId}:${normalizeVerificationCode(code)}`).digest('hex');
}
export function extractVerificationCandidates(text: string): string[] {
  const flat = normalizeVerificationCode(text); const out = new Set<string>();
  const pattern = new RegExp(`${prefix}([${alphabet}]{10})`, 'g');
  for (let match = pattern.exec(flat); match; match = pattern.exec(flat)) { out.add(`${prefix}-${match[1]}`); pattern.lastIndex = match.index + 1; }
  return [...out];
}
export interface CompanyNameProof { companyId: string; companyName: string }
export function findOwnedCompanyCode(attemptId: string, expectedHash: string, expectedPlayerId: string, companies: readonly { id: string; ownerId: string; name: string }[]): CompanyNameProof | undefined {
  for (const company of companies) {
    if (company.ownerId !== expectedPlayerId) continue;
    for (const candidate of extractVerificationCandidates(company.name)) {
      const actual = Buffer.from(hashVerificationCode(attemptId, candidate), 'hex'); const expected = Buffer.from(expectedHash, 'hex');
      if (actual.length === expected.length && timingSafeEqual(actual, expected)) return { companyId: company.id, companyName: company.name };
    }
  }
  return undefined;
}
