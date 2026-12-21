// Entrypoint for both local runs (`npm run dev` / `npm start`) and Vercel.
//
// Vercel finds this file by name (src/server.ts) and accepts it only if its source text imports
// "express" (a plain text match, so the type import below is enough). Keep that import here.
import type { Express } from 'express';
import pg from 'pg';
import { pinoHttp } from 'pino-http';
import { loadConfig, sslOptions } from './config.js';
import { PgRepo } from './db/pgRepo.js';
import { supabaseVerifier } from './http/auth.js';
import { createApp } from './http/app.js';

const cfg = loadConfig();
const pool = new pg.Pool({ connectionString: cfg.DATABASE_URL, ssl: sslOptions(cfg), max: 5 });

const app: Express = createApp({
  repo: new PgRepo(pool),
  verify: supabaseVerifier(cfg.SUPABASE_URL, cfg.SUPABASE_JWT_SECRET),
  corsOrigins: cfg.CORS_ORIGINS.split(',').map((s) => s.trim()).filter(Boolean),
  logger: pinoHttp({
    // Never log tokens or ingest keys
    redact: ['req.headers.authorization', 'req.headers.cookie'],
    level: cfg.NODE_ENV === 'production' ? 'info' : 'debug',
  }),
});

// Vercel serves the default export itself.
export default app;

// Locally (and on any normal Node host) we listen ourselves.
if (!process.env.VERCEL) {
  const server = app.listen(cfg.PORT, () => console.log(`Edgeline API listening on :${cfg.PORT}`));
  const shutdown = () => server.close(() => pool.end().then(() => process.exit(0)));
  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);
}
