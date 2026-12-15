// Site-wide SEO audit: finds pages from the XML sitemap (or the home page links), downloads each
// one (SSRF-safe) and reports problems across pages – duplicates, missing tags, noindex, errors.

import { parseDocument } from 'htmlparser2';
import { findAll, findOne, getAttributeValue, textContent } from 'domutils';
import { safeFetch, readLimited } from './safeFetch.js';
import { extractLinks } from './linkCheck.js';

const NON_HTML = /\.(jpe?g|png|gif|webp|avif|svg|ico|pdf|zip|rar|mp4|webm|mp3|css|js|json|xml|txt|docx?|xlsx?|pptx?)(\?|$)/i;
const hostKey = (u) => new URL(u).host.replace(/^www\./, '').toLowerCase();

async function getText(url, { signal, maxBytes = 3 * 1024 * 1024, timeoutMs = 15_000, accept = 'text/html,application/xhtml+xml' } = {}) {
  const started = Date.now();
  const r = await safeFetch(url, { signal, timeoutMs, maxRedirects: 5, headers: { accept } });
  let buf;
  try {
    buf = await readLimited(r.response, maxBytes);
  } catch (err) {
    if (err.code !== 'TOO_LARGE') throw err;
    buf = err.partial;
  }
  return { status: r.response.status, url: r.url, redirects: r.redirects, headers: r.response.headers, text: buf.toString('utf8'), ttfbMs: Math.round(r.timing.ttfbMs), ms: Date.now() - started };
}

const locs = (xml) => [...xml.matchAll(/<loc>\s*(?:<!\[CDATA\[)?\s*([^<\]\s]+)\s*(?:\]\]>)?\s*<\/loc>/gi)].map((m) => m[1].replace(/&amp;/g, '&'));

/** URLs from robots.txt sitemaps / common sitemap paths (follows sitemap indexes). */
export async function discoverFromSitemaps(startUrl, { signal, max = 50 } = {}) {
  const origin = new URL(startUrl).origin;
  const host = hostKey(startUrl);
  const tried = [];
  let robotsSitemaps = [];
  try {
    const robots = await getText(`${origin}/robots.txt`, { signal, maxBytes: 512 * 1024, timeoutMs: 10_000, accept: 'text/plain,*/*' });
    if (robots.status === 200) robotsSitemaps = [...robots.text.matchAll(/^\s*sitemap\s*:\s*(\S+)/gim)].map((m) => m[1]);
  } catch {
    /* no robots.txt */
  }
  const fallbacks = new Set([`${origin}/sitemap.xml`, `${origin}/sitemap_index.xml`, `${origin}/wp-sitemap.xml`]);
  const queue = [...new Set([...robotsSitemaps, ...fallbacks])];
  const urls = new Set();
  const found = [];
  let fetched = 0;
  while (queue.length && urls.size < max && fetched < 12) {
    const sm = queue.shift();
    if (tried.includes(sm) || (found.length && fallbacks.has(sm))) continue; // a sitemap was found – skip the guesses
    tried.push(sm);
    fetched += 1;
    let res;
    try {
      res = await getText(sm, { signal, maxBytes: 8 * 1024 * 1024, timeoutMs: 15_000, accept: 'application/xml,text/xml,*/*' });
    } catch {
      continue;
    }
    if (res.status !== 200 || !/<(urlset|sitemapindex)\b/i.test(res.text)) continue;
    found.push(sm);
    if (/<sitemapindex\b/i.test(res.text)) {
      // Page/post sitemaps first, image/video/tag/author sitemaps last.
      const children = locs(res.text).sort((a, b) => Number(/(image|video|tag|author|category|attachment)/i.test(a)) - Number(/(image|video|tag|author|category|attachment)/i.test(b)));
      queue.unshift(...children.slice(0, 10));
      continue;
    }
    for (const u of locs(res.text)) {
      try {
        if (hostKey(u) !== host || NON_HTML.test(u)) continue;
      } catch {
        continue;
      }
      urls.add(u);
      if (urls.size >= max) break;
    }
  }
  return { sitemaps: found, urls: [...urls] };
}

