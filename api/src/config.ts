import { readFileSync } from 'node:fs';
import { z } from 'zod';

const Env = z.object({
  /** Any value is accepted (some machines set NODE_ENV globally); only "production" changes behaviour. */
  NODE_ENV: z.string().default('development'),
  PORT: z.coerce.number().default(4000),
  /** Postgres connection string (Supabase: Project Settings > Database > Connection string, "Session pooler"). */
  DATABASE_URL: z.string().min(1),
  /** Optional path to the database's CA certificate. Without it, TLS is used but the certificate is not verified. */
  DATABASE_CA_CERT: z.string().optional(),
  /** e.g. https://adklyevwbwbwsyybydmy.supabase.co — used to verify login tokens. */
  SUPABASE_URL: z.string().url(),
  /** Only for Supabase projects still on the legacy shared JWT secret. */
  SUPABASE_JWT_SECRET: z.string().optional(),
  /** Comma-separated origins allowed to call the API, e.g. http://localhost:3000,https://edgeline.vercel.app */
  CORS_ORIGINS: z.string().default('http://localhost:3000'),
});

export type Config = z.infer<typeof Env>;

export function loadConfig(env = process.env): Config {
  const r = Env.safeParse(env);
  if (!r.success) {
    const issues = r.error.issues.map((i) => `  ${i.path.join('.')}: ${i.message}`).join('\n');
    throw new Error(`Invalid environment:\n${issues}`);
  }
  return r.data;
}

export function sslOptions(cfg: Config) {
  if (cfg.DATABASE_CA_CERT) return { ca: readFileSync(cfg.DATABASE_CA_CERT, 'utf8'), rejectUnauthorized: true };
  return { rejectUnauthorized: false };
}
