import { AonClient } from '@aon/client';
import { loadConfig } from './config.js';
import { runBot } from './run.js';

// Age of Nations product entry point (behaviour unchanged: AoN game client, AoN config, AoN database).
(async () => {
  const cfg = loadConfig(process.env);
  await runBot({ product: 'aon', adoptExistingDb: true, label: 'AoN', cfg, game: new AonClient({ baseUrl: cfg.apiBaseUrl }) });
})().catch((e) => { console.error(e instanceof Error ? e.message : e); process.exit(1); });
