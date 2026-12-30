# Zenii Visitors

Private visitor log for the Zenii & Sushant New Year Island site. It runs on
Cloudflare Workers, uses D1 for the log, and serves the small dashboard from the
same Worker. No build step and no environment variables are needed.

## Run it on Cloudflare

1. In the Cloudflare dashboard, open **Workers & Pages**.
2. Select **Create application** → **GitHub**, then choose this repository.
3. Use branch `main`. Leave the build command empty and keep the deploy command
   as `npx wrangler deploy`.
4. Select **Save and Deploy**. Cloudflare installs Wrangler, creates the D1
   database named `zenii-visitors`, binds it as `DB`, and deploys the Worker.
   The Worker creates its tables on the first open.
5. Open `https://zenii-visitors.<your-workers-subdomain>.workers.dev`.
6. Append your private owner key to the URL, like the setup link you already
   have: `https://zenii-visitors.<your-workers-subdomain>.workers.dev/#claim=YOUR_PRIVATE_KEY`
   Keep this link private. It opens the dashboard in that browser for 30 days.

The dashboard then loads at the same address without the `#claim=...` part.

## Point the website at this Worker

The tracking script on the GitHub Pages site must send visits to this Worker.
In the website repository, change `ENDPOINT` in `assets/js/track.js` to:

```js
var ENDPOINT = 'https://zenii-visitors.<your-workers-subdomain>.workers.dev/api/track';
```

Push that change. New opens will appear in the Cloudflare dashboard.

## What the log records

Time, page, link label (`?for=Name`), referrer site, browser, device and
city-level location from the Cloudflare request. IP addresses are not stored.
A plain link shows as **Someone**.

## Local development

```bash
npm install
npm run dev
```

Open `http://localhost:8787/#claim=YOUR_PRIVATE_KEY`. Wrangler creates a local
D1 database automatically. Nothing is sent to the live log during local tests.

## Files

- `src/index.js` — Worker: tracking, owner sign-in, visit list, cleanup route
- `public/` — dashboard HTML, CSS, JavaScript and icon
- `wrangler.jsonc` — Cloudflare Worker, assets and D1 binding
- `schema.sql` — D1 tables (also applied by the Worker automatically)
