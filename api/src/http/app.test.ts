import { readFileSync } from 'node:fs';
import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { MemoryRepo } from '../db/memoryRepo.js';
import { createApp } from './app.js';

// Test tokens: "user-<id>" signs in as that user.
const verify = async (token: string) => {
  if (!token.startsWith('user-')) throw new Error('bad token');
  return { userId: token.slice(5) };
};

let repo: MemoryRepo;
let app: ReturnType<typeof createApp>;
const as = (user: string) => ({ Authorization: `Bearer user-${user}` });

beforeEach(() => {
  repo = new MemoryRepo();
  app = createApp({ repo, verify, corsOrigins: ['http://localhost:3000'] });
});

async function makeAccount(user = 'alice') {
  const r = await request(app)
    .post('/accounts')
    .set(as(user))
    .send({
      name: 'Stellar Lite 5K P2',
      broker: 'FundedNext',
      login: '14444972',
      startingBalance: 5000,
      serverUtcOffsetMinutes: 120,
      profitTarget: 200,
      dailyLossLimit: 200,
      maxLossLimit: 400,
    });
  expect(r.status).toBe(201);
  return r.body.id as string;
}

describe('auth', () => {
  it('rejects requests without a token', async () => {
    expect((await request(app).get('/accounts')).status).toBe(401);
  });
  it('keeps users apart', async () => {
    const id = await makeAccount('alice');
    expect((await request(app).get(`/accounts/${id}`).set(as('bob'))).status).toBe(404);
    expect((await request(app).get('/accounts').set(as('bob'))).body).toEqual([]);
  });
});

describe('accounts and trades', () => {
  it('validates account input', async () => {
    const r = await request(app).post('/accounts').set(as('alice')).send({ name: '' });
    expect(r.status).toBe(400);
    expect(r.body.issues.length).toBeGreaterThan(0);
  });

  it('imports a CSV, de-duplicates on re-import, and analyses it', async () => {
    const id = await makeAccount();
    const file = readFileSync(new URL('../../test/fixtures/fundednext-14444972.csv', import.meta.url));
    const first = await request(app).post(`/accounts/${id}/import`).set(as('alice')).attach('file', file, 'trades.csv');
    expect(first.body).toMatchObject({ format: 'csv', inserted: 114, updated: 0, errors: [] });
    const again = await request(app).post(`/accounts/${id}/import`).set(as('alice')).attach('file', file, 'trades.csv');
    expect(again.body).toMatchObject({ inserted: 0, updated: 114 });

    const a = await request(app).get(`/accounts/${id}/analysis`).set(as('alice'));
    expect(a.status).toBe(200);
    expect(a.body.summary.net).toBe(-402.46);
    expect(a.body.rules.followed.trades + a.body.rules.broken.trades).toBe(114);

    const trades = await request(app).get(`/accounts/${id}/trades`).set(as('alice'));
    expect(trades.body).toHaveLength(114);
    expect(trades.body[0]).toHaveProperty('violations');
  });

  it('adds, edits and deletes a manual trade', async () => {
    const id = await makeAccount();
    const add = await request(app).post(`/accounts/${id}/trades`).set(as('alice')).send({
      symbol: 'xauusd',
      side: 'buy',
      volume: 0.03,
      openTime: '2026-12-18T16:00:00Z',
      closeTime: '2026-12-18T19:30:00Z',
      openPrice: 3680,
      closePrice: 3700,
      commission: -0.2,
      profit: 60,
    });
    expect(add.status).toBe(201);
    const [t] = (await request(app).get(`/accounts/${id}/trades`).set(as('alice'))).body;
    expect(t).toMatchObject({ symbol: 'XAUUSD', net: 59.8, holdMinutes: 210, session: 'ny', violations: [] });

    const edit = await request(app).patch(`/trades/${t.id}`).set(as('alice')).send({ note: 'Held to target' });
    expect(edit.body.note).toBe('Held to target');
    expect((await request(app).delete(`/trades/${t.id}`).set(as('alice'))).status).toBe(204);
  });

  it('rejects a close time before the open time', async () => {
    const id = await makeAccount();
    const r = await request(app).post(`/accounts/${id}/trades`).set(as('alice')).send({
      symbol: 'XAUUSD',
      side: 'sell',
      openTime: '2026-12-18T16:00:00Z',
      closeTime: '2026-12-18T15:00:00Z',
      profit: 1,
    });
    expect(r.status).toBe(400);
  });
});

describe('MT5 ingest', () => {
  it('accepts trades with a valid ingest key only', async () => {
    const id = await makeAccount();
    const { key } = (await request(app).post(`/accounts/${id}/ingest-key`).set(as('alice'))).body;
    expect(key).toMatch(/^edl_/);

    const payload = {
      serverUtcOffsetMinutes: 120,
      trades: [
        {
          ticket: 305037726,
          symbol: 'XAUUSD',
          side: 'buy',
          volume: 0.03,
          openTime: '2026.12.18 04:30:49',
          closeTime: '2026.12.18 06:01:26',
          openPrice: 3687.33,
          closePrice: 3674.05,
          commission: -0.2,
          swap: 0,
          profit: -39.84,
        },
      ],
    };
    expect((await request(app).post('/ingest/trades').set('Authorization', 'Bearer edl_wrong').send(payload)).status).toBe(
      401,
    );
    const ok = await request(app).post('/ingest/trades').set('Authorization', `Bearer ${key}`).send(payload);
    expect(ok.body).toEqual({ inserted: 1, updated: 0 });
    // The add-on re-sends on its catch-up sync: no duplicate
    const again = await request(app).post('/ingest/trades').set('Authorization', `Bearer ${key}`).send(payload);
    expect(again.body).toEqual({ inserted: 0, updated: 1 });

    const [t] = (await request(app).get(`/accounts/${id}/trades`).set(as('alice'))).body;
    expect(t.openTime).toBe('2026-12-18T02:30:49.000Z');
    expect(t.source).toBe('live');
  });
});

describe('rules and today', () => {
  it('saves rules and reports today status', async () => {
    const id = await makeAccount();
    const put = await request(app)
      .put('/rules')
      .set(as('alice'))
      .send({ timeZone: 'Africa/Kampala', maxTradesPerDay: 3, blockedSessions: ['london'], blockedHours: [4] });
    expect(put.status).toBe(200);
    expect((await request(app).put('/rules').set(as('alice')).send({ timeZone: 'Mars/Base' })).status).toBe(400);

    const today = await request(app).get(`/accounts/${id}/today`).set(as('alice'));
    expect(today.body).toMatchObject({ tradesToday: 0, maxTradesPerDay: 3, balance: 5000, toTarget: 200, maxLossRoom: 400 });
  });
});
