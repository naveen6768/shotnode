/**
 * Render-service unit + route tests (node:test, no network — stub fetch).
 * Run: npm run render:test
 */
import assert from "node:assert/strict";
import test from "node:test";
import { createHash } from "node:crypto";

import { loadConfig } from "./config.js";
import { createCache } from "./cache.js";
import { encodeIsland, escapeHtml, splitTemplate, stripStaticSeo } from "./html.js";
import {
  articleMarkup,
  cardMarkup,
  headTags,
  indexMarkup,
  islandScript,
  jsonLdBlogIndex,
  jsonLdBlogPosting,
  jsonLdBreadcrumb,
  ogUrl,
} from "./inject.js";
import { buildPage, playStoreUrl, rebaseXml, route } from "./server.js";
import { launchPosts } from "../../src/data/launchPosts.js";

const SHELL = `<!doctype html><html><head>
<meta charset="UTF-8" />
<title>ShotNode — AI Video Editor for Android</title>
<meta
  name="description"
  content="The app."
/>
<meta property="og:type" content="website" />
<meta property="og:title" content="ShotNode" />
<meta property="og:description" content="Desc." />
<meta name="twitter:card" content="summary_large_image" />
<meta name="twitter:title" content="ShotNode" />
<meta name="twitter:description" content="Desc." />
<meta property="og:site_name" content="ShotNode AI" />
</head><body><div id="root"></div><script src="/a.js"></script></body></html>`;

function parts() {
  const headEnd = SHELL.indexOf("</head>");
  const rootOpenEnd = SHELL.indexOf('<div id="root">') + '<div id="root">'.length;
  const rootCloseStart = SHELL.indexOf("</div>", rootOpenEnd);
  return { shell: SHELL, parts: { rootOpenEnd, rootCloseStart }, baseHead: stripStaticSeo(SHELL.slice(0, headEnd)) };
}

test("config rejects bad env", () => {
  assert.throws(() => loadConfig({ RENDER_PORT: "abc" }), /RENDER_PORT/);
  assert.throws(() => loadConfig({ BACKEND_ORIGIN: "ftp://x" }), /BACKEND_ORIGIN/);
  const c = loadConfig({});
  assert.equal(c.port, 3021);
  assert.equal(c.backendOrigin, "http://127.0.0.1:8091");
});

test("template markers fail fast", () => {
  assert.throws(() => splitTemplate("<html></html>"), /<\/head>/);
  assert.throws(() => splitTemplate("<head></head>"), /<title>/);
  assert.throws(() => splitTemplate("<head><title>t</title></head><body></body>"), /id="root"/);
  const p = splitTemplate(SHELL);
  assert.ok(p.rootOpenEnd > 0 && p.rootCloseStart >= p.rootOpenEnd);
});

test("escapeHtml + island encoding neutralize XSS", () => {
  assert.equal(escapeHtml('<script>"&'), "&lt;script&gt;&quot;&amp;");
  const evil = { title: '</script><script>alert(1)</script>', amp: "a&b", u2028: "\u2028" };
  const enc = encodeIsland(evil);
  assert.ok(!enc.includes("<") && !enc.includes(">") && !enc.includes("&"));
  assert.ok(enc.includes("\\u2028") || !enc.includes(" "));
  assert.deepEqual(JSON.parse(enc.replace(/\\u0026/g, "&").replace(/\\u003c/g, "<").replace(/\\u003e/g, ">")), {
    title: "</script><script>alert(1)</script>",
    amp: "a&b",
    u2028: " ",
  });
});

test("stripStaticSeo removes shell tags for replacement", () => {
  const head = stripStaticSeo(SHELL.slice(0, SHELL.indexOf("</head>")));
  assert.ok(!head.includes('name="description"'));
  assert.ok(!head.includes("og:title"));
  assert.ok(!head.includes("twitter:card"));
  assert.ok(!head.includes("og:site_name"));
});

test("cache honors TTL + LRU cap", () => {
  let now = 0;
  const c = createCache({ max: 2, ttlMs: 100, now: () => now });
  c.set("a", 1);
  c.set("b", 2);
  assert.equal(c.get("a"), 1);
  c.set("c", 3); // evicts b (a was refreshed)
  assert.equal(c.get("b"), null);
  assert.equal(c.get("c"), 3);
  now = 101;
  assert.equal(c.get("a"), null);
});

