import { useEffect, useLayoutEffect, useRef, type MouseEvent as ReactMouseEvent } from "react";
import { useNavigate } from "react-router-dom";
import type { BlogTocEntry } from "../../lib/blogApi";
import { isEmbedded } from "../../lib/embed";

/** Sticky table of contents (≥1100px); collapsible on mobile via <details>. */
export function Toc({ entries }: { entries: BlogTocEntry[] }) {
  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      const anchor = (e.target as HTMLElement).closest?.('a[href^="#"]');
      if (!anchor) return;
      const id = anchor.getAttribute("href")!.slice(1);
      const el = document.getElementById(id);
      if (el) {
        e.preventDefault();
        el.scrollIntoView({ behavior: "smooth", block: "start" });
        history.replaceState(null, "", `#${id}`);
      }
    };
    document.addEventListener("click", onClick);
    return () => document.removeEventListener("click", onClick);
  }, []);

  if (!entries || entries.length === 0) return null;
  const list = (
    <ol>
      {entries.map((t) => (
        <li key={t.anchor} data-level={t.level}>
          <a href={`#${t.anchor}`}>{t.text}</a>
        </li>
      ))}
    </ol>
  );
  // Embed mode: a single collapsed disclosure, no sticky sidebar.
  if (isEmbedded()) {
    return (
      <details className="blog-toc-mobile">
        <summary>On this page</summary>
        {list}
      </details>
    );
  }
  return (
    <>
      <aside className="blog-toc" aria-label="Table of contents">
        <p>On this page</p>
        {list}
      </aside>
      <details className="blog-toc-mobile">
        <summary>On this page</summary>
        {list}
      </details>
    </>
  );
}

/**
 * Renders backend-sanitized `bodyHtml`. No client-side markdown anywhere —
 * the HTML comes only from the API and is injected once.
 *
 * Body images are lazy and async-decoded. In embed mode, same-origin links route
 * through the SPA router (stay in-app and keep the session), and external links
 * are left to the app's WebView handling with `rel="noopener"`.
 */
export function ArticleBody({ html }: { html: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const navigate = useNavigate();
  const embedded = isEmbedded();

  useLayoutEffect(() => {
    const root = ref.current;
    if (!root) return;
    for (const img of root.querySelectorAll("img")) {
      if (!img.hasAttribute("loading")) img.loading = "lazy";
      if (!img.hasAttribute("decoding")) img.decoding = "async";
    }
    if (!embedded) return;
    for (const link of root.querySelectorAll<HTMLAnchorElement>("a[href]")) {
      const url = new URL(link.href, window.location.href);
      if (url.origin !== window.location.origin) {
        const rel = new Set(link.rel.split(/\s+/).filter(Boolean));
        rel.add("noopener");
        link.rel = [...rel].join(" ");
      }
    }
  }, [html, embedded]);

  const onClick = embedded
    ? (event: ReactMouseEvent<HTMLDivElement>) => {
        if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
        const link = (event.target as Element).closest?.("a[href]") as HTMLAnchorElement | null;
        if (!link || (link.target && link.target !== "_self") || link.hasAttribute("download")) return;
        const url = new URL(link.href, window.location.href);
        if (url.origin !== window.location.origin) return;
        // Same-page anchors keep the browser (or the TOC) behaviour.
        if (url.pathname === window.location.pathname && url.hash) return;
        event.preventDefault();
        navigate(`${url.pathname}${url.search}${url.hash}`);
      }
    : undefined;

  return <div ref={ref} className="blog-article" dangerouslySetInnerHTML={{ __html: html }} onClick={onClick} />;
}

/** Plain share links (no third-party scripts). Not rendered in embed mode. */
export function ShareLinks({ title, path }: { title: string; path: string }) {
  if (isEmbedded()) return null;
  const url = `https://shotnode.pro${path}`;
  const encoded = encodeURIComponent(url);
  const text = encodeURIComponent(title);
  return (
    <div className="blog-share">
      <span>Share</span>
      <a href={`https://twitter.com/intent/tweet?url=${encoded}&text=${text}`} target="_blank" rel="noreferrer">
        X
      </a>
      <a href={`https://www.linkedin.com/sharing/share-offsite/?url=${encoded}`} target="_blank" rel="noreferrer">
        LinkedIn
      </a>
      <a href={`https://wa.me/?text=${text}%20${encoded}`} target="_blank" rel="noreferrer">
        WhatsApp
      </a>
      <button
        type="button"
        onClick={() => {
          const done = (ok: boolean) => {
            const el = document.getElementById("blog-copy-link-status");
            if (el) el.textContent = ok ? "Link copied" : "Copy failed";
          };
          if (navigator.clipboard?.writeText) navigator.clipboard.writeText(url).then(() => done(true), () => done(false));
          else done(false);
        }}
      >
        Copy link
      </button>
      <span id="blog-copy-link-status" role="status" aria-live="polite" />
    </div>
  );
}
