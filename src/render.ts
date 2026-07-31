import type { Env, PostRecord } from "./types";
import { escapeHtml, safeJsonParse } from "./utils";

function formatDate(value: string | null): string {
  if (!value) return "Draft";
  try {
    return new Intl.DateTimeFormat("en", { dateStyle: "medium" }).format(new Date(value));
  } catch {
    return value;
  }
}

function inlineMarkdown(value: string): string {
  let text = escapeHtml(value);
  text = text.replace(/`([^`]+)`/g, "<code>$1</code>");
  text = text.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
  text = text.replace(/\*([^*]+)\*/g, "<em>$1</em>");
  text = text.replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, '<a href="$2" target="_blank" rel="noopener noreferrer">$1</a>');
  return text;
}

export function renderMarkdown(markdown: string): string {
  const lines = markdown.replaceAll("\r\n", "\n").split("\n");
  const html: string[] = [];
  let inCode = false;
  let codeLanguage = "";
  let codeBuffer: string[] = [];
  let listType: "ul" | "ol" | null = null;

  const closeList = () => {
    if (listType) html.push(`</${listType}>`);
    listType = null;
  };

  for (const rawLine of lines) {
    const line = rawLine.trimEnd();
    if (line.startsWith("```")) {
      closeList();
      if (!inCode) {
        inCode = true;
        codeLanguage = line.slice(3).trim().replace(/[^a-zA-Z0-9_+-]/g, "");
        codeBuffer = [];
      } else {
        html.push(`<pre><code${codeLanguage ? ` data-language="${escapeHtml(codeLanguage)}"` : ""}>${escapeHtml(codeBuffer.join("\n"))}</code></pre>`);
        inCode = false;
        codeLanguage = "";
        codeBuffer = [];
      }
      continue;
    }
    if (inCode) {
      codeBuffer.push(rawLine);
      continue;
    }
    if (!line.trim()) {
      closeList();
      continue;
    }
    const heading = line.match(/^(#{2,4})\s+(.+)$/);
    if (heading) {
      closeList();
      const level = heading[1].length;
      const text = inlineMarkdown(heading[2]);
      const id = heading[2].toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
      html.push(`<h${level} id="${escapeHtml(id)}">${text}</h${level}>`);
      continue;
    }
    const unordered = line.match(/^[-*]\s+(.+)$/);
    if (unordered) {
      if (listType !== "ul") {
        closeList();
        listType = "ul";
        html.push("<ul>");
      }
      html.push(`<li>${inlineMarkdown(unordered[1])}</li>`);
      continue;
    }
    const ordered = line.match(/^\d+[.)]\s+(.+)$/);
    if (ordered) {
      if (listType !== "ol") {
        closeList();
        listType = "ol";
        html.push("<ol>");
      }
      html.push(`<li>${inlineMarkdown(ordered[1])}</li>`);
      continue;
    }
    closeList();
    if (line.startsWith("> ")) {
      html.push(`<blockquote>${inlineMarkdown(line.slice(2))}</blockquote>`);
    } else if (/^---+$/.test(line)) {
      html.push("<hr>");
    } else {
      html.push(`<p>${inlineMarkdown(line)}</p>`);
    }
  }
  closeList();
  if (inCode) html.push(`<pre><code>${escapeHtml(codeBuffer.join("\n"))}</code></pre>`);
  return html.join("\n");
}

function coverUrl(post: PostRecord): string {
  return post.cover_key ? `/media/${encodeURIComponent(post.cover_key)}` : "/cover-default.svg";
}

function tags(post: PostRecord): string[] {
  return safeJsonParse<string[]>(post.tags_json, []);
}

function postCard(post: PostRecord, featured = false): string {
  return `<article class="post-card${featured ? " post-card--featured" : ""}">
    <a class="post-card__cover" href="/post/${encodeURIComponent(post.slug)}" aria-label="Read ${escapeHtml(post.title)}">
      <img src="${coverUrl(post)}" alt="${escapeHtml(post.cover_alt || post.title)}" loading="lazy">
    </a>
    <div class="post-card__body">
      <div class="eyebrow">
        <span>${escapeHtml(post.content_type)}</span><span>•</span><span>${escapeHtml(post.difficulty)}</span><span>•</span><span>${post.reading_minutes} min</span>
      </div>
      <h2><a href="/post/${encodeURIComponent(post.slug)}">${escapeHtml(post.title)}</a></h2>
      <p>${escapeHtml(post.excerpt)}</p>
      <div class="tag-row">${tags(post).slice(0, 5).map((tag) => `<a href="/tag/${encodeURIComponent(tag)}">${escapeHtml(tag)}</a>`).join("")}</div>
      <div class="post-meta"><span>${formatDate(post.published_at)}</span><span>${post.views_count.toLocaleString("en")} views</span><span>${post.likes_count} likes</span></div>
    </div>
  </article>`;
}

