import type { EditorialReview, Env, GeneratedArticle } from "./types";
import { base64ToBytes, slugify } from "./utils";

const ARTICLE_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: [
    "title",
    "slug",
    "excerpt",
    "content_markdown",
    "category",
    "tags",
    "difficulty",
    "content_type",
    "source_urls",
    "image_prompt",
    "image_alt",
    "seo_title",
    "seo_description",
  ],
  properties: {
    title: { type: "string", minLength: 20, maxLength: 110 },
    slug: { type: "string", minLength: 5, maxLength: 100 },
    excerpt: { type: "string", minLength: 80, maxLength: 280 },
    content_markdown: { type: "string", minLength: 3500, maxLength: 18000 },
    category: { type: "string", minLength: 2, maxLength: 40 },
    tags: {
      type: "array",
      minItems: 3,
      maxItems: 7,
      items: { type: "string", minLength: 2, maxLength: 28 },
    },
    difficulty: { type: "string", enum: ["Easy", "Medium", "Hard"] },
    content_type: { type: "string", enum: ["Tutorial", "Analysis", "News", "Opinion", "Case Study", "Guide"] },
    source_urls: {
      type: "array",
      minItems: 3,
      maxItems: 8,
      items: { type: "string" },
    },
    image_prompt: { type: "string", minLength: 80, maxLength: 800 },
    image_alt: { type: "string", minLength: 20, maxLength: 180 },
    seo_title: { type: "string", minLength: 20, maxLength: 70 },
    seo_description: { type: "string", minLength: 80, maxLength: 170 },
  },
} as const;

const REVIEW_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["score", "publish", "summary", "issues", "revision_instructions"],
  properties: {
    score: { type: "integer", minimum: 0, maximum: 100 },
    publish: { type: "boolean" },
    summary: { type: "string", minLength: 20, maxLength: 600 },
    issues: { type: "array", maxItems: 12, items: { type: "string", maxLength: 240 } },
    revision_instructions: { type: "array", maxItems: 12, items: { type: "string", maxLength: 260 } },
  },
} as const;

interface OpenAIResponse {
  output_text?: string;
  output?: Array<{
    type?: string;
    content?: Array<{ type?: string; text?: string }>;
  }>;
  error?: { message?: string };
}

async function openAIRequest<T>(env: Env, path: string, body: unknown): Promise<T> {
  if (!env.OPENAI_API_KEY) throw new Error("OPENAI_API_KEY is not configured");
  const response = await fetch(`https://api.openai.com/v1${path}`, {
    method: "POST",
    headers: {
      authorization: `Bearer ${env.OPENAI_API_KEY}`,
      "content-type": "application/json",
    },
    body: JSON.stringify(body),
  });
  const data = (await response.json()) as T & { error?: { message?: string } };
  if (!response.ok) throw new Error(data.error?.message ?? `OpenAI request failed with ${response.status}`);
  return data;
}

function extractOutputText(response: OpenAIResponse): string {
  if (response.output_text) return response.output_text;
  for (const item of response.output ?? []) {
    for (const content of item.content ?? []) {
      if (content.type === "output_text" && content.text) return content.text;
    }
  }
  throw new Error("OpenAI response did not include output text");
}

function parseStructured<T>(response: OpenAIResponse): T {
  const text = extractOutputText(response);
  try {
    return JSON.parse(text) as T;
  } catch {
    throw new Error("OpenAI returned invalid structured JSON");
  }
}

function normalizeUrl(value: string): string | null {
  try {
    const url = new URL(value);
    if (url.protocol !== "https:" && url.protocol !== "http:") return null;
    url.hash = "";
    return url.toString();
  } catch {
    return null;
  }
}

