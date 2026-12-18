import express from 'express';
import pg from 'pg';
import { pinoHttp } from 'pino-http';
import { loadConfig, sslOptions } from './config.js';
import { PgRepo } from './db/pgRepo.js';
import { supabaseVerifier } from './http/auth.js';
import { createApp } from './http/app.js';

const cfg = loadConfig();
const pool = new pg.Pool({ connectionString: cfg.DATABASE_URL, ssl: sslOptions(cfg), max: 5 });

// Vercel uses this file as the entrypoint: it must import express (as a value, not only a type)
// and default-export the app. So the real app is mounted inside a top-level express() here.
const app = express();
app.disable('x-powered-by');
app.use(createApp({
  repo: new PgRepo(pool),
  verify: supabaseVerifier(cfg.SUPABASE_URL, cfg.SUPABASE_JWT_SECRET),
  corsOrigins: cfg.CORS_ORIGINS.split(',').map((s) => s.trim()).filter(Boolean),
  logger: pinoHttp({
    // Never log tokens or ingest keys
    redact: ['req.headers.authorization', 'req.headers.cookie'],
    level: cfg.NODE_ENV === 'production' ? 'info' : 'debug',
  }),
}));

export default app;

// On Vercel the platform serves the exported app; locally we listen ourselves.
if (!process.env.VERCEL) {
  const server = app.listen(cfg.PORT, () => console.log(`Edgeline API listening on :${cfg.PORT}`));
  const shutdown = () => server.close(() => pool.end().then(() => process.exit(0)));
  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);
}
