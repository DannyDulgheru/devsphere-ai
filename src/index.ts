import {
  addReaction,
  adminPosts,
  adminRuns,
  countPublishedToday,
  createGenerationRun,
  ensureUniqueSlug,
  finishGenerationRun,
  getPostBySlug,
  getSetting,
  getSettings,
  incrementViews,
  insertPost,
  listPublishedPosts,
  listTags,
  recentTitles,
  setSetting,
  topPosts,
  updatePostStatus,
} from "./db";
import { generateArticle, generateCoverImage, moderateArticle, reviewArticle, reviseArticle } from "./ai";
import { renderAbout, renderArticle, renderHome, renderNotFound } from "./render";
import type { Env, PostStatus } from "./types";
import { clampInt, json, securityHeaders, sha256, timingSafeEqual } from "./utils";

function html(body: string, status = 200, cacheControl = "public, max-age=60, s-maxage=300"): Response {
  return new Response(body, {
    status,
    headers: {
      ...securityHeaders(),
      "cache-control": cacheControl,
    },
  });
}

function text(body: string, contentType: string, status = 200): Response {
  return new Response(body, {
    status,
    headers: {
      ...securityHeaders(contentType),
      "cache-control": "public, max-age=300, s-maxage=900",
    },
  });
}

function bearerToken(request: Request): string {
  const value = request.headers.get("authorization") ?? "";
  return value.startsWith("Bearer ") ? value.slice(7).trim() : "";
}

async function isAdmin(request: Request, env: Env): Promise<boolean> {
  if (!env.ADMIN_TOKEN) return false;
  const token = bearerToken(request);
  return token.length > 0 && timingSafeEqual(token, env.ADMIN_TOKEN);
}

async function requireAdmin(request: Request, env: Env): Promise<Response | null> {
  return (await isAdmin(request, env)) ? null : json({ error: "Unauthorized" }, 401, { "www-authenticate": "Bearer" });
}

function safeError(error: unknown): string {
  return error instanceof Error ? error.message.slice(0, 1000) : "Unknown error";
}

async function acquireGenerationLock(db: D1Database): Promise<boolean> {
  const until = new Date(Date.now() + 20 * 60 * 1000).toISOString();
  const result = await db
    .prepare(
      "UPDATE settings SET value = ?, updated_at = CURRENT_TIMESTAMP WHERE key = 'generation_lock_until' AND (value = '' OR datetime(value) < datetime('now'))",
    )
    .bind(until)
    .run();
  return Number(result.meta.changes ?? 0) > 0;
}

async function releaseGenerationLock(db: D1Database): Promise<void> {
  await setSetting(db, "generation_lock_until", "");
}