function normalizeArticle(article: GeneratedArticle): GeneratedArticle {
  const sourceUrls = [...new Set(article.source_urls.map(normalizeUrl).filter((url): url is string => Boolean(url)))].slice(0, 8);
  const tags = [...new Set(article.tags.map((tag) => tag.trim().replace(/^#/, "")).filter(Boolean))].slice(0, 7);
  return {
    ...article,
    title: article.title.trim(),
    slug: slugify(article.slug || article.title),
    excerpt: article.excerpt.trim(),
    content_markdown: article.content_markdown.trim(),
    category: article.category.trim(),
    tags,
    source_urls: sourceUrls,
    image_prompt: `${article.image_prompt.trim()} No text, no logos, no watermarks, editorial technology illustration, landscape 3:2 composition.`,
    image_alt: article.image_alt.trim(),
    seo_title: article.seo_title.trim().slice(0, 70),
    seo_description: article.seo_description.trim().slice(0, 170),
  };
}

function wordCount(markdown: string): number {
  return markdown.replace(/[`#>*_\-[\]()]/g, " ").split(/\s+/).filter(Boolean).length;
}

export async function generateArticle(
  env: Env,
  options: { recentTitles: string[]; editorialFocus: string; topic?: string },
): Promise<GeneratedArticle> {
  const prompt = `You are the autonomous senior editor of an English-language technology publication called ${env.SITE_NAME}.
Create one original, useful, deeply researched article for software engineers, IT professionals, founders, product builders, or technical designers.

Editorial focus: ${options.editorialFocus}
${options.topic ? `Requested topic: ${options.topic}` : "Choose a timely topic using web research."}
Avoid topics too similar to these recent titles:\n${options.recentTitles.map((title) => `- ${title}`).join("\n") || "- none"}

Requirements:
- Use web search and rely on at least three credible, directly relevant sources.
- Prefer official documentation, original research, standards bodies, repositories, and respected technical publications.
- Do not invent facts, benchmarks, quotes, versions, dates, or URLs.
- Explain trade-offs and practical implications, not marketing hype.
- Write 1,200–2,000 words in polished English.
- Use Markdown with a strong introduction, descriptive H2/H3 headings, concise paragraphs, lists, examples, and a practical conclusion.
- Add a final section titled "Sources and further reading" containing Markdown links to every source URL.
- Do not mention that the article was generated by AI inside the article body.
- The cover image prompt must describe an original editorial illustration and must not request text or logos.
- Return only the required structured object.`;

  const response = await openAIRequest<OpenAIResponse>(env, "/responses", {
    model: env.OPENAI_TEXT_MODEL || "gpt-5-mini",
    store: false,
    tools: [{ type: "web_search" }],
    tool_choice: "auto",
    input: prompt,
    text: {
      format: {
        type: "json_schema",
        name: "technology_article",
        strict: true,
        schema: ARTICLE_SCHEMA,
      },
    },
  });

  const article = normalizeArticle(parseStructured<GeneratedArticle>(response));
  if (article.source_urls.length < 3) throw new Error("Article has fewer than three valid sources");
  if (wordCount(article.content_markdown) < 900) throw new Error("Article is too short for publication");
  return article;
}

export async function moderateArticle(env: Env, article: GeneratedArticle): Promise<{ flagged: boolean; categories: string[] }> {
  const response = await openAIRequest<{
    results?: Array<{ flagged?: boolean; categories?: Record<string, boolean> }>;
  }>(env, "/moderations", {
    model: "omni-moderation-latest",
    input: `${article.title}\n\n${article.excerpt}\n\n${article.content_markdown}`,
  });
  const result = response.results?.[0];
  const categories = Object.entries(result?.categories ?? {})
    .filter(([, flagged]) => flagged)
    .map(([name]) => name);
  return { flagged: Boolean(result?.flagged), categories };
}

export async function reviewArticle(env: Env, article: GeneratedArticle): Promise<EditorialReview> {
  const prompt = `Act as an exacting technical editor and fact-checking gatekeeper. Review this article before publication.
Score it from 0 to 100 and approve only when it is accurate, original, useful, coherent, readable, appropriately sourced, non-promotional, and safe.
Reject it if claims appear unsupported, sources are weak or mismatched, URLs look fabricated, the article is repetitive, or the content resembles generic AI filler.
A publishable article should normally score at least ${env.MIN_EDITOR_SCORE || "82"}.

ARTICLE JSON:\n${JSON.stringify(article)}`;

  const response = await openAIRequest<OpenAIResponse>(env, "/responses", {
    model: env.OPENAI_REVIEW_MODEL || env.OPENAI_TEXT_MODEL || "gpt-5-mini",
    store: false,
    tools: [{ type: "web_search" }],
    tool_choice: "auto",
    input: prompt,
    text: {
      format: {
        type: "json_schema",
        name: "editorial_review",
        strict: true,
        schema: REVIEW_SCHEMA,
      },
    },
  });
  return parseStructured<EditorialReview>(response);
}

export async function reviseArticle(
  env: Env,
  article: GeneratedArticle,
  review: EditorialReview,
): Promise<GeneratedArticle> {
  const prompt = `You are revising a technology article after a strict editorial review.
Address every issue, verify questionable claims with web search, remove unsupported material, improve specificity, and preserve only valid sources.
Return the complete revised article as the required structured object.

EDITOR REVIEW:\n${JSON.stringify(review)}\n\nORIGINAL ARTICLE:\n${JSON.stringify(article)}`;

  const response = await openAIRequest<OpenAIResponse>(env, "/responses", {
    model: env.OPENAI_TEXT_MODEL || "gpt-5-mini",
    store: false,
    tools: [{ type: "web_search" }],
    tool_choice: "auto",
    input: prompt,
    text: {
      format: {
        type: "json_schema",
        name: "revised_technology_article",
        strict: true,
        schema: ARTICLE_SCHEMA,
      },
    },
  });
  const revised = normalizeArticle(parseStructured<GeneratedArticle>(response));
  if (revised.source_urls.length < 3) throw new Error("Revised article has fewer than three valid sources");
  if (wordCount(revised.content_markdown) < 900) throw new Error("Revised article is too short");
  return revised;
}

export async function generateCoverImage(env: Env, prompt: string): Promise<{ bytes: Uint8Array; contentType: string; extension: string }> {
  const response = await openAIRequest<{
    data?: Array<{ b64_json?: string }>;
  }>(env, "/images/generations", {
    model: env.OPENAI_IMAGE_MODEL || "gpt-image-1-mini",
    prompt,
    size: "1536x1024",
    quality: "medium",
    output_format: "webp",
    n: 1,
  });
  const base64 = response.data?.[0]?.b64_json;
  if (!base64) throw new Error("OpenAI image generation returned no image data");
  return { bytes: base64ToBytes(base64), contentType: "image/webp", extension: "webp" };
}
