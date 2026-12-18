import { z } from 'zod';

const money = z.number().finite();

export const AccountInput = z.object({
  name: z.string().trim().min(1).max(100),
  broker: z.string().trim().min(1).max(100),
  login: z.string().trim().max(50).nullish(),
  platform: z.enum(['mt4', 'mt5', 'other']).default('mt5'),
  currency: z.string().trim().length(3).toUpperCase().default('USD'),
  startingBalance: money.positive(),
  serverUtcOffsetMinutes: z.number().int().min(-720).max(840).default(120),
  profitTarget: money.positive().nullish(),
  dailyLossLimit: money.positive().nullish(),
  maxLossLimit: money.positive().nullish(),
});

const dateish = z.coerce.date().refine((d) => !Number.isNaN(d.getTime()), 'Invalid date');

export const TradeInput = z
  .object({
    externalId: z.string().trim().max(64).nullish(),
    symbol: z.string().trim().min(1).max(30).toUpperCase(),
    side: z.enum(['buy', 'sell']),
    volume: z.number().nonnegative().default(0),
    openTime: dateish,
    closeTime: dateish,
    openPrice: z.number().nonnegative().default(0),
    closePrice: z.number().nonnegative().default(0),
    commission: money.default(0),
    swap: money.default(0),
    profit: money,
    note: z.string().max(2000).nullish(),
  })
  .refine((t) => t.closeTime >= t.openTime, { message: 'Close time must be after open time', path: ['closeTime'] });

export const TradePatch = z.object({
  symbol: z.string().trim().min(1).max(30).toUpperCase().optional(),
  side: z.enum(['buy', 'sell']).optional(),
  volume: z.number().nonnegative().optional(),
  openTime: dateish.optional(),
  closeTime: dateish.optional(),
  openPrice: z.number().nonnegative().optional(),
  closePrice: z.number().nonnegative().optional(),
  commission: money.optional(),
  swap: money.optional(),
  profit: money.optional(),
  note: z.string().max(2000).nullable().optional(),
});

/** What the MT5 add-on sends. Times are broker server time unless they carry an offset. */
export const IngestInput = z.object({
  /** Server clock offset from UTC as the add-on measured it (TimeTradeServer() - TimeGMT()). */
  serverUtcOffsetMinutes: z.number().int().min(-720).max(840).optional(),
  trades: z
    .array(
      z.object({
        ticket: z.union([z.string(), z.number()]).transform(String),
        symbol: z.string().min(1).max(30),
        side: z.enum(['buy', 'sell']),
        volume: z.number().nonnegative(),
        openTime: z.string(),
        closeTime: z.string(),
        openPrice: z.number(),
        closePrice: z.number(),
        commission: z.number().default(0),
        swap: z.number().default(0),
        profit: z.number(),
      }),
    )
    .max(1000),
});

export const RangeQuery = z.object({
  from: dateish.optional(),
  to: dateish.optional(),
});
