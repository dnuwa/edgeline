import { createHash, randomBytes } from 'node:crypto';
import cors from 'cors';
import express, { type NextFunction, type Request, type Response } from 'express';
import helmet from 'helmet';
import multer from 'multer';
import { ZodError } from 'zod';
import type { Repo } from '../db/repo.js';
import { analyze } from '../domain/analysis.js';
import { DEFAULT_RULES, RuleSetSchema, checkRules } from '../domain/rules.js';
import { sessionOf } from '../domain/sessions.js';
import { todayStatus } from '../domain/today.js';
import { holdMinutes, netPnl, type Trade } from '../domain/types.js';
import { parseTradesCsv } from '../import/csv.js';
import { decodeUpload, looksLikeMt5Report, parseMt5Report, parseMt5Rows } from '../import/mt5Report.js';
import { isZip, readXlsxRows } from '../import/xlsx.js';
import { parseBrokerTime } from '../import/time.js';
import { requireUser, type AuthedRequest, type TokenVerifier } from './auth.js';
import { AccountInput, IngestInput, RangeQuery, TradeInput, TradePatch } from './schemas.js';

export interface AppDeps {
  repo: Repo;
  verify: TokenVerifier;
  corsOrigins: string[];
  logger?: express.RequestHandler;
}

class HttpError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}
const notFound = (what: string) => new HttpError(404, `${what} not found`);
const hashKey = (key: string) => createHash('sha256').update(key).digest('hex');
const uid = (req: Request) => (req as AuthedRequest).userId;

