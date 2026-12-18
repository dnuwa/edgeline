/**
 * Runs the real SQL (migration + PgRepo) against an in-process Postgres (PGlite),
 * with a stand-in for Supabase's auth schema.
 */
import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { PGLiteSocketServer } from '@electric-sql/pglite-socket';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { DEFAULT_RULES } from '../domain/rules.js';
import { parseTradesCsv } from '../import/csv.js';
import { PgRepo } from './pgRepo.js';

const ALICE = '00000000-0000-0000-0000-00000000000a';
const BOB = '00000000-0000-0000-0000-00000000000b';
const PORT = 54329;

let db: PGlite;
let server: PGLiteSocketServer;
let pool: pg.Pool;
let repo: PgRepo;

beforeAll(async () => {
  db = await PGlite.create();
  await db.exec(`
    create schema auth;
    create table auth.users (id uuid primary key);
    create function auth.uid() returns uuid language sql as 'select null::uuid';
    insert into auth.users values ('${ALICE}'), ('${BOB}');
  `);
  await db.exec(readFileSync(new URL('../../db/migrations/001_init.sql', import.meta.url), 'utf8'));
  server = new PGLiteSocketServer({ db, port: PORT, host: '127.0.0.1' });
  await server.start();
  pool = new pg.Pool({ host: '127.0.0.1', port: PORT, user: 'postgres', database: 'postgres', max: 1 });
  repo = new PgRepo(pool);
});

afterAll(async () => {
  await pool?.end();
  await server?.stop();
  await db?.close();
});

describe('PgRepo on Postgres', () => {
  let accountId: string;

  it('creates and updates accounts', async () => {
    const a = await repo.createAccount(ALICE, {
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
    accountId = a.id;
    expect(a.startingBalance).toBe(5000);
    expect((await repo.updateAccount(ALICE, a.id, { name: 'P2' }))?.name).toBe('P2');
    expect(await repo.getAccount(BOB, a.id)).toBeNull();
  });

  it('upserts trades by external id', async () => {
    const csv = readFileSync(new URL('../../test/fixtures/fundednext-14444972.csv', import.meta.url), 'utf8');
    const { trades } = parseTradesCsv(csv, { accountId, serverUtcOffsetMinutes: 120 });
    expect(await repo.upsertTrades(ALICE, trades)).toEqual({ inserted: 114, updated: 0 });
    expect(await repo.upsertTrades(ALICE, trades.slice(0, 5))).toEqual({ inserted: 0, updated: 5 });

    const list = await repo.listTrades(ALICE, accountId);
    expect(list).toHaveLength(114);
    expect(list.reduce((s, t) => s + t.profit, 0)).toBeCloseTo(-402.46, 2);
    expect(list[0].openTime).toBeInstanceOf(Date);
    expect(await repo.listTrades(BOB, accountId)).toEqual([]);

    const ranged = await repo.listTrades(ALICE, accountId, {
      from: new Date('2026-12-17T00:00:00Z'),
      to: new Date('2026-12-18T00:00:00Z'),
    });
    expect(ranged.length).toBeGreaterThan(0);
    expect(ranged.length).toBeLessThan(114);
  });

  it('edits and deletes a trade', async () => {
    const [t] = await repo.listTrades(ALICE, accountId);
    expect((await repo.updateTrade(ALICE, t.id!, { note: 'scratch' }))?.note).toBe('scratch');
    expect(await repo.updateTrade(BOB, t.id!, { note: 'x' })).toBeNull();
    expect(await repo.deleteTrade(ALICE, t.id!)).toBe(true);
    expect(await repo.getTrade(ALICE, t.id!)).toBeNull();
  });

  it('finds an account by ingest key hash', async () => {
    await repo.setIngestKeyHash(ALICE, accountId, 'abc123');
    expect((await repo.findAccountByIngestKeyHash('abc123'))?.userId).toBe(ALICE);
    expect(await repo.findAccountByIngestKeyHash('nope')).toBeNull();
  });

  it('saves rules', async () => {
    expect(await repo.getRules(ALICE)).toBeNull();
    await repo.saveRules(ALICE, { ...DEFAULT_RULES, maxTradesPerDay: 3 });
    expect((await repo.getRules(ALICE))?.maxTradesPerDay).toBe(3);
  });

  it('cascades account deletion to trades', async () => {
    expect(await repo.deleteAccount(ALICE, accountId)).toBe(true);
    expect(await repo.listTrades(ALICE, accountId)).toEqual([]);
  });
});
