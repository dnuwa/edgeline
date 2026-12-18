# Edgeline web

Next.js 16 PWA (App Router). Signs in with Supabase Auth and reads all data from the Edgeline API.

```bash
cp .env.example .env.local   # fill in the anon key
npm install
npm run dev                  # http://localhost:3000
```

The service worker (`public/sw.js`) only registers in production builds: `npm run build && npm start`.
