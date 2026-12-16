import { runBot } from '@aon/bot';
import { WARERA_OFFICE_CODES, WARERA_VERIFICATION, setOfficeCodes, setVerificationProfile } from '@aon/core';
import { WareraGame } from '@warera/client';
import { loadWareraConfig } from './config.js';

// WarEra product entry point: WarEra game client, WarEra config, WarEra database (the product marker refuses any other database).
(async () => {
  const cfg = loadWareraConfig(process.env);
  setVerificationProfile(WARERA_VERIFICATION);                 // WAR- codes valid for 10 minutes (the shared engine defaults to Age of Nations')
  setOfficeCodes(WARERA_OFFICE_CODES);                         // WarEra's government office codes (the shared engine defaults to Age of Nations')
  const game = WareraGame.create({ baseUrl: cfg.apiBaseUrl, budgetPerMinute: cfg.budgetPerMinute });
  await runBot({ product: 'warera', adoptExistingDb: false, label: 'WarEra', brand: { game: 'WarEra', bot: 'WarEra Role Bot', playerUrl: null }, cfg, game });
})().catch((e) => { console.error(e instanceof Error ? e.message : e); process.exit(1); });
