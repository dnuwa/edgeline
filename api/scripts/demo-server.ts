/**
 * Local demo API with in-memory data and no real sign-in, for previewing the web app.
 * Any bearer token "demo" is accepted. Never deploy this.
 *   npx tsx scripts/demo-server.ts
 */
import { readFileSync } from 'node:fs';
import { MemoryRepo } from '../src/db/memoryRepo.js';
import { createApp } from '../src/http/app.js';
import { parseTradesCsv } from '../src/import/csv.js';

const USER = 'demo-user';
const repo = new MemoryRepo();
const acc = await repo.createAccount(USER, {
  name: 'Stellar Lite 5K P2',
  broker: 'FundedNext',
  login: '14444972',
  platform: 'mt5',
  currency: 'USD',
  startingBalance: 5000,
  serverUtcOffsetMinutes: 120,
  profitTarget: 200,
  dailyLossLimit: 200,
  maxLossLimit: 400,
});
const csv = readFileSync(new URL('../test/fixtures/fundednext-14444972.csv', import.meta.url), 'utf8');
await repo.upsertTrades(USER, parseTradesCsv(csv, { accountId: acc.id, serverUtcOffsetMinutes: 120 }).trades);

const app = createApp({
  repo,
  verify: async (t) => {
    if (t !== 'demo') throw new Error('bad token');
    return { userId: USER };
  },
  corsOrigins: ['http://localhost:3000'],
});
app.listen(4000, () => console.log('demo API on :4000'));
