export interface TransactionClient { query<T = Record<string, unknown>>(sql: string, values?: unknown[]): Promise<{ rows: T[] }>; release?(): void }
export interface TransactionDatabase extends TransactionClient { connect?(): Promise<TransactionClient> }
export async function inTransaction<T>(db: TransactionDatabase, work: (client: TransactionClient) => Promise<T>): Promise<T> {
  const client = db.connect ? await db.connect() : db;
  await client.query('BEGIN');
  try { const result = await work(client); await client.query('COMMIT'); return result; }
  catch (error) { await client.query('ROLLBACK'); throw error; }
  finally { if (client !== db) client.release?.(); }
}
