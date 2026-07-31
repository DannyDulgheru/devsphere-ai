# DevSphere AI

An English-language technology publication inspired by the information architecture of community sites such as Habr, with an original visual identity and an autonomous OpenAI-powered editorial workflow.

The repository is designed for Cloudflare's free tiers:

- **Cloudflare Workers + Static Assets** for the public website, APIs, and scheduled jobs
- **Cloudflare D1** for articles, settings, reactions, and generation audit logs
- **Cloudflare R2** for OpenAI-generated cover images
- **Cloudflare Cron Triggers** for periodic article generation
- **OpenAI Responses API** for web research, structured article generation, revision, and editorial review
- **OpenAI Moderation API** for safety checks
- **OpenAI Image API** for original cover illustrations

> Cloudflare hosting can remain inside the free allowances for a small publication. OpenAI API usage is billed separately and is not free.

## Product features

- Modern responsive technology feed
- Featured article and editorial cards
- Categories, tags, difficulty, article type, reading time, views, and reactions
- Search, tag pages, trending sidebar, RSS, SEO metadata, and social previews
- Server-rendered public pages for fast loading and indexing
- Protected admin dashboard
- Manual “generate now” control with an optional topic
- Configurable publishing interval and daily limit
- Automatic topic selection and duplicate-title avoidance
- Web research with multiple sources
- Structured English article generation
- OpenAI moderation
- Independent editorial score and publication threshold
- One automatic revision when a draft fails review
- OpenAI-generated cover image stored in R2
- Draft/rejected states and generation audit trail
- Automatic publishing only after all quality gates pass

## Editorial pipeline

1. A Cloudflare Cron Trigger runs hourly.
2. The Worker checks the configured publication interval, daily limit, and generation lock.
3. OpenAI researches a current technical topic and returns a structured article package.
4. The application validates length, source URLs, tags, and required fields.
5. OpenAI Moderation checks the complete article.
6. A separate OpenAI editorial pass scores source quality, factual support, usefulness, clarity, originality, and risk.
7. A failed article is revised once and reviewed again.
8. Approved content receives an original cover illustration through the OpenAI Image API.
9. The image is saved to R2 and the article is saved to D1.
10. The article is published automatically or retained as a draft, according to the admin setting.

## Local setup

```bash
npm install
cp .dev.vars.example .dev.vars
```

Add local secrets to `.dev.vars`:

```dotenv
OPENAI_API_KEY=sk-...
ADMIN_TOKEN=use-a-long-random-secret
```

Create and migrate a local D1 database:

```bash
npm run db:migrate:local
npm run dev
```

Open:

- Public site: `http://localhost:8787`
- Admin: `http://localhost:8787/admin`

## Cloudflare deployment

### 1. Install dependencies and authenticate

```bash
npm install
npx wrangler login
```

### 2. Create D1

```bash
npx wrangler d1 create devsphere-ai-db
```

Copy the returned `database_id` into `wrangler.jsonc`, replacing:

```text
REPLACE_WITH_D1_DATABASE_ID
```

Apply migrations:

```bash
npm run db:migrate:remote
```

### 3. Create R2 bucket

```bash
npx wrangler r2 bucket create devsphere-ai-media
```

### 4. Add secrets

```bash
npx wrangler secret put OPENAI_API_KEY
npx wrangler secret put ADMIN_TOKEN
```

Use a long random admin token, for example:

```bash
openssl rand -hex 32
```

### 5. Configure the public URL

Update `SITE_URL` in `wrangler.jsonc` after the first deployment. It should be the final `workers.dev` or custom-domain URL, without a trailing slash.

### 6. Deploy

```bash
npm run typecheck
npm run deploy
```

The Worker includes the static website, API, hourly Cron Trigger, D1 binding, and R2 binding.

## GitHub → Cloudflare automatic deployment

Two approaches are supported:

### Cloudflare dashboard Git integration

1. Open **Workers & Pages** in Cloudflare.
2. Choose **Create application** and import the GitHub repository.
3. Select the repository and deploy it as a Worker.
4. Configure the D1 and R2 bindings if Cloudflare does not import them automatically.
5. Add `OPENAI_API_KEY` and `ADMIN_TOKEN` as encrypted secrets.

### GitHub Actions

The included `.github/workflows/cloudflare.yml` deploys every push to `main`.

Add these GitHub repository secrets:

- `CLOUDFLARE_API_TOKEN`
- `CLOUDFLARE_ACCOUNT_ID`

The Cloudflare token needs permissions to edit Workers and access the configured D1/R2 resources.

## Admin controls

The `/admin` panel allows you to:

- Generate a post immediately
- Supply a specific topic or allow automatic selection
- Enable or disable scheduled generation
- Choose automatic publishing or draft-only mode
- Set the interval between posts
- Set the maximum posts per day
- Update the editorial focus
- Review generated posts and generation runs
- Publish, return to draft, or reject an article

The admin token is kept in browser `sessionStorage`, not permanently stored.

## Environment variables

| Variable | Type | Purpose |
|---|---|---|
| `OPENAI_API_KEY` | Secret | OpenAI API authentication |
| `ADMIN_TOKEN` | Secret | Protects admin API routes |
| `SITE_NAME` | Variable | Publication name |
| `SITE_URL` | Variable | Canonical public URL |
| `OPENAI_TEXT_MODEL` | Variable | Article and revision model |
| `OPENAI_REVIEW_MODEL` | Variable | Independent editorial reviewer |
| `OPENAI_IMAGE_MODEL` | Variable | Cover image model |
| `AUTO_PUBLISH` | Variable | Initial auto-publish fallback |
| `MIN_EDITOR_SCORE` | Variable | Minimum quality score, default 82 |

## Safety and quality notes

- Automated review reduces low-quality output but cannot guarantee factual accuracy.
- The site displays an AI editorial transparency notice on generated articles.
- Source URLs are stored with every post.
- High-stakes technical, security, medical, legal, or financial claims should receive human review.
- The implementation does not copy Habr code, branding, trademarks, or exact trade dress.

## Cost controls

The default configuration generates at most one article every six hours and no more than four published posts per day. Reduce these values in the admin panel to limit OpenAI spend.

Image generation is skipped for rejected drafts. If image generation fails, an approved article is saved as a draft instead of being auto-published.

## Repository structure

```text
src/
  ai.ts          OpenAI generation, moderation, review, revision, images
  db.ts          D1 queries and persistence
  index.ts       Worker routes, API, cron, publication orchestration
  render.ts      Server-rendered HTML and safe Markdown renderer
  types.ts       Shared types and bindings
  utils.ts       Validation, security, hashing, helpers
public/
  admin.html     Protected editorial dashboard shell
  admin.js       Admin dashboard behavior
  app.js         Public interactions
  styles.css     Original responsive design system
migrations/
  0001_init.sql  Database schema and settings
  0002_seed.sql  Initial welcome article
```

## License

MIT