/** SEO facts of one HTML page. */
export function pageFacts(html, url) {
  const doc = parseDocument(html || '');
  const one = (fn) => findOne(fn, doc.children, true);
  const meta = (name) => {
    const el = one((e) => e.name === 'meta' && (getAttributeValue(e, 'name') || getAttributeValue(e, 'property') || '').toLowerCase() === name);
    return el ? (getAttributeValue(el, 'content') || '').trim() : null;
  };
  const titleEl = one((e) => e.name === 'title');
  const canonicalEl = one((e) => e.name === 'link' && /(^|\s)canonical(\s|$)/i.test(getAttributeValue(e, 'rel') || ''));
  const htmlEl = one((e) => e.name === 'html');
  const h1s = findAll((e) => e.name === 'h1', doc.children).map((e) => textContent(e).replace(/\s+/g, ' ').trim());
  const imgs = findAll((e) => e.name === 'img', doc.children);
  const bodyEl = one((e) => e.name === 'body');
  const parts = [];
  const walk = (n) => {
    if (n.type === 'text') parts.push(n.data);
    else if (n.children && !['script', 'style', 'noscript', 'svg', 'template'].includes(n.name)) n.children.forEach(walk);
  };
  if (bodyEl) walk(bodyEl);
  const bodyText = parts.join(' ');
  let canonical = canonicalEl ? getAttributeValue(canonicalEl, 'href') : null;
  try {
    canonical = canonical ? new URL(canonical, url).toString() : null;
  } catch {
    /* keep raw */
  }
  return {
    title: titleEl ? textContent(titleEl).replace(/\s+/g, ' ').trim() : null,
    description: meta('description'),
    robots: (meta('robots') || '').toLowerCase() || null,
    canonical,
    lang: htmlEl ? getAttributeValue(htmlEl, 'lang') || null : null,
    h1: h1s,
    ogImage: meta('og:image'),
    schema: /application\/ld\+json/i.test(html || ''),
    words: (bodyText.match(/[\p{L}\p{N}]+/gu) || []).length,
    imagesNoAlt: imgs.filter((e) => getAttributeValue(e, 'alt') === undefined).length,
    images: imgs.length,
  };
}

const same = (a, b) => {
  try {
    const x = new URL(a);
    const y = new URL(b);
    return x.host.replace(/^www\./, '') === y.host.replace(/^www\./, '') && x.pathname.replace(/\/$/, '') === y.pathname.replace(/\/$/, '') && x.search === y.search;
  } catch {
    return a === b;
  }
};

async function pool(items, n, fn) {
  const out = new Array(items.length);
  let i = 0;
  await Promise.all(
    Array.from({ length: Math.min(n, items.length) }, async () => {
      while (i < items.length) {
        const k = i;
        i += 1;
        out[k] = await fn(items[k], k);
      }
    }),
  );
  return out;
}