test("headTags escapes + embeds JSON-LD", () => {
  const out = headTags({
    title: 'A <b>title</b>',
    description: "d",
    canonical: "https://staging.shotnode.pro/blog/x",
    robots: "noindex,nofollow",
    og: { type: "article", tags: ["a"] },
    jsonLd: [{ "@type": "BlogPosting" }],
  });
  assert.ok(!out.includes("<title>")); // buildPage owns <title>
  assert.ok(out.includes('rel="canonical"'));
  assert.ok(out.includes('name="robots"'));
  assert.ok(out.includes("application/ld+json"));
  assert.ok(out.includes("article:tag"));
});

test("json-ld shapes carry required fields", () => {
  const post = {
    title: "T",
    seoDescription: null,
    excerpt: "E",
    ogImage: "https://staging.shotnode.pro/x.png",
    firstPublishedAt: "2026-10-22T00:00:00Z",
    updatedAt: null,
    author: { displayName: "Bot", kind: "agent" },
    category: { name: "Tutorials" },
    tags: [{ name: "ai" }],
  };
  const ld = jsonLdBlogPosting(post, "https://staging.shotnode.pro/blog/t");
  assert.equal(ld["@type"], "BlogPosting");
  assert.equal(ld.author["@type"], "Person");
  assert.equal(ld.publisher.name, "ShotNode");
  assert.equal(ld.mainEntityOfPage, "https://staging.shotnode.pro/blog/t");
  const bc = jsonLdBreadcrumb([{ name: "Blog", url: "https://staging.shotnode.pro/blog" }]);
  assert.equal(bc.itemListElement[0].position, 1);
  const idx = jsonLdBlogIndex([{ title: "T", url: "https://staging.shotnode.pro/blog/t" }], "https://staging.shotnode.pro/blog");
  assert.equal(idx["@type"], "Blog");
});

test("ogUrl handles ImageRef object, string, and missing", () => {
  const site = "https://staging.shotnode.pro";
  assert.equal(ogUrl({ ogImage: { ogSrc: "/api/v1/blog/media/m/og1200x630", src: "/x/w960" } }, site), `${site}/api/v1/blog/media/m/og1200x630`);
  assert.equal(ogUrl({ ogImage: { src: "/x/w960" } }, site), `${site}/x/w960`);
  assert.equal(ogUrl({ ogImage: "https://cdn.example.com/a.png" }, site), "https://cdn.example.com/a.png");
  assert.equal(ogUrl({ ogImage: null }, site), null);
  assert.equal(ogUrl({}, site), null);
});

test("island hash matches script bytes (CSP base64)", () => {
  const { script, hash } = islandScript("/blog/x", "post", { a: 1 });
  const inner = script.replace(/^<script>/, "").replace(/<\/script>$/, "");
  assert.equal(hash, createHash("sha256").update(inner, "utf8").digest("base64"));
  assert.ok(inner.includes("\\u003c") === false); // no raw < in this payload
  const { script: evil } = islandScript("/blog", "post", { t: "</script>" });
  assert.ok(!evil.slice(8, -9).includes("</script>"));
});

test("article/card markup escapes, embeds sanitized html once", () => {
  const post = {
    slug: "x",
    title: 'Hi <em>there</em>',
    dek: null,
    bodyHtml: "<h2>Real</h2><p>Body</p>",
    category: { slug: "tutorials", name: "Tutorials" },
    tags: [{ slug: "ai", name: "ai" }],
    author: { slug: "a", displayName: "Ann", kind: "organization" },
    coverImage: { src: "/api/v1/blog/media/m/w960", width: 1600, height: 900, alt: "Alt" },
    aiDisclosure: "AI-assisted",
    readingTimeMinutes: 3,
    firstPublishedAt: null,
    updatedAt: null,
  };
  const html = articleMarkup(post, "https://staging.shotnode.pro");
  assert.ok(html.includes("&lt;em&gt;")); // title escaped, no injected <em>
  assert.ok(html.includes("<h2>Real</h2>")); // backend html passes through once
  assert.ok(html.includes("AI-assisted"));
  const card = cardMarkup({ ...post, excerpt: "E <b>" }, "https://staging.shotnode.pro");
  assert.ok(card.includes("&lt;b&gt;"));
});

test("index markup renders hero + grid", () => {
  const items = [
    { id: "1", slug: "a", title: "A", excerpt: "EA", category: { slug: "t", name: "T" }, coverImage: null },
    { id: "2", slug: "b", title: "B", excerpt: "", category: null, coverImage: null },
  ];
  const html = indexMarkup(items, "https://staging.shotnode.pro");
  assert.ok(html.includes("/blog/a"));
  assert.ok(html.includes("blog-grid"));
});

