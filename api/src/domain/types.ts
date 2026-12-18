export type Side = 'buy' | 'sell';

export type TradeSource = 'live' | 'upload' | 'manual';

/** A closed trade. All times are UTC. Money is in the account currency. */
export interface Trade {
  id?: string;
  accountId: string;
  /** Broker's position/ticket id. Used to avoid importing the same trade twice. */
  externalId?: string | null;
  symbol: string;
  side: Side;
  volume: number;
  openTime: Date;
  closeTime: Date;
  openPrice: number;
  closePrice: number;
  commission: number;
  swap: number;
  /** Gross profit before commission and swap. */
  profit: number;
  source: TradeSource;
  note?: string | null;
}

export const netPnl = (t: Pick<Trade, 'profit' | 'commission' | 'swap'>) =>
  t.profit + t.commission + t.swap;

export const holdMinutes = (t: Pick<Trade, 'openTime' | 'closeTime'>) =>
  (t.closeTime.getTime() - t.openTime.getTime()) / 60000;

export interface Account {
  id: string;
  name: string;
  broker: string;
  login?: string | null;
  platform: 'mt4' | 'mt5' | 'other';
  startingBalance: number;
  currency: string;
  /** Offset of the broker's server clock from UTC, in minutes (e.g. 120 for UTC+2). Used when importing files. */
  serverUtcOffsetMinutes: number;
  profitTarget?: number | null;
  dailyLossLimit?: number | null;
  maxLossLimit?: number | null;
}