export function createApp({ repo, verify, corsOrigins, logger }: AppDeps) {
  const app = express();
  app.disable('x-powered-by');
  app.use(helmet());
  if (logger) app.use(logger);
  app.use(express.json({ limit: '2mb' }));

  const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 10 * 1024 * 1024 } });

  app.get('/health', (_req, res) => res.json({ ok: true }));

  // ---- MT5 add-on: authenticated with the account's ingest key, not a user login ----
  app.post('/ingest/trades', async (req, res) => {
    const key = req.headers.authorization?.match(/^Bearer (.+)$/)?.[1];
    if (!key) throw new HttpError(401, 'Missing ingest key');
    const found = await repo.findAccountByIngestKeyHash(hashKey(key));
    if (!found) throw new HttpError(401, 'Unknown ingest key');
    const body = IngestInput.parse(req.body);
    const offset = body.serverUtcOffsetMinutes ?? found.account.serverUtcOffsetMinutes;
    const trades: Trade[] = body.trades.map((t) => ({
      accountId: found.account.id,
      externalId: t.ticket,
      symbol: t.symbol.toUpperCase(),
      side: t.side,
      volume: t.volume,
      openTime: parseBrokerTime(t.openTime, offset),
      closeTime: parseBrokerTime(t.closeTime, offset),
      openPrice: t.openPrice,
      closePrice: t.closePrice,
      commission: t.commission,
      swap: t.swap,
      profit: t.profit,
      source: 'live',
    }));
    res.json(await repo.upsertTrades(found.userId, trades));
  });

  // ---- Everything below needs a signed-in user ----
  const api = express.Router();
  api.use(cors({ origin: corsOrigins, credentials: false }));
  api.use(requireUser(verify));

  const account = async (req: Request) => {
    const a = await repo.getAccount(uid(req), String(req.params.accountId));
    if (!a) throw notFound('Account');
    return a;
  };
  const rulesFor = async (req: Request) => (await repo.getRules(uid(req))) ?? DEFAULT_RULES;

  api.get('/accounts', async (req, res) => res.json(await repo.listAccounts(uid(req))));
  api.post('/accounts', async (req, res) =>
    res.status(201).json(await repo.createAccount(uid(req), AccountInput.parse(req.body))),
  );
  api.get('/accounts/:accountId', async (req, res) => res.json(await account(req)));
  api.patch('/accounts/:accountId', async (req, res) => {
    const a = await repo.updateAccount(uid(req), String(req.params.accountId), AccountInput.partial().parse(req.body));
    if (!a) throw notFound('Account');
    res.json(a);
  });
  api.delete('/accounts/:accountId', async (req, res) => {
    if (!(await repo.deleteAccount(uid(req), String(req.params.accountId)))) throw notFound('Account');
    res.status(204).end();
  });

  /** Creates (or replaces) the key the MT5 add-on uses for this account. Shown once. */
  api.post('/accounts/:accountId/ingest-key', async (req, res) => {
    await account(req);
    const key = `edl_${randomBytes(24).toString('base64url')}`;
    await repo.setIngestKeyHash(uid(req), String(req.params.accountId), hashKey(key));
    res.status(201).json({ key });
  });

  api.get('/accounts/:accountId/trades', async (req, res) => {
    await account(req);
    const q = RangeQuery.parse(req.query);
    const rules = await rulesFor(req);
    const trades = await repo.listTrades(uid(req), String(req.params.accountId), q);
    const checked = checkRules(trades, rules).checked;
    res.json(
      checked.map((c) => ({
        ...c.trade,
        net: Math.round(c.net * 100) / 100,
        holdMinutes: Math.round(holdMinutes(c.trade)),
        session: sessionOf(c.trade.openTime),
        violations: c.violations,
      })),
    );
  });

  api.post('/accounts/:accountId/trades', async (req, res) => {
    const a = await account(req);
    const t = TradeInput.parse(req.body);
    await repo.upsertTrades(uid(req), [{ ...t, accountId: a.id, source: 'manual' }]);
    res.status(201).json({ ok: true });
  });

  api.post('/accounts/:accountId/import', upload.single('file'), async (req, res) => {
    const a = await account(req);
    if (!req.file) throw new HttpError(400, 'Attach a file in the "file" field');
    const opts = { accountId: a.id, serverUtcOffsetMinutes: a.serverUtcOffsetMinutes };
    let format: 'mt5-xlsx' | 'mt5-html' | 'csv';
    let parsed;
    if (isZip(req.file.buffer)) {
      // An Excel workbook, whatever the file is called (MT5 can save .xlsx reports)
      format = 'mt5-xlsx';
      let rows: string[][];
      try {
        rows = readXlsxRows(req.file.buffer);
      } catch (e) {
        throw new HttpError(400, `Couldn't read this Excel file: ${(e as Error).message}`);
      }
      parsed = parseMt5Rows(rows, opts);
    } else {
      const text = decodeUpload(req.file.buffer);
      format = looksLikeMt5Report(text) ? 'mt5-html' : 'csv';
      parsed = format === 'mt5-html' ? parseMt5Report(text, opts) : parseTradesCsv(text, opts);
    }
    const saved = await repo.upsertTrades(uid(req), parsed.trades);
    res.json({ format, ...saved, errors: parsed.errors });
  });

  api.patch('/trades/:id', async (req, res) => {
    const t = await repo.updateTrade(uid(req), String(req.params.id), TradePatch.parse(req.body));
    if (!t) throw notFound('Trade');
    res.json({ ...t, net: netPnl(t) });
  });
  api.delete('/trades/:id', async (req, res) => {
    if (!(await repo.deleteTrade(uid(req), String(req.params.id)))) throw notFound('Trade');
    res.status(204).end();
  });

  api.get('/accounts/:accountId/analysis', async (req, res) => {
    const a = await account(req);
    const q = RangeQuery.parse(req.query);
    const rules = await rulesFor(req);
    const trades = await repo.listTrades(uid(req), a.id, q);
    const r = checkRules(trades, rules);
    res.json({
      ...analyze(trades, { timeZone: rules.timeZone, startingBalance: a.startingBalance }),
      rules: { followed: r.followed, broken: r.broken, byRule: r.byRule },
    });
  });

  api.get('/accounts/:accountId/today', async (req, res) => {
    const a = await account(req);
    const rules = await rulesFor(req);
    res.json(todayStatus(a, await repo.listTrades(uid(req), a.id), rules));
  });

  api.get('/rules', async (req, res) => res.json(await rulesFor(req)));
  api.put('/rules', async (req, res) => {
    const rules = RuleSetSchema.parse(req.body);
    try {
      new Intl.DateTimeFormat('en', { timeZone: rules.timeZone });
    } catch {
      throw new HttpError(400, `Unknown time zone "${rules.timeZone}"`);
    }
    await repo.saveRules(uid(req), rules);
    res.json(rules);
  });

  app.use(api);

  app.use((_req, res) => res.status(404).json({ error: 'Not found' }));
  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof ZodError) {
      return res.status(400).json({
        error: 'Invalid input',
        issues: err.issues.map((i) => ({ path: i.path.join('.'), message: i.message })),
      });
    }
    if (err instanceof HttpError) return res.status(err.status).json({ error: err.message });
    if (err instanceof multer.MulterError) return res.status(400).json({ error: err.message });
    if (err instanceof Error && /Unrecognised time|Not a number|Unknown side/.test(err.message)) {
      return res.status(400).json({ error: err.message });
    }
    console.error(err);
    res.status(500).json({ error: 'Something went wrong' });
  });

  return app;
}