test("route: index renders 200 with cache", async () => {
  const calls = [];
  const fetchImpl = async (url) => {
    calls.push(url);
    return { status: 200, json: async () => ({ items: [{ id: "1", slug: "a", title: "A", excerpt: "E", category: null, tags: [], author: null, agent: null, coverImage: null, readingTimeMinutes: 1, isFeatured: false, firstPublishedAt: null, updatedAt: null }], nextCursor: null }) };
  };
  const c = createCache();
  const p = parts();
  const r1 = await route({ path: "/blog", parts: p, backendOrigin: "http://b", siteOrigin: "https://staging.shotnode.pro", fetchImpl, cache: c });
  assert.equal(r1.status, 200);
  assert.ok(r1.body.includes("Stories for the"));
  assert.ok(r1.body.includes("__SHOTNODE_BLOG__"));
  assert.equal(calls.length, 1);
  const r2 = await route({ path: "/blog", parts: p, backendOrigin: "http://b", siteOrigin: "https://staging.shotnode.pro", fetchImpl, cache: c });
  assert.equal(r2.cacheHit, true);
  assert.equal(calls.length, 1);
});

test("route: unknown slug 404s with noindex shell", async () => {
  const fetchImpl = async () => ({ status: 404, json: async () => ({ error: { code: "BLOG_POST_NOT_FOUND" } }) });
  const cc = createCache;
  const rt = route;
  const r = await rt({ path: "/blog/nope", parts: parts(), backendOrigin: "http://b", siteOrigin: "https://staging.shotnode.pro", fetchImpl, cache: cc() });
  assert.equal(r.status, 404);
  assert.ok(r.body.includes("noindex"));
});

const LISTING = {
  publicId: "pub-123",
  listingKind: "PROJECT",
  title: "A <scene> & edit",
  shortDescription: "A short cinematic project",
  status: "ACTIVE",
  visibility: "PUBLIC",
  creator: { displayName: "Alex" },
  artifactSummary: { durationMs: 5200, aspectRatio: "9:16" },
  posterUrl: "https://media.example.test/poster?token=poster-signed-secret",
  previewUrl: "https://media.example.test/preview.mp4?sig=preview-secret",
};
const IPHONE_UA = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1";
const ANDROID_UA = "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Mobile Safari/537.36";

function renderListing(path, { userAgent = IPHONE_UA, listing = LISTING, fetchImpl } = {}) {
  return route({
    path,
    parts: parts(),
    backendOrigin: "http://backend",
    siteOrigin: "https://staging.shotnode.pro",
    userAgent,
    fetchImpl: fetchImpl ?? (async () => ({ status: 200, json: async () => listing })),
    cache: createCache(),
  });
}

/** Extract the inline redirect script: its JS target and the CSP hash of its exact bytes. */
function inlineRedirect(body) {
  const match = body.match(/<script>window\.location\.replace\((".*?")\);<\/script>/);
  assert.ok(match, "inline redirect script present");
  return {
    target: JSON.parse(match[1]),
    hash: createHash("sha256").update(`window.location.replace(${match[1]});`, "utf8").digest("base64"),
  };
}

test("route: human visit to a share link redirects to Play with the listing referrer", async () => {
  const result = await renderListing("/l/pub-123");
  assert.equal(result.status, 200);
  assert.equal(result.headers["cache-control"], "no-store");
  assert.ok(result.body.includes("<title>Opening in ShotNode</title>"));
  assert.ok(result.body.includes('name="robots" content="noindex,nofollow"'));
  assert.ok(!result.body.includes("A &lt;scene&gt;"), "humans get no listing content, only the redirect");

  const play = playStoreUrl("pub-123");
  assert.equal(
    play,
    "https://play.google.com/store/apps/details?id=com.shotnode.app&referrer=shotnode_listing%3Dpub-123%26utm_source%3Dshare%26utm_medium%3Dlisting_link%26utm_campaign%3Dproject_link",
  );
  assert.equal(new URL(play).searchParams.get("referrer"), "shotnode_listing=pub-123&utm_source=share&utm_medium=listing_link&utm_campaign=project_link");
  assert.ok(result.body.includes(`<meta http-equiv="refresh" content="0;url=${escapeHtml(play)}" />`));

  const redirect = inlineRedirect(result.body);
  assert.equal(redirect.target, play);
  assert.match(result.headers["content-security-policy"], new RegExp(`'sha256-${redirect.hash.replace(/[+/=]/g, "\\$&")}'`));
});

