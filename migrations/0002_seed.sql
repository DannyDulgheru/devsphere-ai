INSERT OR IGNORE INTO posts (
  slug, title, excerpt, content_markdown, category, tags_json, difficulty, content_type,
  reading_minutes, cover_key, cover_alt, sources_json, seo_title, seo_description,
  status, ai_model, editor_score, editor_notes_json, published_at, created_at, updated_at
) VALUES (
  'welcome-to-devsphere',
  'Welcome to DevSphere: An Autonomous Technology Publication',
  'A practical look at how this publication researches, reviews, illustrates, and schedules English-language technology articles with OpenAI and Cloudflare.',
  '## A publication designed as a system\n\nDevSphere is an English-language technology publication built around a transparent AI-assisted editorial workflow. The goal is not to publish the largest possible volume of content. The goal is to create a repeatable process that favors useful topics, credible sources, clear explanations, and visible quality controls.\n\n## What happens before an article appears\n\nEvery scheduled run begins with a topic selection step. The writing model is asked to avoid recent titles and to research the subject using current web sources. It returns a structured article package containing the headline, excerpt, body, tags, difficulty level, source URLs, search metadata, and an image brief.\n\nThe draft then passes through several gates:\n\n1. **Structural validation** checks that the article has enough detail, valid fields, and multiple source URLs.\n2. **Safety moderation** checks the title, excerpt, and full body.\n3. **Editorial review** uses a separate model pass to score factual support, source quality, originality, clarity, usefulness, and risk.\n4. **Revision** is attempted once when the first review does not meet the configured threshold.\n5. **Image generation** creates an original editorial cover that is stored separately from the article database.\n\nOnly a draft that passes the configured score and receives a cover image can be published automatically. Everything else remains visible in the admin panel as a draft, rejection, or failed generation run.\n\n## Why the infrastructure is intentionally small\n\nThe application uses Cloudflare Workers for request handling and scheduled jobs, D1 for publication data, and R2 for generated cover images. The public interface is server-rendered for fast first loads and search visibility, while the admin panel is a small static application that talks to protected API routes.\n\nThis architecture keeps the operational surface understandable. There is no always-on server, no separate queue for the first version, and no client-side framework required for the reading experience.\n\n## A note about accuracy\n\nAutomated review is a filter, not a guarantee. Technical facts can change, sources can be incomplete, and a model can still misunderstand a claim. The publication therefore stores source URLs and displays an editorial transparency notice on every generated article. High-stakes decisions should always be checked against primary documentation and qualified human expertise.\n\n## What comes next\n\nThe initial version focuses on dependable publishing: a modern feed, article pages, search, tags, reactions, RSS, generation controls, and a visible audit trail. Future versions can add human authors, accounts, comments, newsletters, richer analytics, topic queues, and manual source approval without replacing the core workflow.',
  'Platform',
  '["Artificial Intelligence","Cloudflare","OpenAI","Publishing","Architecture"]',
  'Easy',
  'Guide',
  5,
  NULL,
  'Abstract editorial illustration of an AI publishing system',
  '[]',
  'Welcome to DevSphere: Autonomous Technology Publishing',
  'How DevSphere uses OpenAI and Cloudflare to research, review, illustrate, and schedule technology articles.',
  'published',
  'seed',
  100,
  '["Seed article included with the repository"]',
  CURRENT_TIMESTAMP,
  CURRENT_TIMESTAMP,
  CURRENT_TIMESTAMP
);