async function generateOnePost(env: Env, trigger: "cron" | "admin", topic?: string): Promise<{ runId: string; articleId?: number; status: string; score?: number }> {
  const runId = crypto.randomUUID();
  const locked = await acquireGenerationLock(env.DB);
  if (!locked) return { runId, status: "skipped: generation already running" };

  await createGenerationRun(env.DB, runId, trigger, topic);
  try {
    const settings = await getSettings(env.DB);
    const dailyLimit = clampInt(settings.daily_post_limit ?? null, 4, 1, 24);
    const publishedToday = await countPublishedToday(env.DB);
    if (trigger === "cron" && publishedToday >= dailyLimit) {
      await finishGenerationRun(env.DB, runId, "skipped", { error: `Daily post limit (${dailyLimit}) reached` });
      return { runId, status: "skipped: daily limit reached" };
    }

    const titles = await recentTitles(env.DB, 24);
    let article = await generateArticle(env, {
      recentTitles: titles,
      editorialFocus:
        settings.editorial_focus ??
        "software engineering, artificial intelligence, developer tools, cloud platforms, cybersecurity, open source, product engineering, technical design, and pragmatic infrastructure",
      topic,
    });
    article.slug = await ensureUniqueSlug(env.DB, article.slug);

    const moderation = await moderateArticle(env, article);
    if (moderation.flagged) {
      const articleId = await insertPost(env.DB, article, {
        status: "rejected",
        editorScore: 0,
        editorNotes: [`Moderation flagged: ${moderation.categories.join(", ")}`],
        runId,
        model: env.OPENAI_TEXT_MODEL,
      });
      await finishGenerationRun(env.DB, runId, "rejected", { articleId, editorScore: 0, error: "Moderation rejected article" });
      return { runId, articleId, status: "rejected", score: 0 };
    }

    const minimumScore = clampInt(env.MIN_EDITOR_SCORE, 82, 50, 100);
    let review = await reviewArticle(env, article);
    if (!review.publish || review.score < minimumScore) {
      article = await reviseArticle(env, article, review);
      article.slug = await ensureUniqueSlug(env.DB, article.slug);
      const secondModeration = await moderateArticle(env, article);
      if (secondModeration.flagged) {
        const articleId = await insertPost(env.DB, article, {
          status: "rejected",
          editorScore: 0,
          editorNotes: [`Moderation flagged after revision: ${secondModeration.categories.join(", ")}`],
          runId,
          model: env.OPENAI_TEXT_MODEL,
        });
        await finishGenerationRun(env.DB, runId, "rejected", { articleId, editorScore: 0, error: "Revised article failed moderation" });
        return { runId, articleId, status: "rejected", score: 0 };
      }
      review = await reviewArticle(env, article);
    }

    if (!review.publish || review.score < minimumScore) {
      const articleId = await insertPost(env.DB, article, {
        status: "rejected",
        editorScore: review.score,
        editorNotes: [review.summary, ...review.issues],
        runId,
        model: env.OPENAI_TEXT_MODEL,
      });
      await finishGenerationRun(env.DB, runId, "rejected", {
        articleId,
        editorScore: review.score,
        error: `Editorial score below threshold ${minimumScore}`,
      });
      return { runId, articleId, status: "rejected", score: review.score };
    }

    let coverKey: string | undefined;
    try {
      const image = await generateCoverImage(env, article.image_prompt);
      coverKey = `covers/${article.slug}-${Date.now()}.${image.extension}`;
      await env.MEDIA.put(coverKey, image.bytes, {
        httpMetadata: { contentType: image.contentType, cacheControl: "public, max-age=31536000, immutable" },
        customMetadata: { title: article.title, alt: article.image_alt },
      });
    } catch (error) {
      console.error("Cover generation failed", error);
    }

    const autoPublish = (settings.auto_publish ?? env.AUTO_PUBLISH ?? "true").toLowerCase() === "true";
    const status: PostStatus = autoPublish && coverKey ? "published" : "draft";
    const articleId = await insertPost(env.DB, article, {
      status,
      coverKey,
      editorScore: review.score,
      editorNotes: [review.summary, ...review.issues],
      runId,
      model: env.OPENAI_TEXT_MODEL,
    });

    await setSetting(env.DB, "last_generation_at", new Date().toISOString());
    await finishGenerationRun(env.DB, runId, status, {
      articleId,
      editorScore: review.score,
      error: coverKey ? undefined : "Cover generation failed; saved as draft",
    });
    return { runId, articleId, status, score: review.score };
  } catch (error) {
    const message = safeError(error);
    console.error("Generation pipeline failed", error);
    await finishGenerationRun(env.DB, runId, "failed", { error: message });
    throw error;
  } finally {
    await releaseGenerationLock(env.DB);
  }
}

async function shouldRunScheduledGeneration(env: Env): Promise<boolean> {
  const enabled = (await getSetting(env.DB, "generation_enabled", "true")).toLowerCase() === "true";
  if (!enabled) return false;
  const intervalHours = clampInt(await getSetting(env.DB, "post_interval_hours", "6"), 6, 1, 168);
  const last = await getSetting(env.DB, "last_generation_at", "");
  if (!last) return true;
  const lastTime = Date.parse(last);
  return !Number.isFinite(lastTime) || Date.now() - lastTime >= intervalHours * 60 * 60 * 1000;
}

async function renderFeedPage(request: Request, env: Env, tag?: string): Promise<Response> {
  const url = new URL(request.url);
  const page = clampInt(url.searchParams.get("page"), 1, 1, 10000);
  const query = url.pathname === "/search" ? (url.searchParams.get("q") ?? "").trim().slice(0, 100) : undefined;
  const [feed, tags, top] = await Promise.all([
    listPublishedPosts(env.DB, { page, pageSize: 12, tag, query }),
    listTags(env.DB),
    topPosts(env.DB, 6),
  ]);
  const heading = query ? `Search results for “${query}”` : tag ? `${tag} articles` : undefined;
  const description = query
    ? `Articles matching ${query}.`
    : tag
      ? `The latest ${tag} analysis, tutorials, guides, and engineering perspectives.`
      : undefined;
  return html(renderHome(env, { ...feed, tags, top, heading, description }));
}

