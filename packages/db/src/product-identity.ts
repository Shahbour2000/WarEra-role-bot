import type { Db } from './db.js';

export type ProductId = 'aon' | 'warera';

/** Tables the guard itself (and the migration runner) own; they do not make a database "populated by another installation". */
const OWN_TABLES = ['product_identity', 'schema_migrations'];

/**
 * Database product identity (AoN and WarEra are independent products with independent databases).
 *
 * Runs BEFORE any migration. A database carries exactly one product marker; a bot of another product refuses to start on it,
 * so the WarEra bot can never migrate, read or write an AoN database (and vice versa).
 *
 *  1. Read-only probe (no schema change at all): marker present and equal -> 'confirmed'; marker of another product -> throws.
 *  2. Otherwise the marker is claimed inside ONE transaction guarded by a transaction-level advisory lock, so two processes starting at the
 *     same time on a fresh database are serialized: the first claims it, the second then sees the marker and either confirms or refuses.
 *     Everything in that transaction (including CREATE TABLE) is rolled back when the claim is refused: a refused start changes nothing.
 *       - no marker, EMPTY database (no tables in `public`)            -> marker written, 'created'
 *       - no marker, database already holding tables / migrations      -> `adoptExisting` ? marker written, 'adopted' : throws.
 *         Only the original AoN product adopts (its existing databases predate the marker). WarEra never adopts.
 *
 * Error messages never contain connection strings or other secrets.
 */
export async function ensureProductIdentity(db: Db, product: ProductId, opts: { adoptExisting: boolean }): Promise<'created' | 'confirmed' | 'adopted'> {
  const probe = await readMarker(db);
  if (probe !== undefined) return judge(probe, product);

  return db.tx(async (t) => {
    await t.query('SELECT pg_advisory_xact_lock(hashtext($1))', ['product_identity']);
    const again = await readMarker(t);                      // another process may have claimed it while we waited for the lock
    if (again !== undefined) return judge(again, product);
    const populated = await isPopulated(t);
    if (populated && !opts.adoptExisting) {
      throw new Error(`Refusing to start: this database already holds tables from another installation and carries no "${product}" product marker. The ${product} bot only starts on an empty database it created itself.`);
    }
    await t.query(`CREATE TABLE IF NOT EXISTS product_identity (
      id smallint PRIMARY KEY CHECK (id = 1), product text NOT NULL, created_at timestamptz NOT NULL DEFAULT now())`);
    // `RETURNING` tells us whether THIS process wrote the row: only then is it a creation. A conflict means another process claimed it first:
    // the stored product decides (same product -> 'confirmed', other product -> refused). Correct whatever the interleaving.
    const inserted = (await t.query<{ product: string }>('INSERT INTO product_identity (id, product) VALUES (1, $1) ON CONFLICT (id) DO NOTHING RETURNING product', [product])).rows;
    if (inserted.length === 1) return populated ? 'adopted' : 'created';
    const stored = (await t.query<{ product: string }>('SELECT product FROM product_identity WHERE id = 1')).rows[0]?.product;
    if (stored === undefined) throw new Error('Refusing to start: the product marker could not be read back.');
    return judge(stored, product);
  });
}

function judge(existing: string, product: ProductId): 'confirmed' {
  if (existing === product) return 'confirmed';
  throw new Error(`Refusing to start: this database belongs to the "${existing}" product, but this process is the "${product}" bot. Use a separate database for each product.`);
}

/** The stored product, or undefined when the table or the row does not exist. Never creates anything. */
async function readMarker(db: Db): Promise<string | undefined> {
  const reg = (await db.query<{ ok: boolean }>(`SELECT to_regclass('public.product_identity') IS NOT NULL AS ok`)).rows[0]?.ok;
  if (reg !== true) return undefined;
  return (await db.query<{ product: string }>('SELECT product FROM product_identity WHERE id = 1')).rows[0]?.product;
}

/** True when the `public` schema holds any table other than the guard's / migration runner's own (a database that is not brand new). */
async function isPopulated(db: Db): Promise<boolean> {
  const others = (await db.query<{ n: number }>(
    `SELECT count(*)::int AS n FROM pg_tables WHERE schemaname = 'public' AND NOT (tablename = ANY($1::text[]))`, [OWN_TABLES])).rows[0]?.n ?? 0;
  if (others > 0) return true;
  const hasMig = (await db.query<{ ok: boolean }>(`SELECT to_regclass('public.schema_migrations') IS NOT NULL AS ok`)).rows[0]?.ok === true;
  if (!hasMig) return false;
  return ((await db.query<{ n: number }>('SELECT count(*)::int AS n FROM schema_migrations')).rows[0]?.n ?? 0) > 0;
}
