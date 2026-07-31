PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS posts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  slug TEXT NOT NULL UNIQUE,
  title TEXT NOT NULL,
  excerpt TEXT NOT NULL,
  content_markdown TEXT NOT NULL,
  category TEXT NOT NULL,
  tags_json TEXT NOT NULL DEFAULT '[]',
  difficulty TEXT NOT NULL DEFAULT 'Medium' CHECK (difficulty IN ('Easy', 'Medium', 'Hard')),
  content_type TEXT NOT NULL DEFAULT 'Analysis' CHECK (content_type IN ('Tutorial', 'Analysis', 'News', 'Opinion', 'Case Study', 'Guide')),
  reading_minutes INTEGER NOT NULL DEFAULT 1,
  cover_key TEXT,
  cover_alt TEXT,
  sources_json TEXT NOT NULL DEFAULT '[]',
  seo_title TEXT NOT NULL,
  seo_description TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'published', 'rejected')),
  ai_model TEXT,
  editor_score INTEGER NOT NULL DEFAULT 0,
  editor_notes_json TEXT NOT NULL DEFAULT '[]',
  generation_run_id TEXT,
  views_count INTEGER NOT NULL DEFAULT 0,
  likes_count INTEGER NOT NULL DEFAULT 0,
  published_at TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_posts_status_published ON posts(status, published_at DESC);
CREATE INDEX IF NOT EXISTS idx_posts_category ON posts(category, status);
CREATE INDEX IF NOT EXISTS idx_posts_generation_run ON posts(generation_run_id);

CREATE TABLE IF NOT EXISTS generation_runs (
  id TEXT PRIMARY KEY,
  status TEXT NOT NULL CHECK (status IN ('running', 'published', 'draft', 'rejected', 'failed', 'skipped')),
  trigger_source TEXT NOT NULL CHECK (trigger_source IN ('cron', 'admin')),
  topic TEXT,
  article_id INTEGER,
  editor_score INTEGER,
  error TEXT,
  started_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  finished_at TEXT,
  FOREIGN KEY(article_id) REFERENCES posts(id) ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS idx_generation_runs_started ON generation_runs(started_at DESC);

CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS reactions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  post_id INTEGER NOT NULL,
  fingerprint TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE(post_id, fingerprint),
  FOREIGN KEY(post_id) REFERENCES posts(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_reactions_post ON reactions(post_id);

INSERT OR IGNORE INTO settings (key, value) VALUES
  ('generation_enabled', 'true'),
  ('auto_publish', 'true'),
  ('post_interval_hours', '6'),
  ('daily_post_limit', '4'),
  ('last_generation_at', ''),
  ('generation_lock_until', ''),
  ('editorial_focus', 'software engineering, artificial intelligence, developer tools, cloud platforms, cybersecurity, open source, product engineering, technical design, and pragmatic infrastructure');
