// Run with: npm test  (or: node --experimental-strip-types --test src/lib/embed.test.ts)
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import vm from "node:vm";
import { EMBED_STORAGE_KEY, isEmbedRequest, resolveEmbed } from "./embed.ts";

const APP_UA = "Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/124 Mobile Safari/537.36 ShotNodeApp/1.3.24";
const BROWSER_UA = "Mozilla/5.0 (Linux; Android 14) Chrome/124 Mobile Safari/537.36";

test("isEmbedRequest: embed=1 in the query or the ShotNodeApp user agent", () => {
  assert.equal(isEmbedRequest("?embed=1", BROWSER_UA), true);
  assert.equal(isEmbedRequest("?embed=1&utm_source=app", BROWSER_UA), true);
  assert.equal(isEmbedRequest("?utm_source=app&embed=1", BROWSER_UA), true);
  assert.equal(isEmbedRequest("", APP_UA), true);
  assert.equal(isEmbedRequest("?embed=0", BROWSER_UA), false);
  assert.equal(isEmbedRequest("?embed=10", BROWSER_UA), false);
  assert.equal(isEmbedRequest("?xembed=1", BROWSER_UA), false);
  assert.equal(isEmbedRequest("", BROWSER_UA), false);
});

test("resolveEmbed: a request embeds and persists; a stored flag keeps the session embedded", () => {
  assert.deepEqual(resolveEmbed({ search: "?embed=1", userAgent: BROWSER_UA, stored: null }), { embedded: true, persist: true });
  assert.deepEqual(resolveEmbed({ search: "", userAgent: APP_UA, stored: null }), { embedded: true, persist: true });
  // Internal navigation drops the query and keeps the user agent out of the picture for a browser.
  assert.deepEqual(resolveEmbed({ search: "", userAgent: BROWSER_UA, stored: "1" }), { embedded: true, persist: false });
  assert.deepEqual(resolveEmbed({ search: "", userAgent: BROWSER_UA, stored: null }), { embedded: false, persist: false });
  assert.deepEqual(resolveEmbed({ search: "", userAgent: BROWSER_UA, stored: "0" }), { embedded: false, persist: false });
});

/** Minimal fake window/document/navigator/sessionStorage for running the inline boot script. */
function runBootScript(search: string, userAgent: string, stored: string | null) {
  const html = readFileSync(new URL("../../index.html", import.meta.url), "utf8");
  const match = html.match(/<script id="shotnode-embed-boot">([\s\S]*?)<\/script>/);
  assert.ok(match, "index.html must contain the shotnode-embed-boot script");
  const attrs: Record<string, string> = {};
  const storage = new Map<string, string>();
  if (stored !== null) storage.set(EMBED_STORAGE_KEY, stored);
  const context = {
    location: { search },
    navigator: { userAgent },
    sessionStorage: {
      getItem: (key: string) => storage.get(key) ?? null,
      setItem: (key: string, value: string) => void storage.set(key, value),
    },
    document: {
      documentElement: { setAttribute: (name: string, value: string) => void (attrs[name] = value) },
      querySelector: () => null,
    },
  };
  vm.runInNewContext(match[1], context);
  return { embedAttr: attrs["data-embed"] ?? null, stored: storage.get(EMBED_STORAGE_KEY) ?? null };
}

test("index.html boot script agrees with resolveEmbed for every entry path", () => {
  const cases: { search: string; userAgent: string; stored: string | null }[] = [
    { search: "?embed=1&utm_source=app", userAgent: BROWSER_UA, stored: null },
    { search: "", userAgent: APP_UA, stored: null },
    { search: "", userAgent: BROWSER_UA, stored: "1" },
    { search: "", userAgent: BROWSER_UA, stored: null },
    { search: "?embed=0", userAgent: BROWSER_UA, stored: null },
    { search: "?embed=10", userAgent: BROWSER_UA, stored: "0" },
  ];
  for (const c of cases) {
    const expected = resolveEmbed(c);
    const actual = runBootScript(c.search, c.userAgent, c.stored);
    assert.equal(actual.embedAttr === "1", expected.embedded, JSON.stringify(c));
    assert.equal(actual.stored === "1", expected.embedded, `stored flag for ${JSON.stringify(c)}`);
  }
});
