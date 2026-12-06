<div align="center">

# Lucas Hanson — Portfolio

A content-driven portfolio for projects, writing, photography, and public developer resources.

[![Website](https://img.shields.io/badge/site-lucashanson.dk-111111?style=flat-square)](https://lucashanson.dk)
[![Next.js](https://img.shields.io/badge/Next.js-16-000000?style=flat-square&logo=next.js)](https://nextjs.org/)
[![License](https://img.shields.io/badge/license-Apache--2.0-7C3AED?style=flat-square)](./LICENSE)

[Visit the site](https://lucashanson.dk) · [Projects](https://lucashanson.dk/projects) · [Writing](https://lucashanson.dk/blog) · [Photography](https://lucashanson.dk/aperture) · [API](#public-api) · [Contributing](#using-this-project)

</div>

## About

This is the source for [lucashanson.dk](https://lucashanson.dk). Pages are primarily authored as Markdown, making it straightforward to extend the portfolio with writing, projects, and galleries without building a separate CMS.

## Stack

- **Framework:** Next.js 16 (App Router)
- **Language:** TypeScript
- **UI:** React 19, CSS, Tailwind CSS
- **Content:** Markdown files
- **Runtime and package manager:** Node.js and npm
- **Deployment:** Cloudflare Workers via Vinext

## Local development

Requires a current Node.js release. Node.js 22.18 or newer is required for the Bitcoin regression tests.

```bash
npm install
npm run dev
```

The development server runs at [http://localhost:3000](http://localhost:3000).

```bash
npm run build:vercel
npm start
```

Useful checks:

```bash
npm run test:sitemap
npm run test:bitcoin
npm run test:search
```

`npm run build` and `npm run build:cloudflare` both produce the Cloudflare artifact. `npm run build:vercel` builds the legacy Next.js target; Vercel is not a production dependency.

### Cloudflare production releases

The [Cloudflare workflow](.github/workflows/cloudflare.yml) builds and checks pull requests without deploying. Set `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY` (a publishable key or legacy `anon` JWT), and `NEXT_PUBLIC_TURNSTILE_SITE_KEY` as GitHub repository variables. Never pass service-role keys or runtime credentials into the build.

On `main`, `CLOUDFLARE_AUTODEPLOY=true` enables automatic production deployment. Set `CLOUDFLARE_ACCOUNT_ID` as a repository variable, store a token scoped to the production Worker as `PORTFOLIO_CLOUDFLARE_DEPLOY_TOKEN` in the `Production` environment, restrict that environment to `main`, and disable public version preview URLs on the production Worker before enabling releases. The old `CLOUDFLARE_UPLOAD_VERSION` setting has no effect.

The release job stages an inactive version, preserves runtime bindings, checks that the build is still current and that the active version hasn't changed, then promotes it to 100%. If live smoke checks fail, it restores the previous version unless another deployment has intervened. It does not change routes, apply SQL migrations, submit scores, or make payments. Apply required additive migrations separately before merging. The promotion gate reads production PostgREST OpenAPI using the `PORTFOLIO_GAME_DATABASE_PREFLIGHT_KEY` Production secret (a service-role key for the same project as the Worker). It never submits a score. If a job is interrupted after promotion, check Cloudflare deployment history and the live site before re-running it.

Turnstile checks the hostname returned by Siteverify against the actual request hostname, which must be `www.lucashanson.dk` or `lucashanson.dk`. Do not add `workers.dev` to the production allowlist. A public preview covers rendering and interactions, not a real Turnstile save. Verify challenge success, rejection/reset and a free score separately from the live game page on `www.lucashanson.dk`.

For a manual preview with no production bindings:

```bash
export PORTFOLIO_PREVIEW=1
npm run generate-rss
npx --no-install cf build --mode production
node scripts/verify-workers-prerender.mjs
test "$(jq -er .name .cloudflare/output/v1/workers/default/worker.config.json)" = lucashanson-portfolio-migration-preview && npx --no-install cf deploy --prebuilt
```

## Content and sitemap

Next.js generates `/sitemap.xml` during a production build. Static public pages are discovered from `app/**/page.{ts,tsx,js,jsx}` rather than a maintained URL list, so new pages such as `/bitcoin` are included automatically. Route groups do not become URL segments; API handlers, dynamic templates, private folders, parallel slots, and intercepted routes are excluded.

Static page discovery skips URL subtrees listed in `lib/sitemap.ts`, such as `/admin`. Add a non-indexable static page to that list only if the file scan would otherwise include it. The scan does not read page metadata, and the list does not filter URLs from content collections.

Blog posts, projects, and photography galleries are expanded from their content collections. Public page metadata, sitemap URLs, and the `public/robots.txt` sitemap pointer use `https://www.lucashanson.dk`, the destination of the apex redirect. This is not a change to API, auth, payment, or authored links.

The Cloudflare Worker sets `X-Robots-Tag: noindex` only on `/rss.xml` GET/HEAD responses. The feed remains crawlable and readable, with its original item IDs. `/admin` already declares `noindex, nofollow` in its page metadata.

After `npm run build`, run `node --test tests/indexing-worker.test.mjs` to check the packaged Worker’s public canonicals, sitemap, robots, and feed locally. This does not verify a deployment or search-engine reindexing.

## Public API

The site exposes read-only resources for discovery and reuse:

| Resource | Purpose |
| --- | --- |
| [`/openapi.json`](https://lucashanson.dk/openapi.json) | OpenAPI 3.1 description of the public search, gallery-preview, and Markdown endpoints. |
| [`/.well-known/api-catalog`](https://lucashanson.dk/.well-known/api-catalog) | API catalog that points clients to the OpenAPI document. |
| [`/mcp`](https://lucashanson.dk/mcp) | Public, read-only MCP endpoint for listing and reading portfolio pages. |
| [`cli/`](./cli/README.md) | Node CLI for listing public pages and reading a page as Markdown. |

The CLI requires Node 20+ and makes no authenticated or write requests:

```bash
node cli/index.mjs list
node cli/index.mjs read /about
node cli/index.mjs read /blog/self-hosted-ai-agents
```

See [`cli/README.md`](./cli/README.md) for options and behavior.

## Damage Control game

**Paid leaderboard entries are disabled in code.** Runtime configuration alone cannot reopen them. See the [settlement operations guide](docs/game-settlement-operations.md) for operator recovery while payments are closed and the retry procedure if they reopen.

[`/game`](https://lucashanson.dk/game) is a solo sentence game with 20 rules. Rules 1 to 4 follow the UTC clock; rules 5 to 8 use an anchor word that rotates daily. The server times every run and checks every rule on its own clock, using a signed run token (`/api/game/play`). Clients never report their own progress or time. Each run can enter the leaderboard once.

Agents can play over JSON; see [`/game.md`](https://lucashanson.dk/game.md). Playing is free. On Cloudflare a free leaderboard entry requires a server-verified Turnstile token for the portfolio hostname and `game_score` action.

Server-side environment variables (never `NEXT_PUBLIC_`):

- `GAME_RUN_SECRET`: at least 32 random characters. Signs run tokens. Without it the game API returns 503.
- `CLOUDFLARE_TURNSTILE_SECRET_KEY` and `GAME_VALIDATOR_KEY`: Worker secrets for Turnstile verification and the sentence validator, respectively. Do not copy production secrets into the public preview.
- `SUPABASE_URL` and `SUPABASE_SECRET_KEY`: runtime settings for the game persistence adapter. Use the Worker bindings listed above on Cloudflare, project environment variables on Vercel, or an uncommitted `.env.local` for local development. The browser may get the same project URL as `NEXT_PUBLIC_SUPABASE_URL`, but only with the public key; never expose `SUPABASE_SECRET_KEY` as `NEXT_PUBLIC_` or commit credentials. The dedicated project is `jkelrfwaikcxughpsbqx` in `eu-west-3`; do not use the unrelated Rosbet project. Supabase CLI OAuth is separate from MCP access; authenticate the CLI interactively and never put CLI tokens in code.

### Supabase schema and types

The versioned SQL migration in [`supabase/migrations/`](./supabase/migrations/) is the schema source of truth. Generated `lib/supabase/database.types.ts` is checked in for editor/TypeScript checking; regenerate it after changing the migration or applying an equivalent schema change:

```bash
node scripts/supabase-types.mjs
node scripts/supabase-types.mjs --local
node scripts/supabase-types.mjs --project-id jkelrfwaikcxughpsbqx
npx tsc --noEmit
```

The default command targets the dedicated project above and requires Supabase CLI OAuth access; the local form requires a running Supabase CLI local stack. No credentials are embedded in the generator. Database behavior regressions are in [`supabase/tests/game.sql`](./supabase/tests/game.sql) and run against a local PostgreSQL database with the migration applied. They exercise the SQL implementation, not a mock. Builds do not apply or deploy schema changes. Apply migrations only as an explicit deployment operation, after approval, with `npx supabase link --project-ref jkelrfwaikcxughpsbqx` followed by `npx supabase db push`; do not add migration deployment to build hooks. This project uses a dedicated Supabase project and no Supabase Compute service.

### Site stats

`/stats` shows live, public analytics written by `lib/stats/store.ts` into the same dedicated project. The `visits` table (see `supabase/migrations/*_stats.sql`) stores one row per page view: path, referrer host, short browser time zone region, a human/agent flag guessed server-side from the user agent, and a daily-rotated HMAC-SHA256 hash of the client IP (never raw) used only for the per-day unique visitor count. No cookies or raw IP addresses are stored; keyed hashes are pseudonymous rather than anonymous and rotate at Copenhagen midnight. This estimates distinct network addresses, not people, and includes bot-labelled beacons. Writes and reads are `service_role` only through the `record_visit` and `stats_overview` functions; RLS denies every Data API role. The `/api/stats/visit` beacon and `/api/stats/overview` poll are internal routes and intentionally absent from the public API catalog (`/openapi.json`). No extra environment variables: stats reuse `SUPABASE_URL` and `SUPABASE_SECRET_KEY` (the key doubles as the IP-hash HMAC secret), and the page degrades to a "not configured" state until both are present and the migrations are applied.

### Convex data cutover

Before switching production writes, export and import both score rows and every used run ID, preserving their timestamps and identifiers. Quiesce game writes, take a final Convex snapshot/export during the write-freeze, import that final delta, then compare row counts and leaderboard results before routing traffic to Supabase. Keep the old deployment and data intact until the new persistence path and imported data have been verified; do not retire or clear Convex early.

`npm run test:game` runs game logic tests. `DATABASE_URL="postgres:///portfolio_supabase_test?host=/tmp" npm run test:game:db` exercises the real SQL behavior and concurrent claim/score invariants against an isolated local database with the migrations applied. `npm run typecheck` also checks the generated-client contracts in `tests/database-types.ts`.

With a real local Supabase/PostgREST service configured in `.env.local`, run
`DATABASE_URL="postgres:///portfolio_supabase_test?host=/tmp" npm run test:game:store`
to verify pagination beyond 1,000 rows, UTF-16 nickname tie ordering, date isolation,
and the top-50 boundary through the actual persistence adapter. The local SQL tests
need Supabase's `anon`, `authenticated`, and `service_role` roles; `supabase start`
provides these automatically. The concurrency test connects as the local database
owner so it can clean up only its own fixture rows.

The applied initial migration is `20261016074632_game.sql`. The subsequent
`20261016082130_unicode_nicknames.sql` correction requires an ICU-enabled Postgres
installation (as provided by Supabase) and must be applied before cutover. The
generated client types do not change for that constraint-only migration.

## Bitcoin donations

[`/bitcoin`](https://lucashanson.dk/bitcoin) displays a QR code, selectable address, copy button, and wallet link. It fetches one address per visit, keeping the QR code and BIP21 URI (`bitcoin:{address}` with no requested amount) tied to that value. If an address cannot be obtained, the page shows an unavailable message and retry action; it never presents a fallback address.

`GET /api/bitcoin` returns one Bitcoin mainnet native-SegWit (`bc1q…`) receive address as plain text followed by a newline. It is a dynamic Node.js route: neither its response nor blockchain-history lookups are cached.

### Configuration and security

- **Cloudflare (production):** Set `BITCOIN_ZPUB` as a secret binding on the Worker serving the site. `GET /api/bitcoin` reads the binding at request time, so do not pass it into the build.
- **Local development:** Set `BITCOIN_ZPUB` in an uncommitted `.env.local`.
- **Vercel (legacy only):** Set `BITCOIN_ZPUB` as a server-only project environment variable and redeploy.
- Use an **account-level BIP84 `zpub`**, normally exported at `m/84'/0'/account'`. The service derives the external receive chain at `0/index` relative to that account. Master keys and receive-chain-only exports are rejected.
- Use a dedicated donation wallet or account, verify its export against receive addresses, and retain its recovery information.
- Never configure a seed phrase, `zprv`, or any private key. Do not use `NEXT_PUBLIC_` for the `zpub`, and never commit it.

### Rotation and privacy

For each request, the server scans receive addresses from index zero using [Blockstream's public address-history API](https://github.com/Blockstream/esplora/blob/master/API.md#addresses) and returns the first address with no confirmed received outputs. After a payment receives a confirmation, the next request moves past that address. Pending payments do not cause rotation, spending does not make a paid address eligible again, and previously issued addresses remain valid. Visitors may receive the same address.

No cron job or database is required. The complete scan has a ten-second deadline; missing or invalid configuration, explorer failures, invalid responses, and timeouts return HTTP `503` with a generic message rather than an unchecked address.

The explorer receives derived addresses, never the `zpub`. It can still associate queried addresses, and observers of `/api/bitcoin` can collect successive donation addresses. Bitcoin amounts and transactions are public; combining funds later can link them. A leaked `zpub` exposes the account's addresses and history but cannot spend funds.

`/llms.txt` describes the site and links to optional donation instructions, the donation page, and the raw endpoint—not a hardcoded address.

## Using this project

This project is available under the [Apache License 2.0](./LICENSE).

```bash
git clone https://github.com/lucasfth/portfolio.git
cd portfolio
npm install
npm run dev
```

Before deploying a fork, set the canonical URL via `PUBLIC_SITE_URL` in `lib/public-site.js` and update the domain references in `public/CNAME` and `scripts/generateRSS.js`. Review the repository for any additional site-specific URLs.
