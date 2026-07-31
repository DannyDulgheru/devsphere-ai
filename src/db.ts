import type { GeneratedArticle, GenerationRun, PostRecord, PostStatus } from "./types";
import { readingMinutes } from "./utils";

export async function getSetting(db: D1Database, key: string, fallback: string): Promise<string> {
  const row = await db.prepare("SELECT value FROM settings WHERE key = ?").bind(key).first<{ value: string }>();
  return row?.value ?? fallback;
}

export async function setSetting(db: D1Database, key: string, value: string): Promise<void> {
  await db
    .prepare(
      "INSERT INTO settings (key, value, updated_at) VALUES (?, ?, CURRENT_TIMESTAMP) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = CURRENT_TIMESTAMP",
    )
    .bind(key, value)
    .run();
}

export async function getSettings(db: D1Database): Promise<Record<string, string>> {
  const result = await db.prepare("SELECT key, value FROM settings ORDER BY key").all<{ key: string; value: string }>();
  return Object.fromEntries((result.results ?? []).map((row) => [row.key, row.value]));
}

export async function recentTitles(db: D1Database, limit = 20): Promise<string[]> {
  const result = await db
    .prepare("SELECT title FROM posts WHERE status IN ('draft', 'published') ORDER BY created_at DESC LIMIT ?")
    .bind(limit)
    .all<{ title: string }>();
  return (result.results ?? []).map((row) => row.title);
}

export async function countPublishedToday(db: D1Database): Promise<number> {
  const row = await db
    .prepare("SELECT COUNT(*) AS count FROM posts WHERE status = 'published' AND date(published_at) = date('now')")
    .first<{ count: number }>();
  return Number(row?.count ?? 0);
}

export async function createGenerationRun(db: D1Database, id: string, triggerSource: "cron" | "admin", topic?: string): Promise<void> {
  await db
    .prepare(
      "INSERT INTO generation_runs (id, status, trigger_source, topic, started_at) VALUES (?, 'running', ?, ?, CURRENT_TIMESTAMP)",
    )
    .bind(id, triggerSource, topic ?? null)
    .run();
}

export async function finishGenerationRun(
  db: D1Database,
  id: string,
  status: GenerationRun["status"],
  data: { articleId?: number; editorScore?: number; error?: string } = {},
): Promise<void> {
  await db
    .prepare(
      "UPDATE generation_runs SET status = ?, article_id = ?, editor_score = ?, error = ?, finished_at = CURRENT_TIMESTAMP WHERE id = ?",
    )
    .bind(status, data.articleId ?? null, data.editorScore ?? null, data.error ?? null, id)
    .run();
}

export async function insertPost(
  db: D1Database,
  article: GeneratedArticle,
  options: {
    status: PostStatus;
    coverKey?: string;
    editorScore: number;
    editorNotes: string[];
    runId: string;
    model: string;
  },
): Promise<number> {
  const publishedAt = options.status === "published" ? new Date().toISOString() : null;
  const result = await db
    .prepare(
      `INSERT INTO posts (
        slug, title, excerpt, content_markdown, category, tags_json, difficulty, content_type,
        reading_minutes, cover_key, cover_alt, sources_json, seo_title, seo_description,
        status, ai_model, editor_score, editor_notes_json, generation_run_id, published_at,
        created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)`,
    )
    .bind(
      article.slug,
      article.title,
      article.excerpt,
      article.content_markdown,
      article.category,
      JSON.stringify(article.tags),
      article.difficulty,
      article.content_type,
      readingMinutes(article.content_markdown),
      options.coverKey ?? null,
      article.image_alt,
      JSON.stringify(article.source_urls),
      article.seo_title,
      article.seo_description,
      options.status,
      options.model,
      options.editorScore,
      JSON.stringify(options.editorNotes),
      options.runId,
      publishedAt,
    )
    .run();

  return Number(result.meta.last_row_id);
}

export async function ensureUniqueSlug(db: D1Database, baseSlug: string): Promise<string> {
  let slug = baseSlug;
  for (let index = 2; index < 100; index += 1) {
    const exists = await db.prepare("SELECT id FROM posts WHERE slug = ?").bind(slug).first<{ id: number }>();
    if (!exists) return slug;
    slug = `${baseSlug}-${index}`;
  }
  return `${baseSlug}-${crypto.randomUUID().slice(0, 8)}`;
}