function sidebar(top: PostRecord[], tagItems: Array<{ name: string; count: number }>): string {
  return `<aside class="sidebar">
    <section class="side-card">
      <div class="section-heading"><span>Trending</span><span class="pulse-dot"></span></div>
      <div class="trend-list">${top.map((post, index) => `<a href="/post/${encodeURIComponent(post.slug)}"><b>${String(index + 1).padStart(2, "0")}</b><span>${escapeHtml(post.title)}</span></a>`).join("")}</div>
    </section>
    <section class="side-card">
      <div class="section-heading"><span>Popular topics</span></div>
      <div class="topic-cloud">${tagItems.map((tag) => `<a href="/tag/${encodeURIComponent(tag.name)}">${escapeHtml(tag.name)} <small>${tag.count}</small></a>`).join("")}</div>
    </section>
    <section class="side-card side-card--accent">
      <span class="mini-label">Autonomous editorial</span>
      <h3>Research, review, then publish.</h3>
      <p>Every AI-generated article passes source checks, moderation, and a separate editorial scoring step.</p>
    </section>
  </aside>`;
}

function layout(env: Env, title: string, description: string, body: string, options: { canonical?: string; image?: string; noindex?: boolean } = {}): string {
  const canonical = options.canonical ?? env.SITE_URL;
  const image = options.image ?? `${env.SITE_URL}/cover-default.svg`;
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1">
  <title>${escapeHtml(title)}</title>
  <meta name="description" content="${escapeHtml(description)}">
  ${options.noindex ? '<meta name="robots" content="noindex,nofollow">' : '<meta name="robots" content="index,follow">'}
  <link rel="canonical" href="${escapeHtml(canonical)}">
  <meta property="og:type" content="website">
  <meta property="og:title" content="${escapeHtml(title)}">
  <meta property="og:description" content="${escapeHtml(description)}">
  <meta property="og:image" content="${escapeHtml(image)}">
  <meta property="og:url" content="${escapeHtml(canonical)}">
  <meta name="twitter:card" content="summary_large_image">
  <link rel="icon" href="/favicon.svg" type="image/svg+xml">
  <link rel="stylesheet" href="/styles.css">
  <script src="/app.js" defer></script>
</head>
<body>
  <header class="site-header">
    <div class="header-inner">
      <a class="brand" href="/"><span class="brand-mark">D</span><span>${escapeHtml(env.SITE_NAME)}</span><small>AI EDITORIAL</small></a>
      <nav class="main-nav" aria-label="Main navigation">
        <a href="/">Latest</a><a href="/tag/Artificial Intelligence">AI</a><a href="/tag/Software Engineering">Engineering</a><a href="/tag/Cloud">Cloud</a><a href="/tag/Security">Security</a>
      </nav>
      <div class="header-actions">
        <button class="icon-button" data-search-toggle aria-label="Search">⌕</button>
        <button class="icon-button" data-theme-toggle aria-label="Toggle theme">◐</button>
      </div>
    </div>
    <form class="search-bar" action="/search" method="get" data-search-bar hidden>
      <input name="q" type="search" placeholder="Search articles, technologies, and topics…" minlength="2" required>
      <button type="submit">Search</button>
    </form>
  </header>
  ${body}
  <footer class="site-footer"><div><a class="brand brand--footer" href="/"><span class="brand-mark">D</span><span>${escapeHtml(env.SITE_NAME)}</span></a><p>An independent English-language technology publication with an AI-assisted editorial workflow.</p></div><div><a href="/about">About</a><a href="/admin">Admin</a><a href="/feed.xml">RSS</a></div></footer>
</body>
</html>`;
}

export function renderHome(
  env: Env,
  data: { posts: PostRecord[]; top: PostRecord[]; tags: Array<{ name: string; count: number }>; total: number; page: number; pageSize: number; heading?: string; description?: string },
): string {
  const featured = data.page === 1 ? data.posts[0] : undefined;
  const rest = featured ? data.posts.slice(1) : data.posts;
  const pages = Math.max(1, Math.ceil(data.total / data.pageSize));
  const body = `<main class="page-shell">
    <section class="hero-strip">
      <div><span class="mini-label">Technology, clearly explained</span><h1>${escapeHtml(data.heading ?? "Ideas shaping how we build")}</h1><p>${escapeHtml(data.description ?? "Research-driven articles for developers, product teams, and technical leaders.")}</p></div>
      <div class="hero-orbit" aria-hidden="true"><span></span><span></span><span></span><b>AI</b></div>
    </section>
    <div class="content-grid">
      <section class="feed">
        <div class="feed-toolbar"><div><b>${data.total}</b> articles</div><div class="filter-pills"><a class="active" href="/">Latest</a><a href="/?sort=top">Top</a></div></div>
        ${featured ? postCard(featured, true) : ""}
        <div class="post-list">${rest.map((post) => postCard(post)).join("") || '<div class="empty-state"><h2>No articles yet</h2><p>Run the first AI generation from the admin panel.</p><a class="button" href="/admin">Open admin</a></div>'}</div>
        ${pages > 1 ? `<nav class="pagination">${data.page > 1 ? `<a href="?page=${data.page - 1}">← Newer</a>` : "<span></span>"}<span>Page ${data.page} of ${pages}</span>${data.page < pages ? `<a href="?page=${data.page + 1}">Older →</a>` : "<span></span>"}</nav>` : ""}
      </section>
      ${sidebar(data.top, data.tags)}
    </div>
  </main>`;
  return layout(env, `${env.SITE_NAME} — Technology, clearly explained`, "Research-driven technology articles for developers, product teams, and technical leaders.", body, { canonical: env.SITE_URL });
}

export function renderArticle(env: Env, post: PostRecord, related: PostRecord[]): string {
  const sourceUrls = safeJsonParse<string[]>(post.sources_json, []);
  const articleUrl = `${env.SITE_URL}/post/${post.slug}`;
  const imageUrl = post.cover_key ? `${env.SITE_URL}/media/${encodeURIComponent(post.cover_key)}` : `${env.SITE_URL}/cover-default.svg`;
  const body = `<main class="article-shell">
    <article class="article">
      <header class="article-header">
        <div class="eyebrow"><a href="/tag/${encodeURIComponent(post.category)}">${escapeHtml(post.category)}</a><span>•</span><span>${escapeHtml(post.content_type)}</span><span>•</span><span>${escapeHtml(post.difficulty)}</span></div>
        <h1>${escapeHtml(post.title)}</h1>
        <p class="article-deck">${escapeHtml(post.excerpt)}</p>
        <div class="article-byline"><div class="author-avatar">AI</div><div><b>${escapeHtml(env.SITE_NAME)} Editorial</b><span>${formatDate(post.published_at)} · ${post.reading_minutes} min read · ${post.views_count.toLocaleString("en")} views</span></div></div>
      </header>
      <figure class="article-cover"><img src="${coverUrl(post)}" alt="${escapeHtml(post.cover_alt || post.title)}"><figcaption>Original editorial artwork generated for this article.</figcaption></figure>
      <div class="article-layout">
        <aside class="article-rail"><button class="reaction-button" data-like-post="${post.id}"><span>▲</span><b data-like-count>${post.likes_count}</b></button><button class="share-button" data-share-url="${escapeHtml(articleUrl)}">Share</button></aside>
        <div class="article-content">${renderMarkdown(post.content_markdown)}
          ${sourceUrls.length ? `<section class="source-box"><h2>Editorial source record</h2><ol>${sourceUrls.map((url) => `<li><a href="${escapeHtml(url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(new URL(url).hostname.replace(/^www\./, ""))}</a></li>`).join("")}</ol><p>Sources are collected during research and checked again during editorial review.</p></section>` : ""}
          <div class="article-disclosure"><b>Editorial transparency</b><p>This article was produced with OpenAI models and published only after automated moderation and a separate editorial quality review. Human review is still recommended for high-stakes decisions.</p></div>
        </div>
      </div>
    </article>
    ${related.length ? `<section class="related"><div class="section-heading"><span>Continue reading</span></div><div class="related-grid">${related.slice(0, 3).map((item) => postCard(item)).join("")}</div></section>` : ""}
  </main>`;
  return layout(env, post.seo_title || post.title, post.seo_description || post.excerpt, body, { canonical: articleUrl, image: imageUrl });
}

export function renderNotFound(env: Env): string {
  return layout(env, `Page not found — ${env.SITE_NAME}`, "The requested page could not be found.", '<main class="center-page"><span class="error-code">404</span><h1>That page drifted out of orbit.</h1><p>Try the latest articles or search the publication.</p><a class="button" href="/">Back to latest</a></main>', { noindex: true });
}

export function renderAbout(env: Env): string {
  const body = `<main class="article-shell"><article class="article static-page"><header class="article-header"><span class="mini-label">About</span><h1>A technology publication built around an autonomous editorial pipeline.</h1><p class="article-deck">${escapeHtml(env.SITE_NAME)} combines web research, structured writing, moderation, editorial scoring, original imagery, and scheduled publishing.</p></header><div class="article-content"><h2>How publishing works</h2><ol><li>A scheduled Cloudflare Worker selects a topic and gathers current sources through the OpenAI Responses API.</li><li>A writing model creates a structured English article with source URLs, SEO metadata, tags, and an image brief.</li><li>OpenAI moderation checks the text for unsafe content.</li><li>A separate editorial pass evaluates factual support, source quality, originality, clarity, usefulness, and risk.</li><li>Failed drafts are revised once and reviewed again. Content below the configured threshold stays unpublished.</li><li>An original cover illustration is generated and stored in Cloudflare R2 before the article is saved to D1.</li></ol><h2>Important limitation</h2><p>Automated review reduces low-quality output but cannot guarantee perfect factual accuracy. Readers should verify critical technical, medical, legal, financial, or security-sensitive claims against primary sources.</p></div></article></main>`;
  return layout(env, `About — ${env.SITE_NAME}`, `How ${env.SITE_NAME} researches, reviews, illustrates, and publishes technology articles.`, body, { canonical: `${env.SITE_URL}/about` });
}