test("route: Android visits use the app intent with the Play URL as fallback", async () => {
  const result = await renderListing("/l/pub-123", { userAgent: ANDROID_UA });
  const play = playStoreUrl("pub-123");
  const intent = `intent://l/pub-123#Intent;scheme=shotnode;package=com.shotnode.app;S.browser_fallback_url=${encodeURIComponent(play)};end`;
  assert.ok(result.body.includes(`<meta http-equiv="refresh" content="0;url=${escapeHtml(intent)}" />`));
  assert.equal(inlineRedirect(result.body).target, intent);
});

test("route: link-preview crawlers get OG and Twitter metadata with no redirect", async () => {
  const bots = [
    "facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php)",
    "WhatsApp/2.23.20.0",
    "TelegramBot (like TwitterBot)",
    "Twitterbot/1.0",
    "Slackbot-LinkExpanding 1.0 (+https://api.slack.com/robots)",
    "LinkedInBot/1.0 (compatible; Mozilla/5.0; Apache-HttpClient +http://www.linkedin.com)",
    "Mozilla/5.0 (compatible; Discordbot/2.0; +https://discordapp.com)",
    "Applebot/0.1 (+http://www.apple.com/go/applebot)",
    "Mozilla/5.0 (Linux; Android 6.0.1; Nexus 5X Build/MMB29P) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120 Mobile Safari/537.36 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)",
    "Mozilla/5.0 (compatible; bingbot/2.0; +http://www.bing.com/bingbot.htm)",
  ];
  for (const userAgent of bots) {
    const result = await renderListing("/l/pub-123", { userAgent });
    assert.equal(result.status, 200, userAgent);
    assert.ok(result.body.includes('property="og:title" content="A &lt;scene&gt; &amp; edit · ShotNode"'), userAgent);
    assert.ok(result.body.includes('property="og:type" content="website"'), userAgent);
    assert.ok(result.body.includes('property="og:url" content="https://staging.shotnode.pro/l/pub-123"'), userAgent);
    assert.ok(result.body.includes('property="og:image" content="https://staging.shotnode.pro/l/pub-123/poster"'), userAgent);
    assert.ok(result.body.includes('name="twitter:card" content="summary_large_image"'), userAgent);
    assert.ok(!result.body.includes('http-equiv="refresh"'), userAgent);
    assert.ok(!result.body.includes("window.location.replace"), userAgent);
    assert.equal((result.headers["content-security-policy"].match(/'sha256-/g) ?? []).length, 1, userAgent);
    assert.ok(!result.body.includes("poster-signed-secret"), userAgent);
  }
});

test("route: malformed listing ids get a generic noindex page without a backend call", async () => {
  let calls = 0;
  const fetchImpl = async () => { calls += 1; throw new Error("must not request backend"); };
  const paths = [
    "/l/ab",
    "/l/bad%20id",
    "/l/%3Cscript%3Ealert%3C%2Fscript%3E",
    `/l/${"a".repeat(65)}`,
    "/l/bad%20id/poster",
  ];
  for (const path of paths) {
    for (const userAgent of [IPHONE_UA, "facebookexternalhit/1.1"]) {
      const result = await renderListing(path, { userAgent, fetchImpl });
      assert.equal(result.status, 404, path);
      assert.ok(result.body.includes('name="robots" content="noindex,nofollow"'), path);
      assert.ok(!result.body.includes("play.google.com"), path);
      assert.ok(!result.body.includes('http-equiv="refresh"'), path);
    }
  }
  assert.equal(calls, 0);
});

test("route: listing pages never expose video, preview media, or the removed playback endpoints", async () => {
  let calls = 0;
  const fetchImpl = async () => { calls += 1; return { status: 200, json: async () => LISTING }; };
  for (const userAgent of [IPHONE_UA, "Twitterbot/1.0"]) {
    const page = await renderListing("/l/pub-123", { userAgent, fetchImpl });
    assert.equal(page.status, 200);
    for (const forbidden of ["<video", "<source", "og:video", "video.other", "preview.mp4", "preview-secret", "project-preview-playback", "/preview"]) {
      assert.ok(!page.body.includes(forbidden), `${forbidden} must not appear (${userAgent})`);
    }
  }

  const media = await renderListing("/l/pub-123/preview", { fetchImpl });
  assert.equal(media.status, 404);

  const config = await renderListing("/__project-preview-config", { fetchImpl });
  assert.equal(config.status, 404);
  assert.ok(!config.body.includes('"enabled"'));

  assert.equal(calls, 1, "only the crawler render hits the backend; humans redirect without a lookup");
});

test("route: project poster resolves a fresh signed image URL and never caches it", async () => {
  let calls = 0;
  const result = await route({
    path: "/l/pub-123/poster",
    parts: parts(),
    backendOrigin: "http://backend",
    siteOrigin: "https://staging.shotnode.pro",
    fetchImpl: async () => ({
      status: 200,
      json: async () => ({
        publicId: "pub-123",
        listingKind: "PROJECT",
        visibility: "UNLISTED",
        posterUrl: `https://media.example.test/poster-${++calls}?sig=ephemeral`,
        previewUrl: "https://media.example.test/preview.mp4?sig=must-not-resolve",
      }),
    }),
    cache: createCache(),
  });
  assert.equal(result.status, 302);
  assert.equal(result.headers.location, "https://media.example.test/poster-1?sig=ephemeral");
  assert.equal(result.headers["cache-control"], "no-store");
  assert.equal(result.headers["referrer-policy"], "no-referrer");
});


test("route: private project share links give crawlers a noindex 404 and humans the Play redirect", async () => {
  const common = {
    path: "/l/private-id",
    parts: parts(),
    backendOrigin: "http://backend",
    siteOrigin: "https://staging.shotnode.pro",
    fetchImpl: async () => ({
      status: 200,
      json: async () => ({ listingKind: "PROJECT", visibility: "PRIVATE" }),
    }),
    cache: createCache(),
  };
  const crawler = await route({ ...common, userAgent: "facebookexternalhit/1.1" });
  assert.equal(crawler.status, 404);
  assert.ok(crawler.body.includes('name="robots" content="noindex,nofollow"'));
  assert.ok(!crawler.body.includes("play.google.com"));

  const human = await route({ ...common, userAgent: IPHONE_UA });
  assert.equal(human.status, 200);
  assert.ok(human.body.includes('http-equiv="refresh"'));
  assert.ok(human.body.includes("play.google.com"));
  assert.ok(!human.body.includes("PRIVATE"));
});

test("route: slug change 301s to canonical", async () => {
  const fetchImpl = async () => ({
    status: 200,
    json: async () => ({
      post: { id: "1", slug: "new-slug", title: "T", excerpt: "", dek: "", bodyHtml: "<p>x</p>", toc: [], category: null, tags: [], author: null, agent: null, coverImage: null, readingTimeMinutes: 1, isFeatured: false, firstPublishedAt: null, updatedAt: null, seoTitle: null, seoDescription: null, canonicalUrl: null, noindex: false, ogImage: null, aiDisclosure: null, reviewedAt: null },
      related: [],
    }),
  });
  const cc = createCache;
  const rt = route;
  const r = await rt({ path: "/blog/old-slug", parts: parts(), backendOrigin: "http://b", siteOrigin: "https://staging.shotnode.pro", fetchImpl, cache: cc() });
  assert.equal(r.status, 301);
  assert.equal(r.headers.location, "/blog/new-slug");
});

test("route: backend outage 503s posts, shells index", async () => {
  const fetchImpl = async () => {
    throw new Error("down");
  };
  const cc = createCache;
  const rt = route;
  const post = await rt({ path: "/blog/x", parts: parts(), backendOrigin: "http://b", siteOrigin: "https://staging.shotnode.pro", fetchImpl, cache: cc() });
  assert.equal(post.status, 503);
  assert.equal(post.headers["retry-after"], "30");
  const index = await rt({ path: "/blog", parts: parts(), backendOrigin: "http://b", siteOrigin: "https://staging.shotnode.pro", fetchImpl, cache: cc() });
  assert.equal(index.status, 200);
});

test("launch articles remain crawlable when the CMS is empty or unavailable", async () => {
  const fetchImpl = async () => { throw new Error("down"); };
  const params = { parts: parts(), backendOrigin: "http://b", siteOrigin: "https://shotnode.pro", fetchImpl, cache: createCache() };
  const index = await route({ ...params, path: "/blog" });
  const article = await route({ ...params, path: `/blog/${launchPosts[0].slug}` });
  const archive = await route({ ...params, path: "/blog/category/creator-guides" });
  const author = await route({ ...params, path: "/blog/author/shotnode-editorial" });
  const sitemap = await route({ ...params, path: "/sitemap-blog.xml" });
  const feed = await route({ ...params, path: "/blog/rss.xml" });
  for (const result of [index, article, archive, author, sitemap, feed]) assert.equal(result.status, 200);
  assert.ok(index.body.includes(launchPosts[0].title));
  assert.ok(article.body.includes("Start with one sentence"));
  assert.ok(article.body.includes('rel="canonical"'));
  assert.ok(archive.body.includes(launchPosts[1].title));
  assert.ok(author.body.includes("ShotNode Editorial"));
  assert.ok(sitemap.body.includes(`/blog/${launchPosts[2].slug}`));
  assert.ok(feed.body.includes(launchPosts[2].title));
});

test("a CMS article with a matching launch slug takes precedence", async () => {
  const replacement = { ...launchPosts[0], id: "cms-1", title: "CMS replacement", bodyHtml: "<p>Published in CMS.</p>" };
  const fetchImpl = async () => ({ status: 200, json: async () => ({ post: replacement, related: [] }) });
  const rendered = await route({ path: `/blog/${replacement.slug}`, parts: parts(), backendOrigin: "http://b", siteOrigin: "https://shotnode.pro", fetchImpl, cache: createCache() });
  assert.equal(rendered.status, 200);
  assert.ok(rendered.body.includes("CMS replacement"));
  assert.ok(rendered.body.includes("Published in CMS."));
  assert.ok(!rendered.body.includes(launchPosts[0].title));
});

test("route: healthz + feeds rebase staging origin", async () => {
  const cc = createCache;
  const rt = route;
  const h = await rt({ path: "/healthz", parts: parts(), backendOrigin: "http://b", siteOrigin: "https://staging.shotnode.pro", fetchImpl: async () => { throw new Error("unused"); }, cache: cc() });
  assert.equal(h.status, 200);
  const fetchImpl = async () => ({ status: 200, text: async () => `<urlset><url><loc>https://shotnode.pro/blog/a</loc></url></urlset>` });
  const f = await rt({ path: "/sitemap-blog.xml", parts: parts(), backendOrigin: "http://b", siteOrigin: "https://staging.shotnode.pro", fetchImpl, cache: cc() });
  assert.equal(f.status, 200);
  assert.ok(f.body.includes("https://staging.shotnode.pro/blog/a"));
  assert.ok(!f.body.includes("https://shotnode.pro/blog/a"));
  assert.equal(rebaseXml("<x>https://shotnode.pro/y</x>", "https://shotnode.pro"), "<x>https://shotnode.pro/y</x>");
});

test("buildPage assembles shell + CSP", async () => {
  const bp = buildPage;
  const p = parts();
  const { html, hash, headers } = bp({ ...p, title: "T", headExtra: "<meta X />\n", rootHtml: "<p>hi</p>", islandPath: "/blog", islandKind: "index", islandData: { a: 1 } });
  assert.ok(html.includes("<title>T</title>"));
  assert.ok(html.includes("<p>hi</p>"));
  assert.ok(html.includes("__SHOTNODE_BLOG__"));
  assert.ok((headers["content-security-policy"] ?? "").includes(`'sha256-${hash}'`));
});

test("embed boot script hash is allowed by the CSP and is stable across query strings", () => {
  const bootBody = "\n(function () { document.documentElement.setAttribute('data-embed', '1'); })();\n";
  const shell = SHELL.replace("</head>", `<script id="shotnode-embed-boot">${bootBody}</script>\n</head>`);
  const p = splitTemplate(shell);
  const baseHead = stripStaticSeo(shell.slice(0, shell.indexOf("</head>")));
  const expected = createHash("sha256").update(bootBody, "utf8").digest("base64");
  const out = buildPage({ shell, parts: p, baseHead, title: "T", headExtra: "", rootHtml: "", islandPath: "/blog", islandKind: "index", islandData: {} });
  assert.ok(out.html.includes(`<script id="shotnode-embed-boot">${bootBody}</script>`));
  assert.ok((out.headers["content-security-policy"]).includes(`'sha256-${expected}'`));
  // Embed mode is client-side only: the same route output is served for any query string.
  const again = buildPage({ shell, parts: p, baseHead, title: "T", headExtra: "", rootHtml: "", islandPath: "/blog", islandKind: "index", islandData: {} });
  assert.equal(again.html, out.html);
});
