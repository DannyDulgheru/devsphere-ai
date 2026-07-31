export interface Env {
  DB: D1Database;
  MEDIA: R2Bucket;
  ASSETS: Fetcher;
  OPENAI_API_KEY: string;
  ADMIN_TOKEN: string;
  SITE_NAME: string;
  SITE_URL: string;
  OPENAI_TEXT_MODEL: string;
  OPENAI_REVIEW_MODEL: string;
  OPENAI_IMAGE_MODEL: string;
  AUTO_PUBLISH: string;
  MIN_EDITOR_SCORE: string;
}

export type Difficulty = "Easy" | "Medium" | "Hard";
export type ContentType = "Tutorial" | "Analysis" | "News" | "Opinion" | "Case Study" | "Guide";
export type PostStatus = "draft" | "published" | "rejected";

export interface GeneratedArticle {
  title: string;
  slug: string;
  excerpt: string;
  content_markdown: string;
  category: string;
  tags: string[];
  difficulty: Difficulty;
  content_type: ContentType;
  source_urls: string[];
  image_prompt: string;
  image_alt: string;
  seo_title: string;
  seo_description: string;
}

export interface EditorialReview {
  score: number;
  publish: boolean;
  summary: string;
  issues: string[];
  revision_instructions: string[];
}

export interface PostRecord {
  id: number;
  slug: string;
  title: string;
  excerpt: string;
  content_markdown: string;
  category: string;
  tags_json: string;
  difficulty: Difficulty;
  content_type: ContentType;
  reading_minutes: number;
  cover_key: string | null;
  cover_alt: string | null;
  sources_json: string;
  seo_title: string;
  seo_description: string;
  status: PostStatus;
  editor_score: number;
  editor_notes_json: string;
  views_count: number;
  likes_count: number;
  published_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface GenerationRun {
  id: string;
  status: "running" | "published" | "draft" | "rejected" | "failed" | "skipped";
  trigger_source: "cron" | "admin";
  topic: string | null;
  article_id: number | null;
  editor_score: number | null;
  error: string | null;
  started_at: string;
  finished_at: string | null;
}
