/** WarEra ids are 24-char lowercase hex ObjectIds (verified: malformed ids give HTTP 400/500 from the API). */
export const OBJECT_ID_RE = /^[0-9a-f]{24}$/;
export function isObjectId(v: unknown): v is string {
  return typeof v === 'string' && OBJECT_ID_RE.test(v);
}
