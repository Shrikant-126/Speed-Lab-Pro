// Lazy loading audit: how many <img> are above / below the first screen (fold) for this device,
// and which of them use lazy loading (native loading="lazy" or a JS library such as lazysizes).
//
// Position of each image, best evidence first:
//   inspection – real browser measured the element (full scans)
//   lcp        – it is the LCP image (always on the first screen)
//   lighthouse – Lighthouse "offscreen images" audit (measured below the fold, not lazy)
//   priority   – Chrome raises images inside the viewport to High priority and leaves offscreen
//                images at Low (measured in the Lighthouse run for this device)
//   estimate   – otherwise: position in the HTML – one of the first images of the page (logo, hero:
//                2 on mobile, 4 on desktop) or inside the first ~15% of the page elements

import { parseDocument } from 'htmlparser2';
import { findAll, getAttributeValue } from 'domutils';
import { indexHtml, aboveFoldSet } from '../codegen/cssOptimize.js';

const LAZY_ATTRS = ['data-src', 'data-lazy-src', 'data-original', 'data-lazy', 'data-srcset', 'data-lazy-srcset'];
const LAZY_CLASS = /(^|\s)(lazyload|lazyloaded|lazy|lazy-load|js-lazy|b-lazy|lozad)(\s|$)/i;
const PLACEHOLDER = /^(data:|about:blank|#|$)|(blank|placeholder|spacer|pixel|transparent|lazy)[\w-]*\.(gif|png|svg)/i;

const pathKey = (u) => {
  try {
    const x = new URL(u);
    return `${x.host.replace(/^www\./, '')}${decodeURIComponent(x.pathname)}`.toLowerCase();
  } catch {
    return null;
  }
};
const abs = (u, base) => {
  try {
    return u ? new URL(u.trim(), base).toString() : null;
  } catch {
    return null;
  }
};
const firstSrcset = (v) => (v || '').split(',').map((s) => s.trim().split(/\s+/)[0]).filter(Boolean);

function insideNoscript(el) {
  for (let p = el.parent; p; p = p.parent) if (p.name === 'noscript') return true;
  return false;
}

/** <img> elements in the HTML with their lazy-loading setup. */
export function imagesFromHtml(html, baseUrl) {
  if (!html) return [];
  const doc = parseDocument(html);
  const imgs = findAll((el) => el.name === 'img' && !insideNoscript(el), doc.children);
  const out = [];
  for (const el of imgs) {
    const a = (k) => getAttributeValue(el, k);
    const w = Number(a('width'));
    const h = Number(a('height'));
    if ((w && w <= 2) || (h && h <= 2)) continue; // tracking pixels
    const src = a('src') || '';
    const libAttr = LAZY_ATTRS.find((k) => a(k));
    const lazyLib = !!libAttr || LAZY_CLASS.test(a('class') || '');
    const real = (libAttr && a(libAttr) && (PLACEHOLDER.test(src) || !src) ? firstSrcset(a(libAttr))[0] || a(libAttr) : null) || (PLACEHOLDER.test(src) ? null : src);
    const url = abs(real, baseUrl);
    const candidates = [url, ...firstSrcset(a('srcset')).map((s) => abs(s, baseUrl)), ...firstSrcset(a('data-srcset')).map((s) => abs(s, baseUrl))].filter(Boolean);
    out.push({
      el,
      url,
      candidates,
      loading: (a('loading') || '').toLowerCase() || null,
      lazyLib,
      fetchpriority: (a('fetchpriority') || '').toLowerCase() || null,
      alt: a('alt') ?? null,
    });
  }
  return out;
}

function offscreenSet(lhr) {
  const items = lhr?.audits?.['offscreen-images']?.details?.items || [];
  return new Map(items.filter((i) => i.url).map((i) => [pathKey(i.url), i.wastedBytes ?? i.totalBytes ?? null]));
}

/**
 * @returns {null | {
 *   source: 'measured'|'mixed'|'estimate', total, above, aboveLazy, below, belowLazy, belowNotLazy,
 *   belowNotLazyBytes, native, library, items: object[]
 * }}
 */
export function analyzeLazyLoading({ html, inspection, lhr, requests = [], finalUrl, strategy, lcpImageUrl }) {
  const imageReqs = requests.filter((r) => r.type === 'image');
  const reqByPath = new Map();
  for (const r of imageReqs) {
    const k = pathKey(r.url);
    if (k && !reqByPath.has(k)) reqByPath.set(k, r);
  }
  const lcpKey = lcpImageUrl ? pathKey(lcpImageUrl) : null;
  const offscreen = offscreenSet(lhr);

  let rows;
  if (inspection?.images?.length) {
    rows = inspection.images
      .filter((d) => (d.currentSrc || d.src) && !(d.currentSrc || d.src).startsWith('data:'))
      .map((d) => {
        const url = d.currentSrc || d.src;
        const attrs = d.attrs || {};
        const lazyLib = LAZY_ATTRS.some((k) => attrs[k]) || LAZY_CLASS.test(attrs.class || '');
        return { url, candidates: [url], loading: (attrs.loading || '').toLowerCase() || null, lazyLib, aboveFold: !!d.aboveFold, basis: 'inspection' };
      });
  } else {
    const found = imagesFromHtml(html, finalUrl);
    if (!found.length) return null;
    let fold = null;
    const foldOf = (el) => {
      if (!fold) fold = aboveFoldSet(indexHtml(html), { scale: strategy === 'desktop' ? 1 : 0.6 });
      return fold.has(el);
    };
    const firstN = strategy === 'desktop' ? 4 : 2;
    rows = found.map((img, index) => {
      const keys = img.candidates.map(pathKey).filter(Boolean);
      const req = keys.map((k) => reqByPath.get(k)).find(Boolean) || null;
      let aboveFold;
      let basis;
      if (lcpKey && keys.includes(lcpKey)) {
        aboveFold = true;
        basis = 'lcp';
      } else if (keys.some((k) => offscreen.has(k))) {
        aboveFold = false;
        basis = 'lighthouse';
      } else if (req && /^(VeryHigh|High)$/i.test(req.priority || '') && img.fetchpriority !== 'high') {
        aboveFold = true;
        basis = 'priority';
      } else if (req && /^(Low|VeryLow)$/i.test(req.priority || '')) {
        aboveFold = false;
        basis = 'priority';
      } else {
        aboveFold = index < firstN || foldOf(img.el);
        basis = 'estimate';
      }
      return { url: img.url || img.candidates[0] || null, candidates: img.candidates, loading: img.loading, lazyLib: img.lazyLib, aboveFold, basis, req };
    });
  }

  const items = rows.map((r) => {
    const keys = (r.candidates || []).map(pathKey).filter(Boolean);
    const req = r.req || keys.map((k) => reqByPath.get(k)).find(Boolean) || null;
    const lazy = r.loading === 'lazy' || r.lazyLib;
    const status = r.aboveFold ? (lazy ? 'lazy-above' : 'ok-eager') : lazy ? 'ok-lazy' : 'not-lazy';
    return {
      url: req?.url || r.url,
      aboveFold: r.aboveFold,
      basis: r.basis,
      loading: r.loading,
      lazyLib: !!r.lazyLib,
      lazy,
      loaded: !!req,
      bytes: req?.transferSize ?? null,
      priority: req?.priority || null,
      isLcp: !!(lcpKey && keys.includes(lcpKey)),
      status,
    };
  });

  const above = items.filter((i) => i.aboveFold);
  const below = items.filter((i) => !i.aboveFold);
  const belowNotLazy = below.filter((i) => !i.lazy);
  const measured = items.filter((i) => i.basis !== 'estimate').length;
  return {
    source: measured === items.length ? 'measured' : measured ? 'mixed' : 'estimate',
    total: items.length,
    above: above.length,
    aboveLazy: above.filter((i) => i.lazy).length,
    below: below.length,
    belowLazy: below.filter((i) => i.lazy).length,
    belowNotLazy: belowNotLazy.length,
    belowNotLazyLoaded: belowNotLazy.filter((i) => i.loaded).length,
    belowNotLazyBytes: belowNotLazy.reduce((s, i) => s + (i.bytes || 0), 0),
    native: items.filter((i) => i.loading === 'lazy').length,
    library: items.filter((i) => i.lazyLib && i.loading !== 'lazy').length,
    estimated: items.length - measured,
    items: items.slice(0, 150),
  };
}
