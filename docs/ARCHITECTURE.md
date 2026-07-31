# Architecture

## Runtime

The application is a single Cloudflare Worker with static assets. Public HTML routes execute in the Worker and query D1, while CSS, JavaScript, SVG, and the admin shell are served from Workers Static Assets.

## Storage

- **D1:** posts, generation runs, settings, and anonymous reaction fingerprints
- **R2:** immutable generated cover images
- **Worker secrets:** OpenAI key and admin token

## Request paths

- `/` — latest feed
- `/post/:slug` — server-rendered article
- `/tag/:tag` — filtered feed
- `/search?q=` — full-text-like D1 search
- `/feed.xml` — RSS
- `/admin` — static admin application
- `/api/admin/*` — protected admin endpoints
- `/api/posts/:id/like` — anonymous idempotent reaction
- `/media/:key` — R2 object delivery

## Scheduled work

The Cron Trigger fires hourly. D1 settings decide whether enough time has passed since the previous generation. This makes the post interval editable without redeploying the Worker.

A D1 lock prevents overlapping editorial runs. The lock expires after 20 minutes to recover from interrupted executions.

## Quality gates

- Required structured JSON schema
- Minimum article length
- At least three valid HTTP(S) source URLs
- Recent-title deduplication prompt
- OpenAI moderation
- Independent editorial review
- Configurable minimum score
- One revision and second review
- Cover image required for automatic publication

## Security

- Bearer-token admin API
- SHA-256 timing-safe token comparison
- No admin secret embedded in public assets
- Session-only browser storage for the admin token
- HTML escaping and restricted Markdown rendering
- CSP, frame protection, MIME sniffing protection, and restrictive permissions policy
- R2 path traversal checks
- Hashed anonymous reaction fingerprint
