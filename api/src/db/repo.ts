import type { RuleSet } from '../domain/rules.js';
import type { Account, Trade } from '../domain/types.js';

export type NewAccount = Omit<Account, 'id'>;

export interface TradeQuery {
  from?: Date;
  to?: Date;
}

/** Everything the API needs from storage. Postgres in production, in-memory in tests. */
export interface Repo {
  listAccounts(userId: string): Promise<Account[]>;
  getAccount(userId: string, id: string): Promise<Account | null>;
  createAccount(userId: string, a: NewAccount): Promise<Account>;
  updateAccount(userId: string, id: string, a: Partial<NewAccount>): Promise<Account | null>;
  deleteAccount(userId: string, id: string): Promise<boolean>;
  setIngestKeyHash(userId: string, id: string, hash: string): Promise<boolean>;
  findAccountByIngestKeyHash(hash: string): Promise<{ userId: string; account: Account } | null>;

  listTrades(userId: string, accountId: string, q?: TradeQuery): Promise<Trade[]>;
  getTrade(userId: string, id: string): Promise<Trade | null>;
  /** Inserts trades; a trade whose (account, externalId) already exists is updated instead. */
  upsertTrades(userId: string, trades: Trade[]): Promise<{ inserted: number; updated: number }>;
  updateTrade(userId: string, id: string, t: Partial<Trade>): Promise<Trade | null>;
  deleteTrade(userId: string, id: string): Promise<boolean>;

  getRules(userId: string): Promise<RuleSet | null>;
  saveRules(userId: string, rules: RuleSet): Promise<void>;
}