async function routeApi(request: Request, env: Env, url: URL): Promise<Response> {
  if (url.pathname === "/api/tags" && request.method === "GET") return json({ tags: await listTags(env.DB) });

  const likeMatch = url.pathname.match(/^\/api\/posts\/(\d+)\/like$/);
  if (likeMatch && request.method === "POST") {
    const ip = request.headers.get("cf-connecting-ip") ?? request.headers.get("x-forwarded-for") ?? "unknown";
    const agent = request.headers.get("user-agent") ?? "unknown";
    const fingerprint = await sha256(`${ip}|${agent}|${likeMatch[1]}`);
    return json(await addReaction(env.DB, Number(likeMatch[1]), fingerprint));
  }

  if (url.pathname.startsWith("/api/admin/")) {
    const unauthorized = await requireAdmin(request, env);
    if (unauthorized) return unauthorized;

    if (url.pathname === "/api/admin/status" && request.method === "GET") {
      const [settings, posts, runs] = await Promise.all([getSettings(env.DB), adminPosts(env.DB), adminRuns(env.DB)]);
      return json({ settings, posts, runs });
    }

    if (url.pathname === "/api/admin/generate" && request.method === "POST") {
      const body = (await request.json().catch(() => ({}))) as { topic?: string };
      const result = await generateOnePost(env, "admin", body.topic?.trim().slice(0, 240) || undefined);
      return json(result, 201);
    }

    if (url.pathname === "/api/admin/settings" && request.method === "PUT") {
      const body = (await request.json()) as Record<string, unknown>;
      const allowed = new Set(["generation_enabled", "auto_publish", "post_interval_hours", "daily_post_limit", "editorial_focus"]);
      for (const [key, value] of Object.entries(body)) {
        if (!allowed.has(key)) continue;
        const normalized = typeof value === "string" ? value.trim().slice(0, 1000) : String(value);
        await setSetting(env.DB, key, normalized);
      }
      return json({ ok: true, settings: await getSettings(env.DB) });
    }

    const statusMatch = url.pathname.match(/^\/api\/admin\/posts\/(\d+)\/(publish|draft|reject)$/);
    if (statusMatch && request.method === "POST") {
      const statusMap: Record<string, PostStatus> = { publish: "published", draft: "draft", reject: "rejected" };
      await updatePostStatus(env.DB, Number(statusMatch[1]), statusMap[statusMatch[2]]);
      return json({ ok: true });
    }
  }

  return json({ error: "Not found" }, 404);
}

async function renderRss(env: Env): Promise<Response> {
  const feed = await listPublishedPosts(env.DB, { page: 1, pageSize: 30 });
  const xmlEscape = (value: string) => value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");
  const items = feed.posts
    .map(
      (post) => `<item><title>${xmlEscape(post.title)}</title><link>${xmlEscape(`${env.SITE_URL}/post/${post.slug}`)}</link><guid>${xmlEscape(`${env.SITE_URL}/post/${post.slug}`)}</guid><pubDate>${new Date(post.published_at ?? post.created_at).toUTCString()}</pubDate><description>${xmlEscape(post.excerpt)}</description></item>`,
    )
    .join("");
  return text(`<?xml version="1.0" encoding="UTF-8"?><rss version="2.0"><channel><title>${xmlEscape(env.SITE_NAME)}</title><link>${xmlEscape(env.SITE_URL)}</link><description>Technology, clearly explained.</description>${items}</channel></rss>`, "application/rss+xml; charset=utf-8");
}

export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(request.url);
    try {
      if (url.pathname.startsWith("/api/")) return routeApi(request, env, url);

      if (url.pathname.startsWith("/media/")) {
        const key = decodeURIComponent(url.pathname.slice("/media/".length));
        if (!key || key.includes("..")) return new Response("Not found", { status: 404 });
        const object = await env.MEDIA.get(key);
        if (!object) return new Response("Not found", { status: 404 });
        const headers = new Headers();
        object.writeHttpMetadata(headers);
        headers.set("etag", object.httpEtag);
        headers.set("cache-control", "public, max-age=31536000, immutable");
        return new Response(object.body, { headers });
      }

      if (url.pathname === "/") return renderFeedPage(request, env);
      if (url.pathname === "/search") return renderFeedPage(request, env);
      if (url.pathname.startsWith("/tag/")) return renderFeedPage(request, env, decodeURIComponent(url.pathname.slice(5)).slice(0, 80));
      if (url.pathname === "/about") return html(renderAbout(env));
      if (url.pathname === "/feed.xml") return renderRss(env);

      if (url.pathname.startsWith("/post/")) {
        const slug = decodeURIComponent(url.pathname.slice(6));
        const post = await getPostBySlug(env.DB, slug);
        if (!post) return html(renderNotFound(env), 404, "no-store");
        ctx.waitUntil(incrementViews(env.DB, post.id));
        const related = (await listPublishedPosts(env.DB, { page: 1, pageSize: 5, tag: post.category })).posts.filter((item) => item.id !== post.id);
        return html(renderArticle(env, post, related));
      }

      if (url.pathname === "/admin" || url.pathname === "/admin/") {
        const assetUrl = new URL("/admin.html", url.origin);
        return env.ASSETS.fetch(new Request(assetUrl, request));
      }

      const assetResponse = await env.ASSETS.fetch(request);
      if (assetResponse.status !== 404) return assetResponse;
      return html(renderNotFound(env), 404, "no-store");
    } catch (error) {
      console.error("Request failed", error);
      if (url.pathname.startsWith("/api/")) return json({ error: safeError(error) }, 500);
      return html(`<main class="center-page"><span class="error-code">500</span><h1>Something went wrong.</h1><p>The application could not complete this request.</p><a class="button" href="/">Return home</a></main>`, 500, "no-store");
    }
  },

  async scheduled(_event: ScheduledEvent, env: Env, ctx: ExecutionContext): Promise<void> {
    if (!(await shouldRunScheduledGeneration(env))) return;
    ctx.waitUntil(generateOnePost(env, "cron").then((result) => console.log("Scheduled generation complete", result)));
  },
};
