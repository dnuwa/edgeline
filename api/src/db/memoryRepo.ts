import { randomUUID } from 'node:crypto';
import type { RuleSet } from '../domain/rules.js';
import type { Account, Trade } from '../domain/types.js';
import type { NewAccount, Repo, TradeQuery } from './repo.js';

/** In-memory Repo for tests and local demos without a database. */
export class MemoryRepo implements Repo {
  accounts = new Map<string, Account & { userId: string; ingestKeyHash?: string }>();
  trades = new Map<string, Trade & { userId: string }>();
  rules = new Map<string, RuleSet>();

  async listAccounts(userId: string) {
    return [...this.accounts.values()].filter((a) => a.userId === userId).map(strip);
  }
  async getAccount(userId: string, id: string) {
    const a = this.accounts.get(id);
    return a && a.userId === userId ? strip(a) : null;
  }
  async createAccount(userId: string, a: NewAccount) {
    const acc = { ...a, id: randomUUID(), userId };
    this.accounts.set(acc.id, acc);
    return strip(acc);
  }
  async updateAccount(userId: string, id: string, patch: Partial<NewAccount>) {
    const a = this.accounts.get(id);
    if (!a || a.userId !== userId) return null;
    Object.assign(a, patch);
    return strip(a);
  }
  async deleteAccount(userId: string, id: string) {
    const a = this.accounts.get(id);
    if (!a || a.userId !== userId) return false;
    this.accounts.delete(id);
    for (const [tid, t] of this.trades) if (t.accountId === id) this.trades.delete(tid);
    return true;
  }
  async setIngestKeyHash(userId: string, id: string, hash: string) {
    const a = this.accounts.get(id);
    if (!a || a.userId !== userId) return false;
    a.ingestKeyHash = hash;
    return true;
  }
  async findAccountByIngestKeyHash(hash: string) {
    const a = [...this.accounts.values()].find((x) => x.ingestKeyHash === hash);
    return a ? { userId: a.userId, account: strip(a) } : null;
  }

  async listTrades(userId: string, accountId: string, q: TradeQuery = {}) {
    return [...this.trades.values()]
      .filter(
        (t) =>
          t.userId === userId &&
          t.accountId === accountId &&
          (!q.from || t.openTime >= q.from) &&
          (!q.to || t.openTime < q.to),
      )
      .sort((a, b) => a.openTime.getTime() - b.openTime.getTime())
      .map(({ userId: _u, ...t }) => t);
  }
  async getTrade(userId: string, id: string) {
    const t = this.trades.get(id);
    if (!t || t.userId !== userId) return null;
    const { userId: _u, ...rest } = t;
    return rest;
  }
  async upsertTrades(userId: string, trades: Trade[]) {
    let inserted = 0;
    let updated = 0;
    for (const t of trades) {
      const existing = t.externalId
        ? [...this.trades.values()].find((x) => x.accountId === t.accountId && x.externalId === t.externalId)
        : undefined;
      if (existing) {
        Object.assign(existing, { ...t, id: existing.id, note: t.note ?? existing.note });
        updated++;
      } else {
        const id = randomUUID();
        this.trades.set(id, { ...t, id, userId });
        inserted++;
      }
    }
    return { inserted, updated };
  }
  async updateTrade(userId: string, id: string, patch: Partial<Trade>) {
    const t = this.trades.get(id);
    if (!t || t.userId !== userId) return null;
    Object.assign(t, patch, { id, accountId: t.accountId });
    return this.getTrade(userId, id);
  }
  async deleteTrade(userId: string, id: string) {
    const t = this.trades.get(id);
    if (!t || t.userId !== userId) return false;
    return this.trades.delete(id);
  }

  async getRules(userId: string) {
    return this.rules.get(userId) ?? null;
  }
  async saveRules(userId: string, rules: RuleSet) {
    this.rules.set(userId, rules);
  }
}

function strip<T extends { userId?: string; ingestKeyHash?: string }>(a: T) {
  const { userId: _u, ingestKeyHash: _k, ...rest } = a;
  return rest as unknown as Account;
}
