# Edgeline

Personal trading performance app: syncs trades live from MT5, by file upload or manual entry, analyzes results by session and hold time, and flags every trade that breaks your rules.

```
edgeline/
├── web/   Next.js 16 PWA (frontend)
├── api/   Node + Express API, Postgres (Supabase)
└── mt5/   Read-only MT5 add-on that sends closed trades to the API
```

## How it fits together

```
MT5 add-on ──(ingest key)──▶                ┌──────────┐
CSV / MT5 report upload ───▶  Express API ──▶ Postgres │  (Supabase)
Manual entry ──────────────▶      ▲         └──────────┘
                                  │ Supabase login token
                          Next.js PWA (phone + desktop)
```

- **Sign-in:** Supabase Auth. The web app sends the user's access token; the API verifies it against Supabase's public keys.
- **Data:** only the API talks to the database, and every query is scoped to the signed-in user. Row level security is also on, as a second guard.
- **MT5 add-on:** authenticates with a per-account *ingest key* (created in Accounts, stored only as a hash). It can only add trades to that one account.

## What it calculates

All of it lives in `api/src/domain` and is unit-tested against a real 114-trade account:

- Win rate, average win vs loss, profit factor, payoff needed to break even, drawdown, losing streaks
- Net P&L by **session** (UTC hours; shown in your time zone), **hour**, **hold time**, **direction** and **day**
- Scratched winners, runners, big losses, quick re-entries after a loss
- **Rule checks** per trade: daily trade limit, stop after N losses, cooldown after a loss, blocked sessions and hours, closing winners too early; plus "rules followed vs broken" P&L
- **Today:** whether you're clear to trade right now, and why not

## Run it locally

Needs Node 20+.

### 1. Database (once)

In Supabase, copy the **Session pooler** connection string (Project Settings → Database). Then:

```bash
cd api
cp .env.example .env        # paste DATABASE_URL (contains your DB password; never commit it)
npm install
npm run migrate             # creates tables and security policies
```

### 2. API

```bash
cd api
npm run dev                 # http://localhost:4000/health
npm test                    # includes SQL against an in-process Postgres
```

### 3. Web

```bash
cd web
cp .env.example .env.local  # paste the Supabase anon/publishable key
npm install
npm run dev                 # http://localhost:3000
```

Create an account in the app, add a trading account under **Accounts**, then import a file or add a trade.

### Demo without a database

`cd api && npm run demo` starts the API in memory with the 114 sample trades and accepts the token `demo`. For local previews only.

## Deploy on Vercel

Two Vercel projects from this repo, one per folder.

**API** (Root Directory: `api`, Framework Preset: Express). Vercel uses `api/src/server.mts`, which default-exports the app. Leave Build and Output settings empty. `npm run build` only typechecks: if it wrote a compiled server to `dist/`, Vercel would deploy that folder without `node_modules` and crash. Environment variables:

| Name | Value |
|---|---|
| `DATABASE_URL` | Supabase **Transaction pooler** URI (port 6543) |
| `SUPABASE_URL` | `https://<project>.supabase.co` |
| `NODE_ENV` | `production` |

Run `npm run migrate` from your machine before the first deploy and after adding a migration; Vercel does not run it.

**Web** (Root Directory: `web`). Set `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY` and `API_URL` (the API project's address, e.g. `https://edgeline-api.vercel.app`). The web app forwards `/api/*` to it, so the browser never calls the API directly: no `CORS_ORIGINS` setup is needed, and preview deployments work.

To deploy a fix, push and let Vercel build the new commit. "Redeploy" on an old deployment rebuilds that old commit.

## MT5 add-on

See the header of [`mt5/EdgelineReporter.mq5`](mt5/EdgelineReporter.mq5). In short: compile it in MetaEditor, allow WebRequest for your API address, attach it to one chart with your ingest key. It never trades, so MT5's Algo Trading button can stay off. [`mt5/startup.ini`](mt5/startup.ini) starts MT5 with it attached (use with Windows Task Scheduler).

**Before using it on a prop firm account, confirm with the firm that a reporting-only EA is allowed.**

## Branches

- `develop`: work in progress
- `main`: tested, working versions only
