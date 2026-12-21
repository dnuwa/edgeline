// Entrypoint for both local runs (`npm run dev` / `npm start`) and Vercel.
//
// Vercel finds this file by name (src/server.mts) and accepts it only if its source text imports
// "express" (a plain text match). Keep that import here.
// .mts makes it an ES module regardless of package.json.
//
// Vercel bundles this file from source. `npm run build` must NOT write dist/, build/ or output/:
// if it finds a compiled server there, Vercel deploys only that folder (no package.json,
// no node_modules) and every request crashes.
import express, { type Express } from 'express';
import pg from 'pg';
import { pinoHttp } from 'pino-http';
import { loadConfig, sslOptions, type Config } from './config.js';
import { PgRepo } from './db/pgRepo.js';
import { supabaseVerifier } from './http/auth.js';
import { createApp } from './http/app.js';

function build(cfg: Config) {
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
  return { app, pool };
}

/**
 * If startup fails (e.g. a missing environment variable), serve the reason on every request
 * instead of crashing. On Vercel a crash only shows "FUNCTION_INVOCATION_FAILED".
 * Messages name variables, never their values.
 */
function startupFailure(err: unknown): Express {
  const message = err instanceof Error ? err.message : String(err);
  console.error('Startup failed:', message);
  const app = express();
  app.use((_req, res) => res.status(503).json({ error: 'API failed to start', detail: message }));
  return app;
}

let built: ReturnType<typeof build> | undefined;
let cfg: Config | undefined;
let app: Express;
try {
  cfg = loadConfig();
  built = build(cfg);
  app = built.app;
} catch (err) {
  app = startupFailure(err);
}

// Vercel serves the default export itself.
export default app;

// Locally (and on any normal Node host) we listen ourselves; a bad config should stop the process.
if (!process.env.VERCEL) {
  if (!cfg || !built) throw new Error('Startup failed, see above');
  const { pool } = built;
  const port = cfg.PORT;
  const server = app.listen(port, () => console.log(`Edgeline API listening on :${port}`));
  const shutdown = () => server.close(() => pool.end().then(() => process.exit(0)));
  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);
}
