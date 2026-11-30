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
npm run build
npm start
```

Useful checks:

```bash
npm run test:sitemap
npm run test:bitcoin
npm run test:search
```

### Cloudflare version uploads

The [Cloudflare workflow](.github/workflows/cloudflare.yml) builds and checks pull requests without uploading anything to Cloudflare. Set `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY` (a publishable key or legacy `anon` JWT), and `NEXT_PUBLIC_TURNSTILE_SITE_KEY` as GitHub repository variables. Only these public values are compiled into the browser code. Builds without them still work, but the admin browser client or human score verification is unavailable. Never set a service-role key or any runtime credential in these build inputs.

On `main`, `CLOUDFLARE_UPLOAD_VERSION=true` opts in to **uploading an inactive version only**. It also requires all three public build inputs, `CLOUDFLARE_ACCOUNT_ID` as a repository variable, and an upload token as `CLOUDFLARE_API_TOKEN` in the GitHub `Production` environment. Leave the opt-in off until version preview URLs on the target Worker are disabled or access-controlled: an upload can otherwise yield a version preview URL. The old `CLOUDFLARE_AUTODEPLOY` setting has no effect. The workflow does not promote a version, change traffic or routes, or apply SQL migrations.

**Promotion is disabled in CI.** Before any separately approved activation, record the exact uploaded version ID and check its effective binding inventory (names and types only, never values). An upload or dry run is not that check. The pinned `cf` uploader requests secret inheritance, but dashboard-managed plain/JSON vars are not preserved by default. If the exact inventory is unavailable, a required binding is missing or has the wrong type, or paid entries would be enabled, do not promote.

| Expected type | Bindings |
| --- | --- |
| `assets` | `ASSETS` |
| `plain_text` or `secret_text`, matching the intended configuration | `SUPABASE_URL`; also preserve `BITCOIN_ZPUB` and intentional overrides such as `RADAR_PUBLICATION_SOURCE` and `GITHUB_ADMIN_SCOPE` |
| `secret_text` | `SUPABASE_SECRET_KEY`, `GAME_RUN_SECRET`, `GAME_VALIDATOR_KEY`, `CLOUDFLARE_TURNSTILE_SECRET_KEY`, `RADAR_PUBLISH_TOKEN`, `FLEET_PRODUCER_GIMLE_TOKEN`, `FLEET_PRODUCER_MACBOOK_TOKEN`, `GITHUB_ADMIN_TOKEN`; `RADAR_SUPABASE_SERVICE_ROLE_KEY` if using a separate Radar writer key |

Keep `X402_PAY_TO` absent so paid entries stay off. Compare the inventory with the known-good version and explicitly account for any other intentional runtime bindings. Before cutover, verify both score-settlement migrations, real Worker sentence validation, and populated public and authenticated private routes. Record the known-good version and its bindings; rollback uses Cloudflare deployment history, then checks the restored version and effective bindings. Do not reverse the additive migrations or discard receipts during rollback.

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

Blog posts, projects, and photography galleries are expanded from their content collections. `public/robots.txt` advertises the sitemap. Rebuild and deploy after adding a page or changing content.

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

[`/game`](https://lucashanson.dk/game) is a solo sentence game with 20 rules. Rules 1 to 4 follow the UTC clock; rules 5 to 8 use an anchor word that rotates daily. The server times every run and checks every rule on its own clock, using a signed run token (`/api/game/play`). Clients never report their own progress or time. Each run can enter the leaderboard once.

Agents can play over JSON; see [`/game.md`](https://lucashanson.dk/game.md). Playing is free. On Cloudflare a free leaderboard entry requires a server-verified Turnstile token for the portfolio hostname and `game_score` action. Other clients get HTTP 402 with x402 v2 payment terms if paid entries are configured. Retry a failed score save with the same valid run token and without another payment. If settlement itself could not be confirmed or durably recorded, reconcile the original transaction before paying again.

Server-side environment variables (never `NEXT_PUBLIC_`):

- `GAME_RUN_SECRET`: at least 32 random characters. Signs run tokens. Without it the game API returns 503.
- `CLOUDFLARE_TURNSTILE_SECRET_KEY` and `GAME_VALIDATOR_KEY`: Worker secrets for Turnstile verification and the sentence validator, respectively. Do not copy production secrets into the public preview.
- `SUPABASE_URL` and `SUPABASE_SECRET_KEY`: runtime settings for the game persistence adapter. Use the Worker bindings listed above on Cloudflare, project environment variables on Vercel, or an uncommitted `.env.local` for local development. The browser may get the same project URL as `NEXT_PUBLIC_SUPABASE_URL`, but only with the public key; never expose `SUPABASE_SECRET_KEY` as `NEXT_PUBLIC_` or commit credentials. The dedicated project is `jkelrfwaikcxughpsbqx` in `eu-west-3`; do not use the unrelated Rosbet project. Supabase CLI OAuth is separate from MCP access; authenticate the CLI interactively and never put CLI tokens in code.
- `X402_PAY_TO`: a Base address that receives USDC. It enables paid agent entries; without it they are closed and the 402 lists no payment options. x402 does not settle on-chain Bitcoin, so `BITCOIN_ZPUB` cannot be reused here. Optional: `X402_FACILITATOR_URL` (default PayAI, `https://facilitator.payai.network`, no API key), `X402_NETWORK` (default `eip155:8453`), `X402_ASSET` (default Base USDC), `X402_AMOUNT` (default `100000`, 0.10 USDC), `X402_FACILITATOR_AUTH`.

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

- Set **`BITCOIN_ZPUB`** as a server-only Vercel Secret for every environment where donations are enabled. For local development, use an uncommitted `.env.local`; configuration changes apply after a new deployment.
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

Before deploying a fork, replace the hardcoded domain references, including those in `package.json`, `CNAME`, and `scripts/generateRSS.js`. Review the repository for any additional site-specific URLs.
