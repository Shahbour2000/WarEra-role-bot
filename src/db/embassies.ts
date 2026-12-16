import { TransactionDatabase, inTransaction } from './transactions.js';
export interface EmbassyMapping { guildId:string;countryId:string;ambassadorRoleId:string|null;channelId:string|null;updatedAt:Date }
interface Row {guild_id:string;country_id:string;ambassador_role_id:string|null;channel_id:string|null;updated_at:Date}
const map=(r:Row):EmbassyMapping=>({guildId:r.guild_id,countryId:r.country_id,ambassadorRoleId:r.ambassador_role_id,channelId:r.channel_id,updatedAt:r.updated_at});
export async function setEmbassyMapping(db:TransactionDatabase,input:{guildId:string;countryId:string;ambassadorRoleId:string|null;channelId:string|null;actorId:string}):Promise<EmbassyMapping>{
 if(!input.ambassadorRoleId&&!input.channelId)throw new Error('embassy_mapping_empty');
 return inTransaction(db,async tx=>{
  const row=(await tx.query<Row>(`INSERT INTO warera_embassy_mappings(guild_id,country_id,ambassador_role_id,channel_id,updated_by_discord_id,updated_at) VALUES($1,$2,$3,$4,$5,now()) ON CONFLICT(guild_id,country_id) DO UPDATE SET ambassador_role_id=EXCLUDED.ambassador_role_id,channel_id=EXCLUDED.channel_id,updated_by_discord_id=EXCLUDED.updated_by_discord_id,updated_at=now() RETURNING *`,[input.guildId,input.countryId,input.ambassadorRoleId,input.channelId,input.actorId])).rows[0]!;
  await tx.query(`INSERT INTO warera_audit_events(guild_id,actor_discord_id,event_type,details) VALUES($1,$2,'embassy_mapping_updated',$3)`,[input.guildId,input.actorId,{countryId:input.countryId,roleConfigured:!!input.ambassadorRoleId,channelConfigured:!!input.channelId}]);return map(row);
 });
}
export async function listEmbassyMappings(db:TransactionDatabase,guildId:string):Promise<EmbassyMapping[]>{
 return (await db.query<Row>('SELECT * FROM warera_embassy_mappings WHERE guild_id=$1 ORDER BY country_id',[guildId])).rows.map(map);
}
export async function listUnconfiguredEmbassyCountries(db:TransactionDatabase,guildId:string,countries:readonly {id:string;name:string}[]):Promise<Array<{id:string;name:string;missing:('ambassador_role'|'channel')[]}>>{
 const rows=await listEmbassyMappings(db,guildId);const byId=new Map(rows.map(row=>[row.countryId,row]));
 return countries.flatMap(country=>{const mapping=byId.get(country.id);const missing:('ambassador_role'|'channel')[]=[];if(!mapping?.ambassadorRoleId)missing.push('ambassador_role');if(!mapping?.channelId)missing.push('channel');return missing.length?[{...country,missing}]:[];});
}
