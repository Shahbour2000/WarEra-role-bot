import { OrganizationSnapshot } from '../domain/organizations.js';

export interface OrganizationQueryable { query<T = Record<string, unknown>>(sql: string, values?: unknown[]): Promise<{ rows: T[] }> }
export interface OrganizationConnection extends OrganizationQueryable { release?(): void }
export interface OrganizationPool extends OrganizationQueryable { connect?(): Promise<OrganizationConnection> }

/** Immutable observations: a partial/latest response never destroys the last complete organization record. */
export class OrganizationRepository {
  constructor(private readonly db: OrganizationPool) {}

  async save(snapshot: OrganizationSnapshot): Promise<number> {
    return (await this.saveMany([snapshot]))[0]!;
  }

  async saveCompleteCollection(collection: { status: 'complete'; items: readonly OrganizationSnapshot[] } | { status: 'incomplete' }): Promise<number[] | undefined> {
    if (collection.status !== 'complete') return undefined;
    return this.saveMany(collection.items);
  }

  /** Batch persistence is atomic; callers must pass only a fully traversed collection. */
  async saveMany(snapshots: readonly OrganizationSnapshot[]): Promise<number[]> {
    if (snapshots.length === 0) return [];
    const client = this.db.connect ? await this.db.connect() : this.db;
    await client.query('BEGIN');
    const ids: number[] = [];
    try {
      for (const snapshot of snapshots) {
        const { raw, people, ...normalized } = snapshot;
        const inserted = await client.query<{ snapshot_id: string | number }>(
          `INSERT INTO warera_organization_snapshots (kind, organization_id, source_complete, normalized_data, raw_data, fetched_at)
           VALUES ($1, $2, $3, $4::jsonb, $5::jsonb, $6::timestamptz) RETURNING snapshot_id`,
          [snapshot.kind, snapshot.id, snapshot.sourceComplete, JSON.stringify(normalized), JSON.stringify(raw), snapshot.fetchedAt],
        );
        const snapshotId = Number(inserted.rows[0]?.snapshot_id);
        if (!Number.isSafeInteger(snapshotId)) throw new Error('Organization snapshot insert returned no ID');
        ids.push(snapshotId);
        for (const fact of people) {
          await client.query(
            `INSERT INTO warera_organization_people (snapshot_id, kind, organization_id, player_id, source_procedure, source_path, attributes)
             VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb)`,
            [snapshotId, snapshot.kind, snapshot.id, fact.playerId, fact.sourceProcedure, fact.path, JSON.stringify(fact.attributes ?? {})],
          );
        }
      }
      await client.query('COMMIT');
      return ids;
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      if (client !== this.db && 'release' in client) client.release?.();
    }
  }

  async latest(kind: OrganizationSnapshot['kind'], organizationId: string): Promise<OrganizationSnapshot | undefined> {
    const result = await this.db.query<{ snapshot_id: number; normalized_data: Omit<OrganizationSnapshot, 'raw' | 'people'>; raw_data: Record<string, unknown> }>(
      `SELECT snapshot_id, normalized_data, raw_data FROM warera_organization_snapshots
       WHERE kind=$1 AND organization_id=$2 ORDER BY fetched_at DESC, snapshot_id DESC LIMIT 1`, [kind, organizationId],
    );
    const row = result.rows[0];
    if (!row) return undefined;
    const people = await this.db.query<{ player_id: string; source_procedure: OrganizationSnapshot['identitySource']['procedure']; source_path: string; attributes: Record<string, unknown> }>(
      'SELECT player_id, source_procedure, source_path, attributes FROM warera_organization_people WHERE snapshot_id=$1 ORDER BY source_path, player_id', [row.snapshot_id],
    );
    return { ...row.normalized_data, raw: row.raw_data, people: people.rows.map(fact => ({ playerId: fact.player_id, sourceProcedure: fact.source_procedure, path: fact.source_path, attributes: fact.attributes })) } as OrganizationSnapshot;
  }

  async people(snapshotId: number): Promise<Array<{ playerId: string; sourceProcedure: string; sourcePath: string; profile?: unknown }>> {
    const result = await this.db.query<{ player_id: string; source_procedure: string; source_path: string; normalized_profile: unknown | null }>(
      `SELECT p.player_id, p.source_procedure, p.source_path, profile.normalized_profile
       FROM warera_organization_people p
       LEFT JOIN warera_player_profiles profile ON profile.player_id=p.player_id
       WHERE p.snapshot_id=$1 ORDER BY p.source_path, p.player_id`, [snapshotId],
    );
    return result.rows.map(row => ({ playerId: row.player_id, sourceProcedure: row.source_procedure, sourcePath: row.source_path, ...(row.normalized_profile === null ? {} : { profile: row.normalized_profile }) }));
  }
}
