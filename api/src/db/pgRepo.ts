import pg from 'pg';
import { RuleSetSchema, type RuleSet } from '../domain/rules.js';
import type { Account, Trade } from '../domain/types.js';
import type { NewAccount, Repo, TradeQuery } from './repo.js';

// Return numeric columns as JS numbers (values here fit comfortably in a double).
pg.types.setTypeParser(1700, (v) => (v === null ? null : Number(v)));

const ACCOUNT_COLS = `id, name, broker, login, platform, currency, starting_balance, server_utc_offset_minutes,
  profit_target, daily_loss_limit, max_loss_limit`;
const TRADE_COLS = `id, account_id, external_id, symbol, side, volume, open_time, close_time, open_price, close_price,
  commission, swap, profit, source, note`;

type Row = Record<string, any>;

const toAccount = (r: Row): Account => ({
  id: r.id,
  name: r.name,
  broker: r.broker,
  login: r.login,
  platform: r.platform,
  currency: r.currency,
  startingBalance: r.starting_balance,
  serverUtcOffsetMinutes: r.server_utc_offset_minutes,
  profitTarget: r.profit_target,
  dailyLossLimit: r.daily_loss_limit,
  maxLossLimit: r.max_loss_limit,
});

const toTrade = (r: Row): Trade => ({
  id: r.id,
  accountId: r.account_id,
  externalId: r.external_id,
  symbol: r.symbol,
  side: r.side,
  volume: r.volume,
  openTime: r.open_time,
  closeTime: r.close_time,
  openPrice: r.open_price,
  closePrice: r.close_price,
  commission: r.commission,
  swap: r.swap,
  profit: r.profit,
  source: r.source,
  note: r.note,
});

const ACCOUNT_FIELDS: Record<keyof NewAccount, string> = {
  name: 'name',
  broker: 'broker',
  login: 'login',
  platform: 'platform',
  currency: 'currency',
  startingBalance: 'starting_balance',
  serverUtcOffsetMinutes: 'server_utc_offset_minutes',
  profitTarget: 'profit_target',
  dailyLossLimit: 'daily_loss_limit',
  maxLossLimit: 'max_loss_limit',
};

const TRADE_FIELDS: Partial<Record<keyof Trade, string>> = {
  externalId: 'external_id',
  symbol: 'symbol',
  side: 'side',
  volume: 'volume',
  openTime: 'open_time',
  closeTime: 'close_time',
  openPrice: 'open_price',
  closePrice: 'close_price',
  commission: 'commission',
  swap: 'swap',
  profit: 'profit',
  note: 'note',
};

/** Builds "col = $n" pairs for a partial update, from a field map. */
function setClause(patch: Record<string, unknown>, fields: Record<string, string | undefined>, start: number) {
  const cols: string[] = [];
  const vals: unknown[] = [];
  for (const [k, v] of Object.entries(patch)) {
    const col = fields[k];
    if (!col || v === undefined) continue;
    vals.push(v);
    cols.push(`${col} = $${start + vals.length - 1}`);
  }
  return { sql: cols.join(', '), vals };
}

export class PgRepo implements Repo {
  constructor(private pool: pg.Pool) {}

  async listAccounts(userId: string) {
    const r = await this.pool.query(
      `select ${ACCOUNT_COLS} from accounts where user_id = $1 and not archived order by created_at`,
      [userId],
    );
    return r.rows.map(toAccount);
  }

  async getAccount(userId: string, id: string) {
    const r = await this.pool.query(`select ${ACCOUNT_COLS} from accounts where user_id = $1 and id = $2`, [userId, id]);
    return r.rows[0] ? toAccount(r.rows[0]) : null;
  }

  async createAccount(userId: string, a: NewAccount) {
    const r = await this.pool.query(
      `insert into accounts (user_id, name, broker, login, platform, currency, starting_balance,
         server_utc_offset_minutes, profit_target, daily_loss_limit, max_loss_limit)
       values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) returning ${ACCOUNT_COLS}`,
      [
        userId,
        a.name,
        a.broker,
        a.login ?? null,
        a.platform,
        a.currency,
        a.startingBalance,
        a.serverUtcOffsetMinutes,
        a.profitTarget ?? null,
        a.dailyLossLimit ?? null,
        a.maxLossLimit ?? null,
      ],
    );
    return toAccount(r.rows[0]);
  }

  async updateAccount(userId: string, id: string, patch: Partial<NewAccount>) {
    const { sql, vals } = setClause(patch, ACCOUNT_FIELDS, 3);
    if (!sql) return this.getAccount(userId, id);
    const r = await this.pool.query(
      `update accounts set ${sql} where user_id = $1 and id = $2 returning ${ACCOUNT_COLS}`,
      [userId, id, ...vals],
    );
    return r.rows[0] ? toAccount(r.rows[0]) : null;
  }