export async function listPublishedPosts(
  db: D1Database,
  options: { page?: number; pageSize?: number; tag?: string; query?: string } = {},
): Promise<{ posts: PostRecord[]; total: number; page: number; pageSize: number }> {
  const page = Math.max(1, options.page ?? 1);
  const pageSize = Math.min(30, Math.max(1, options.pageSize ?? 12));
  const offset = (page - 1) * pageSize;
  const where: string[] = ["status = 'published'"];
  const bindings: unknown[] = [];

  if (options.tag) {
    where.push("(category = ? OR tags_json LIKE ?)");
    const cleanTag = options.tag.replaceAll('"', "");
    bindings.push(cleanTag, `%\"${cleanTag}\"%`);
  }
  if (options.query) {
    where.push("(title LIKE ? OR excerpt LIKE ? OR content_markdown LIKE ?)");
    const query = `%${options.query}%`;
    bindings.push(query, query, query);
  }

  const whereSql = `WHERE ${where.join(" AND ")}`;
  const [rows, count] = await Promise.all([
    db
      .prepare(`SELECT * FROM posts ${whereSql} ORDER BY published_at DESC LIMIT ? OFFSET ?`)
      .bind(...bindings, pageSize, offset)
      .all<PostRecord>(),
    db
      .prepare(`SELECT COUNT(*) AS count FROM posts ${whereSql}`)
      .bind(...bindings)
      .first<{ count: number }>(),
  ]);

  return {
    posts: rows.results ?? [],
    total: Number(count?.count ?? 0),
    page,
    pageSize,
  };
}

export async function getPostBySlug(db: D1Database, slug: string, includeDraft = false): Promise<PostRecord | null> {
  const sql = includeDraft
    ? "SELECT * FROM posts WHERE slug = ? LIMIT 1"
    : "SELECT * FROM posts WHERE slug = ? AND status = 'published' LIMIT 1";
  return (await db.prepare(sql).bind(slug).first<PostRecord>()) ?? null;
}

export async function incrementViews(db: D1Database, postId: number): Promise<void> {
  await db.prepare("UPDATE posts SET views_count = views_count + 1 WHERE id = ?").bind(postId).run();
}

export async function addReaction(db: D1Database, postId: number, fingerprint: string): Promise<{ liked: boolean; count: number }> {
  try {
    await db
      .prepare("INSERT INTO reactions (post_id, fingerprint, created_at) VALUES (?, ?, CURRENT_TIMESTAMP)")
      .bind(postId, fingerprint)
      .run();
    await db.prepare("UPDATE posts SET likes_count = likes_count + 1 WHERE id = ?").bind(postId).run();
    const row = await db.prepare("SELECT likes_count FROM posts WHERE id = ?").bind(postId).first<{ likes_count: number }>();
    return { liked: true, count: Number(row?.likes_count ?? 0) };
  } catch {
    const row = await db.prepare("SELECT likes_count FROM posts WHERE id = ?").bind(postId).first<{ likes_count: number }>();
    return { liked: false, count: Number(row?.likes_count ?? 0) };
  }
}

export async function listTags(db: D1Database): Promise<Array<{ name: string; count: number }>> {
  const result = await db
    .prepare("SELECT tags_json FROM posts WHERE status = 'published' ORDER BY published_at DESC LIMIT 300")
    .all<{ tags_json: string }>();
  const counts = new Map<string, number>();
  for (const row of result.results ?? []) {
    try {
      const tags = JSON.parse(row.tags_json) as string[];
      for (const tag of tags) counts.set(tag, (counts.get(tag) ?? 0) + 1);
    } catch {
      // Ignore malformed legacy data.
    }
  }
  return [...counts.entries()]
    .map(([name, count]) => ({ name, count }))
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name))
    .slice(0, 30);
}

export async function topPosts(db: D1Database, limit = 6): Promise<PostRecord[]> {
  const result = await db
    .prepare(
      "SELECT * FROM posts WHERE status = 'published' ORDER BY (views_count + likes_count * 8) DESC, published_at DESC LIMIT ?",
    )
    .bind(limit)
    .all<PostRecord>();
  return result.results ?? [];
}

export async function adminPosts(db: D1Database, limit = 40): Promise<PostRecord[]> {
  const result = await db.prepare("SELECT * FROM posts ORDER BY created_at DESC LIMIT ?").bind(limit).all<PostRecord>();
  return result.results ?? [];
}

export async function adminRuns(db: D1Database, limit = 30): Promise<GenerationRun[]> {
  const result = await db
    .prepare("SELECT * FROM generation_runs ORDER BY started_at DESC LIMIT ?")
    .bind(limit)
    .all<GenerationRun>();
  return result.results ?? [];
}

export async function updatePostStatus(db: D1Database, id: number, status: PostStatus): Promise<void> {
  const publishedAt = status === "published" ? new Date().toISOString() : null;
  await db
    .prepare("UPDATE posts SET status = ?, published_at = COALESCE(published_at, ?), updated_at = CURRENT_TIMESTAMP WHERE id = ?")
    .bind(status, publishedAt, id)
    .run();
}
