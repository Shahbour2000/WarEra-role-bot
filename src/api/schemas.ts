import { z } from 'zod';

const id = z.string().min(1);
const idArray = z.array(id);
const number = z.number().finite();

export const userLiteSchema = z.object({ _id: id, username: z.string(), country: id.nullable().optional(), militaryRank: number.optional() }).passthrough();
export const countrySchema = z.object({ _id: id, name: z.string(), code: z.string() }).passthrough();
export const partySchema = z.object({
  _id: id, country: id, name: z.string(), members: idArray.optional(), councilMembers: idArray.optional(),
  leader: id.nullable().optional(), treasurer: id.nullable().optional(),
}).passthrough();
export const muSchema = z.object({
  _id: id, country: id.optional(), user: id.optional(), members: idArray.optional(),
  roles: z.object({ commanders: idArray.optional(), managers: idArray.optional() }).passthrough().optional(),
  takeover: z.object({ formerOwner: id.optional(), takenOverBy: id.optional(), takenOverAt: z.string().optional(), reclaimUntil: z.string().optional() }).passthrough().nullable().optional(),
}).passthrough();
export const muMemberSchema = z.object({ _id: id, mu: id, user: id }).passthrough();
export const companySchema = z.object({ _id: id, user: id, name: z.string() }).passthrough();
export const cursorPageSchema = z.object({ items: z.array(z.unknown()), nextCursor: z.string().nullable().optional() }).passthrough();
export const trpcEnvelopeSchema = z.object({ result: z.object({ data: z.unknown() }) }).passthrough();

export type WarEraUserLite = z.infer<typeof userLiteSchema>;
export type WarEraCountry = z.infer<typeof countrySchema>;
export type WarEraParty = z.infer<typeof partySchema>;
export type WarEraMu = z.infer<typeof muSchema>;
export type WarEraMuMember = z.infer<typeof muMemberSchema>;
export type WarEraCompany = z.infer<typeof companySchema>;

/** Read-only procedures with evidence-backed inputs. Unknown Explorer-only inputs are not callable here. */
export const procedureInputSchemas = {
  'user.getUserById': z.object({ userId: id }).strict(),
  'user.getUserLite': z.object({ userId: z.string().regex(/^[a-f\d]{24}$/i) }).strict(),
  'user.getUserSkills': z.object({ userId: id }).strict(),
  'user.getUsersByCountry': z.object({ countryId: id, limit: z.number().int().min(1).max(100).optional(), cursor: z.string().optional() }).strict(),
  'country.getAllCountries': z.object({}).strict(),
  'country.getCountryById': z.object({ countryId: id }).strict(),
  'government.getByCountryId': z.object({ countryId: id }).strict(),
  'party.getById': z.object({ partyId: id }).strict(),
  'party.getManyPaginated': z.object({ cursor: z.string().optional() }).strict(),
  'party.getInactiveMemberIds': z.object({ partyId: id }).strict(),
  'mu.getById': z.object({ muId: id }).strict(),
  'mu.getManyPaginated': z.object({ limit: z.number().int().min(1).max(100).optional(), cursor: z.string().optional(), memberId: id.optional(), userId: id.optional(), search: z.string().optional() }).strict(),
  'muMember.getByMu': z.object({ muId: id }).strict(),
  'company.getById': z.object({ companyId: id }).strict(),
  'company.getCompanies': z.object({ userId: id.optional(), perPage: z.number().min(1).max(100).optional(), cursor: z.string().optional() }).strict(),
  'search.searchAnything': z.object({ searchText: z.string().min(1) }).strict(),
} as const;
export const readOnlyProcedures = Object.keys(procedureInputSchemas) as Array<keyof typeof procedureInputSchemas>;
export type ReadOnlyProcedure = keyof typeof procedureInputSchemas;

export function unwrapData(value: unknown): unknown { return trpcEnvelopeSchema.parse(value).result.data; }