/** Turn page facts into grouped problems. */
export function auditIssues(pages) {
  const ok = pages.filter((p) => p.status === 200 && !p.error);
  const issues = [];
  const add = (key, severity, title, detail, list, extra = {}) => {
    if (list.length) issues.push({ key, severity, title: `${title} (${list.length})`, detail, pages: list.slice(0, 50).map((p) => p.url ?? p), ...extra });
  };
  const dupGroups = (field) => {
    const m = new Map();
    for (const p of ok) {
      const v = (p[field] || '').trim().toLowerCase();
      if (!v) continue;
      if (!m.has(v)) m.set(v, []);
      m.get(v).push(p);
    }
    return [...m.values()].filter((g) => g.length > 1);
  };

  add('error', 'fail', 'Pages returning an error', '4xx/5xx or not reachable. Fix the page or remove it from the sitemap and links; redirect old URLs with 301.', pages.filter((p) => p.error || p.status >= 400));
  add('redirected', 'warn', 'Sitemap URLs that redirect', 'List the final URL in the sitemap and internal links – every redirect costs a round trip and crawl budget.', ok.filter((p) => p.redirects > 0 && p.source === 'sitemap'));
  add('noindex', 'warn', 'noindex pages', 'These pages ask Google not to index them. If that is intended, remove them from the sitemap; if not, remove the noindex.', ok.filter((p) => /noindex/.test(p.robots || '') || /noindex/.test(p.xRobots || '')));
  add('canonical-other', 'warn', 'Canonical points to another URL', 'Google is told to index a different URL. Sitemaps should only list canonical URLs.', ok.filter((p) => p.canonical && !same(p.canonical, p.finalUrl)));
  add('no-canonical', 'info', 'Missing canonical tag', 'Add <link rel="canonical" href="…"> with the page’s own URL to prevent duplicates (tracking parameters, http/https, www).', ok.filter((p) => !p.canonical));
  add('no-title', 'fail', 'Missing <title>', 'Every page needs a unique title (about 30–60 characters) with its main keyword.', ok.filter((p) => !p.title));
  add('title-long', 'warn', 'Title longer than 60 characters', 'Google cuts long titles in search results – put the important words first.', ok.filter((p) => p.title && p.title.length > 60));
  add('title-short', 'warn', 'Title shorter than 15 characters', 'Very short titles waste the most important ranking signal – describe the page.', ok.filter((p) => p.title && p.title.length < 15));
  for (const g of dupGroups('title')) add('dup-title', 'fail', `Duplicate title “${g[0].title.slice(0, 70)}”`, 'Several pages share the same title, so Google cannot tell them apart. Write a unique title for each.', g);
  add('no-desc', 'warn', 'Missing meta description', 'Google then picks random text for the snippet. Write 70–160 characters that make people click.', ok.filter((p) => !p.description));
  add('desc-long', 'info', 'Meta description longer than 160 characters', 'It is cut off in results – keep the message in the first 150 characters.', ok.filter((p) => p.description && p.description.length > 160));
  for (const g of dupGroups('description')) add('dup-desc', 'warn', 'Duplicate meta description', 'Same description on several pages – make each unique.', g);
  add('no-h1', 'warn', 'Missing H1', 'Each page should have one H1 that says what the page is about.', ok.filter((p) => !p.h1.length));
  add('multi-h1', 'info', 'More than one H1', 'Use a single H1 and H2–H3 for sections.', ok.filter((p) => p.h1.length > 1));
  add('thin', 'info', 'Thin content (under 200 words in the HTML)', 'Little indexable text. If the text is rendered by JavaScript, Google may see even less. Add useful content.', ok.filter((p) => p.words < 200));
  add('no-lang', 'info', 'Missing lang attribute', 'Add <html lang="en"> (your language) – helps Google and screen readers.', ok.filter((p) => !p.lang));
  add('alt', 'info', 'Pages with images missing alt text', 'Add alt text that describes each image (empty alt="" only for decorative images).', ok.filter((p) => p.imagesNoAlt > 0), { total: ok.reduce((s, p) => s + p.imagesNoAlt, 0) });
  add('no-og', 'info', 'Missing og:image', 'Links shared on WhatsApp, Facebook and LinkedIn show no picture.', ok.filter((p) => !p.ogImage));
  add('slow', 'warn', 'Slow server response (over 1.5 s)', 'The server took long to answer. Use page caching / a CDN.', ok.filter((p) => p.ttfbMs > 1500));
  const order = { fail: 0, warn: 1, info: 2 };
  issues.sort((a, b) => order[a.severity] - order[b.severity] || b.pages.length - a.pages.length);
  return issues;
}

/**
 * @param {string} startUrl  page or home page of the site
 * @param {{ max?: number, signal?: AbortSignal, concurrency?: number }} opts
 */
export async function siteAudit(startUrl, { max = 50, signal, concurrency = 6 } = {}) {
  const started = Date.now();
  const home = new URL('/', startUrl).toString();
  const { sitemaps, urls: fromSitemap } = await discoverFromSitemaps(startUrl, { signal, max });
  let list = fromSitemap.map((url) => ({ url, source: 'sitemap' }));
  let source = 'sitemap';
  if (!list.length) {
    source = 'links';
    const page = await getText(home, { signal });
    const host = hostKey(home);
    const links = extractLinks(page.text, page.url)
      .filter((l) => l.type === 'link' && !l.invalid)
      .map((l) => l.url.split('#')[0])
      .filter((u) => {
        try {
          return hostKey(u) === host && !NON_HTML.test(u);
        } catch {
          return false;
        }
      });
    list = [...new Set([home, ...links])].slice(0, max).map((url) => ({ url, source: 'links' }));
  }
  if (!list.some((p) => same(p.url, startUrl))) list.unshift({ url: startUrl, source: 'start' });
  list = list.slice(0, max);

  const pages = await pool(list, concurrency, async (item) => {
    try {
      const r = await getText(item.url, { signal });
      const html = /html/i.test(r.headers.get('content-type') || 'text/html') ? r.text : '';
      return {
        url: item.url,
        source: item.source,
        status: r.status,
        finalUrl: r.url,
        redirects: r.redirects.length,
        ttfbMs: r.ttfbMs,
        xRobots: (r.headers.get('x-robots-tag') || '').toLowerCase() || null,
        ...pageFacts(html, r.url),
      };
    } catch (err) {
      return { url: item.url, source: item.source, status: 0, error: err.message, h1: [], words: 0, imagesNoAlt: 0 };
    }
  });

  return { source, sitemaps, checked: pages.length, durationMs: Date.now() - started, pages, issues: auditIssues(pages) };
}