  async deleteAccount(userId: string, id: string) {
    const r = await this.pool.query(`delete from accounts where user_id = $1 and id = $2`, [userId, id]);
    return (r.rowCount ?? 0) > 0;
  }

  async setIngestKeyHash(userId: string, id: string, hash: string) {
    const r = await this.pool.query(`update accounts set ingest_key_hash = $3 where user_id = $1 and id = $2`, [
      userId,
      id,
      hash,
    ]);
    return (r.rowCount ?? 0) > 0;
  }

  async findAccountByIngestKeyHash(hash: string) {
    const r = await this.pool.query(
      `select user_id, ${ACCOUNT_COLS} from accounts where ingest_key_hash = $1 and not archived`,
      [hash],
    );
    return r.rows[0] ? { userId: r.rows[0].user_id as string, account: toAccount(r.rows[0]) } : null;
  }

  async listTrades(userId: string, accountId: string, q: TradeQuery = {}) {
    const r = await this.pool.query(
      `select ${TRADE_COLS} from trades
       where user_id = $1 and account_id = $2
         and ($3::timestamptz is null or open_time >= $3)
         and ($4::timestamptz is null or open_time < $4)
       order by open_time`,
      [userId, accountId, q.from ?? null, q.to ?? null],
    );
    return r.rows.map(toTrade);
  }

  async getTrade(userId: string, id: string) {
    const r = await this.pool.query(`select ${TRADE_COLS} from trades where user_id = $1 and id = $2`, [userId, id]);
    return r.rows[0] ? toTrade(r.rows[0]) : null;
  }

  async upsertTrades(userId: string, trades: Trade[]) {
    if (!trades.length) return { inserted: 0, updated: 0 };
    const client = await this.pool.connect();
    try {
      await client.query('begin');
      let inserted = 0;
      let updated = 0;
      for (const t of trades) {
        // (xmax = 0) is true for a freshly inserted row, false when the conflict branch updated it
        const r = await client.query(
          `insert into trades (account_id, user_id, external_id, symbol, side, volume, open_time, close_time,
             open_price, close_price, commission, swap, profit, source, note)
           values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15)
           on conflict (account_id, external_id) do update set
             symbol = excluded.symbol, side = excluded.side, volume = excluded.volume,
             open_time = excluded.open_time, close_time = excluded.close_time,
             open_price = excluded.open_price, close_price = excluded.close_price,
             commission = excluded.commission, swap = excluded.swap, profit = excluded.profit,
             note = coalesce(excluded.note, trades.note), updated_at = now()
           returning (xmax = 0) as inserted`,
          [
            t.accountId,
            userId,
            t.externalId ?? null,
            t.symbol,
            t.side,
            t.volume,
            t.openTime,
            t.closeTime,
            t.openPrice,
            t.closePrice,
            t.commission,
            t.swap,
            t.profit,
            t.source,
            t.note ?? null,
          ],
        );
        if (r.rows[0].inserted) inserted++;
        else updated++;
      }
      await client.query('commit');
      return { inserted, updated };
    } catch (e) {
      await client.query('rollback');
      throw e;
    } finally {
      client.release();
    }
  }

  async updateTrade(userId: string, id: string, patch: Partial<Trade>) {
    const { sql, vals } = setClause(patch, TRADE_FIELDS, 3);
    if (!sql) return this.getTrade(userId, id);
    const r = await this.pool.query(
      `update trades set ${sql}, updated_at = now() where user_id = $1 and id = $2 returning ${TRADE_COLS}`,
      [userId, id, ...vals],
    );
    return r.rows[0] ? toTrade(r.rows[0]) : null;
  }

  async deleteTrade(userId: string, id: string) {
    const r = await this.pool.query(`delete from trades where user_id = $1 and id = $2`, [userId, id]);
    return (r.rowCount ?? 0) > 0;
  }

  async getRules(userId: string) {
    const r = await this.pool.query(`select rules from rule_sets where user_id = $1`, [userId]);
    return r.rows[0] ? RuleSetSchema.parse(r.rows[0].rules) : null;
  }

  async saveRules(userId: string, rules: RuleSet) {
    await this.pool.query(
      `insert into rule_sets (user_id, rules) values ($1, $2)
       on conflict (user_id) do update set rules = excluded.rules, updated_at = now()`,
      [userId, JSON.stringify(rules)],
    );
  }
}
