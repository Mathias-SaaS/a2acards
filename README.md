# a2acards.com

A daily-crawled directory and browser-based validator for Agent2Agent (A2A) Agent Cards. Browse agents by category, protocol binding, and capabilities, or validate an A2A v1.0 card and get migration hints for v0.3. See the [A2A specification](https://a2a-protocol.org/latest/specification/).

[Browse the directory](https://a2acards.com/directory/) · [Validate a card](https://a2acards.com/validator/) · [View crawl stats](https://a2acards.com/stats/) · [Read the monthly reports](https://a2acards.com/reports/) · [Request a listing](https://a2acards.com/submit/)

## Submit an Agent Card

1. Publish your Agent Card JSON at a public HTTPS discovery URL, typically `https://your-domain.example/.well-known/agent-card.json`. Fetch it or paste the JSON into the [Agent Card validator](https://a2acards.com/validator/).
2. Look for your discovery URL in the `cardUrl` fields of the [registry summary](https://a2acards.com/registry/summary.json) and check [open issues](https://github.com/stliu/a2acards/issues) and [PRs](https://github.com/stliu/a2acards/pulls) for a pending submission. If the card is already listed, follow the steps to [update the existing listing](#update-an-existing-listing).
3. Open a [Submit A2A Agent Card issue](https://github.com/stliu/a2acards/issues/new?template=submit-agent-card.yml) with the discovery URL, category, and an optional repository or documentation link. You can also open a PR using one of the paths below.

### Submit from an agent or script

Read the [submission contract](https://a2acards.com/submit/agent.json) for the required fields, GitHub issue body format, and a sample request. Use a GitHub account authorized to open issues in the repository. You can post the payload to the GitHub API or save its Markdown `body` to `submission.md` and use the signed-in GitHub CLI.

```bash
gh issue create --repo stliu/a2acards --title "[Card] Your Agent" --body-file submission.md
```

Keep the returned issue URL to track review. Accepted cards appear in the directory once the crawler fetches them and the updated registry deploys.

### Submit a PR

**Crawled listing.** Add one JSON object per card at `registry/seeds/<unique-agent-name>.json`, using lowercase letters, digits and hyphens in the filename. Set `url` to the public HTTPS discovery URL and choose an existing `category`. Use `repoUrl` for an optional HTTPS link to your code or docs. Maintainers use `mcpUrl` for reviewed MCP-only listings.

```json
{
  "url": "https://your-domain.example/.well-known/agent-card.json",
  "category": "Coding & Dev",
  "repoUrl": "https://your-domain.example/docs"
}
```

CI validates the seed files and rejects duplicate discovery URLs after normalization. The crawler loads the seed files in filename order and reuses existing public slugs. [`registry/sources.json`](registry/sources.json) holds the shared feed and crawler settings. After the merge, the listing appears once the crawler fetches the card and the updated registry deploys. The crawl records discovery URL status and latency in `registry/crawled/` and is scheduled daily at 06:15 UTC. See the [crawl workflow](.github/workflows/crawl.yml).

**Curated listing.** Use the [manifest generator](https://a2acards.com/submit/) to create a registry entry at `registry/cards/<slug>.json` with the full A2A v1.0 card under `card`. Match the filename to the entry's `slug` and keep the embedded card in sync with the hosted JSON. The site builds curated entries from the checked-in JSON. See the [example entry](registry/cards/a2acards-registry.json).

In your PR description, include the discovery URL, any related issue, and what you checked. The [external seed check](.github/workflows/seed-ci.yml) scans open fork PRs to `main` on a five-minute schedule. It runs validation, tests, and a build for an addition of exactly one seed file. It reads the seed as JSON and uses the scripts and dependencies from `main`. GitHub shows the result on the checked commit as `a2acards/seed-ci`. Other fork changes go through maintainer review. To check that the agent itself responds, try a read-only request against the interface advertised by the card and mention any authentication it requires.

### Update an existing listing

For a crawled listing, update the hosted JSON and the next successful crawl can pick it up. To change the category or optional links for a listing with a seed, edit its existing file under `registry/seeds/`. For a curated listing, update the existing manifest and keep its `slug` so its detail page, JSON, and badge URLs stay valid. If the discovery URL changes, open an issue linking to the current listing and the new URL.

## Registry data

| Resource | URL |
| --- | --- |
| Lightweight catalog with card metadata and crawl telemetry | [`/registry/summary.json`](https://a2acards.com/registry/summary.json) |
| Full catalog with embedded Agent Cards | [`/registry/index.json`](https://a2acards.com/registry/index.json) |
| Individual registry entry | `/registry/cards/<slug>.json` |
| Registry's own Agent Card | [`/.well-known/agent-card.json`](https://a2acards.com/.well-known/agent-card.json) |
| Agent guide | [`/llms.txt`](https://a2acards.com/llms.txt) |
| Agent guide with every guide and listing | [`/llms-full.txt`](https://a2acards.com/llms-full.txt) |
| Markdown view of a listing, category, or guide | `/cards/<slug>.md`, `/categories/<slug>.md`, `/guides/<slug>.md` |

The registry JSON includes a `trust` object with the listing source, last recorded discovery check, A2A v1.0 schema result, declared endpoint hosts, ownership verification status, and listing report URL. Discovery and schema checks cover the listing document. Endpoint ownership is currently unverified, and the legacy `status` and `signed` fields describe card metadata only.

Crawled listings also have an `uptime` object: on how many of the last 30 UTC days the daily crawl fetched the Agent Card (`reachable` of `checks`), and `percent` once there are at least 7 checked days (`null` before that). The full entry adds `days`, one character per day, oldest first: `1` fetched, `0` fetch failed, `.` not checked. This measures the discovery URL only, not the agent's endpoints. The crawl keeps the history in [`registry/crawled/uptime.json`](registry/crawled/uptime.json), one fixed-length row per listing, and drops rows for listings it prunes. Curated listings are not crawled and have no uptime.

Each listing has a detail page at `/cards/<slug>/` and a badge at `/badges/<slug>.svg`. To add a badge to your own README, use your listing's slug in both URLs. The badge shows what the latest crawl found: `Unreachable` if the discovery URL did not respond, `MCP only` for an MCP-only listing, and otherwise the card's A2A schema state (`v1.0 Valid`, `Partial v1.0`, or `v0.3 Legacy`). Each card page has Markdown and HTML snippets with the slug filled in.

```markdown
[![A2A Cards status](https://a2acards.com/badges/a2acards-registry.svg)](https://a2acards.com/cards/a2acards-registry/)
```

## A2A agent

The site is also an A2A v1.0 agent, described by its own [Agent Card](https://a2acards.com/.well-known/agent-card.json). Send it a message at `https://a2acards.com/a2a/v1`, over JSON-RPC (POST to that URL) or HTTP+JSON (`/a2a/v1/message:send`), to search cards by skill, category, binding, v1.0 validity and reachability, fetch one card, validate a card, or read the directory totals. See [how to call it](https://a2acards.com/guides/call-the-a2acards-agent/).

The agent is a small Cloudflare Worker script in [`worker/`](worker/). Workers Static Assets still serve every other path; only `/a2a` and `/a2a/*` run the script (`run_worker_first` in [`wrangler.jsonc`](wrangler.jsonc)). It reads the same `/registry/*.json` files the build publishes, so it needs no database and no secrets.

## News

Dated articles on A2A and the agent ecosystem are published at [`/news/`](https://a2acards.com/news/), with an [RSS feed](https://a2acards.com/news/feed.xml), a [JSON index](https://a2acards.com/news/index.json) and a Markdown copy of each article at `/news/<slug>.md`. To add one, create `src/content/news/YYYY-MM-DD-short-slug.md` following [the format and editorial rules](src/content/news/README.md), then run `npm run validate:news`.

## Ecosystem reports

Monthly reports on public A2A Agent Cards are published at [`/reports/`](https://a2acards.com/reports/), each with its data as JSON (`/reports/<YYYY-MM>.json`) and a Markdown copy. They are generated from the daily crawl snapshots in git history with `npm run report:ecosystem -- --month YYYY-MM`. See [how reports are made](src/content/reports/README.md).

## Local development

Use Node.js 22, which matches CI.

```bash
npm ci
npm run dev
```

Run the same checks as CI before opening a PR.

```bash
npm run validate:cards && npm test && npm run build
```

`npm run build` generates the registry JSON and badges, type-checks and bundles the app, and pre-renders the static pages. Run `npm run build && npm run preview` to check the static card, category, stats, and guide pages locally. Run `npm run crawl` to refresh the local snapshot in `registry/crawled/`. The [deployment workflow](.github/workflows/deploy.yml) publishes the build to Cloudflare Workers Static Assets.
