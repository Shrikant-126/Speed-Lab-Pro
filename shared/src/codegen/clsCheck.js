// CLS checker: finds elements in the page HTML that have no reserved space and will push content
// down when they load (images / video / iframes without width+height, ad slots, empty widget
// containers filled later by JavaScript) and builds the fixed HTML for each.

import { getAttributeValue } from 'domutils';
import { indexHtml, aboveFoldSet } from './cssOptimize.js';

const MEDIA = ['img', 'video', 'iframe', 'embed', 'object'];
const LATE_WIDGET = /(announcement|cookie|consent|gdpr|review|trustpilot|judge|yotpo|klaviyo|popup|newsletter|ad-?slot|ads?-container|banner-ad|instafeed|instagram-feed|recaptcha|chat-widget)/i;

const num = (v) => (v != null && /^\s*\d+(\.\d+)?\s*(px)?\s*$/.test(String(v)) ? Math.round(parseFloat(v)) : null);

export function openTag(el, overrides = {}) {
  const attrs = { ...el.attribs, ...overrides };
  const parts = Object.entries(attrs)
    .filter(([, v]) => v !== undefined && v !== null)
    .map(([k, v]) => (v === '' ? k : `${k}="${String(v).replace(/"/g, '&quot;')}"`));
  const s = `<${el.name}${parts.length ? ` ${parts.join(' ')}` : ''}>`;
  return s.length > 600 ? `${s.slice(0, 597)}…>` : s;
}

function styleHas(el, re) {
  return re.test(getAttributeValue(el, 'style') || '');
}

function insideTag(el, name) {
  for (let p = el.parent; p; p = p.parent) if (p.name === name) return true;
  return false;
}

/** Best URL to measure for an <img> (lazy-load plugins keep the real one in data-* attributes). */
export function realSrc(el, baseUrl) {
  const pick = ['data-src', 'data-lazy-src', 'data-original', 'data-srcset', 'src', 'srcset']
    .map((a) => getAttributeValue(el, a))
    .find((v) => v && !/^data:/i.test(v.trim()));
  if (!pick) return null;
  const first = pick.split(',')[0].trim().split(/\s+/)[0];
  try {
    const u = new URL(first, baseUrl);
    return /^https?:$/.test(u.protocol) ? u.toString() : null;
  } catch {
    return null;
  }
}

function embedRatio(src = '') {
  if (/youtube|youtu\.be|vimeo|wistia|loom|dailymotion/i.test(src)) return { w: 560, h: 315, ratio: '16 / 9', kind: 'Video embed' };
  if (/google\.[a-z.]+\/maps|maps\.google/i.test(src)) return { w: 600, h: 450, ratio: '4 / 3', kind: 'Map embed' };
  return { w: 600, h: 400, ratio: '3 / 2', kind: 'Embed' };
}

/**
 * @returns {{ items: Array, counts: object }}
 *  item: { kind, tag, src, snippet, aboveFold, lazy, needsSize, fix?, ratio?, note }
 */
export function findClsRisks(html, baseUrl) {
  const index = indexHtml(html);
  const fold = aboveFoldSet(index);
  const items = [];

  for (const tag of MEDIA) {
    for (const el of index.byTag.get(tag) || []) {
      if (insideTag(el, 'noscript') || insideTag(el, 'template')) continue;
      const w = num(getAttributeValue(el, 'width'));
      const h = num(getAttributeValue(el, 'height'));
      if (w && h) continue;
      if (styleHas(el, /aspect-ratio/i) || (styleHas(el, /(^|;)\s*width\s*:\s*\d/i) && styleHas(el, /(^|;)\s*height\s*:\s*\d/i))) continue;
      if (styleHas(el, /display\s*:\s*none|position\s*:\s*(absolute|fixed)/i)) continue;
      const type = (getAttributeValue(el, 'type') || '').toLowerCase();
      const cls = getAttributeValue(el, 'class') || '';
      if (/(^|\s)(absolute|fixed)(\s|$)/.test(cls)) continue; // out of the page flow – cannot push content
      if (tag === 'img') {
        const src = realSrc(el, baseUrl);
        if (!src) continue;
        if (/facebook\.com\/tr|google-analytics|doubleclick|bat\.bing|pixel|\/collect\?/i.test(src)) continue; // tracking pixels
        items.push({
          kind: 'Image without width/height',
          tag,
          src,
          snippet: openTag(el),
          aboveFold: fold.has(el),
          lazy: (getAttributeValue(el, 'loading') || '').toLowerCase() === 'lazy' || /lazy/i.test(getAttributeValue(el, 'class') || ''),
          needsSize: true,
          cssSized: /(^|\s)(size-\S+|h-\S+|aspect-\S+)/.test(cls),
          el,
        });
      } else if (tag === 'video') {
        const src = getAttributeValue(el, 'src') || (el.children || []).find((c) => c.name === 'source')?.attribs?.src || null;
        items.push({ kind: 'Video without width/height', tag, src: src ? new URL(src, baseUrl).toString() : null, snippet: openTag(el), aboveFold: fold.has(el), lazy: false, needsSize: false, el, ratio: '16 / 9' });
      } else {
        if (tag === 'object' && type && !/flash|video|pdf/.test(type)) continue;
        const src = getAttributeValue(el, 'src') || getAttributeValue(el, 'data-src') || getAttributeValue(el, 'data') || '';
        if (tag === 'iframe' && (!src || /recaptcha|googletagmanager|about:blank/i.test(src))) continue;
        const r = embedRatio(src);
        items.push({ kind: `${r.kind} without width/height`, tag, src: src || null, snippet: openTag(el), aboveFold: fold.has(el), lazy: (getAttributeValue(el, 'loading') || '') === 'lazy', needsSize: false, el, ratio: r.ratio, embed: r });
      }
    }
  }

  // Google AdSense / ad slots without reserved height.
  for (const el of index.byClass.get('adsbygoogle') || []) {
    if (styleHas(el, /min-height|height\s*:\s*\d/i)) continue;
    items.push({ kind: 'Ad slot without reserved height', tag: el.name, src: null, snippet: openTag(el), aboveFold: fold.has(el), lazy: false, needsSize: false, el, minHeight: 280 });
  }

  // Empty containers that apps/widgets fill after load (reviews, banners, cookie bars…).
  for (const el of index.all) {
    if (!['div', 'section', 'aside'].includes(el.name)) continue;
    const idc = `${getAttributeValue(el, 'id') || ''} ${getAttributeValue(el, 'class') || ''}`;
    if (!LATE_WIDGET.test(idc)) continue;
    const hasContent = (el.children || []).some((c) => (c.type === 'tag' && c.name !== 'script') || (c.type === 'text' && c.data.trim()));
    if (hasContent || styleHas(el, /min-height|height\s*:\s*\d|position\s*:\s*(fixed|absolute)|display\s*:\s*none/i)) continue;
    if (/cookie|consent|gdpr|popup|newsletter|chat/i.test(idc)) continue; // usually overlays, not in the flow
    items.push({ kind: 'Empty widget container (filled later by JavaScript)', tag: el.name, src: null, snippet: openTag(el), aboveFold: fold.has(el), lazy: false, needsSize: false, el, minHeight: 120 });
    if (items.length > 200) break;
  }

  // Above-the-fold first, then images.
  items.sort((a, b) => Number(b.aboveFold) - Number(a.aboveFold) || Number(!!a.cssSized) - Number(!!b.cssSized) || Number(b.tag === 'img') - Number(a.tag === 'img'));
  return { items, counts: { media: items.filter((i) => MEDIA.includes(i.tag)).length, total: items.length } };
}

/** Build the fixed opening tag and an explanation for one item (after sizes were measured). */
export function fixFor(item, size) {
  const el = item.el;
  if (item.tag === 'img') {
    if (!size?.width || !size?.height) {
      return { fixed: null, note: 'Could not read this image’s size – open it and copy its real width and height into the tag.' };
    }
    // Only width/height are added: the global CSS rule (img { max-width:100%; height:auto })
    // keeps it responsive without overriding classes that already size the image.
    const attrs = { ...el.attribs, width: String(size.width), height: String(size.height) };
    const unLazy = item.aboveFold && item.lazy && (getAttributeValue(el, 'loading') || '').toLowerCase() === 'lazy';
    if (unLazy) delete attrs.loading;
    return {
      fixed: openTag({ name: el.name, attribs: attrs }),
      note: `Real size ${size.width} × ${size.height}px – the browser now reserves the space before the image downloads.${unLazy ? ' It is on the first screen, so loading="lazy" was removed too.' : ''}${item.cssSized ? ' Its CSS classes may already set a size – width/height still give the browser the shape before CSS loads.' : ''}`,
    };
  }
  if (item.tag === 'video') {
    const style = getAttributeValue(el, 'style') || '';
    const w = size?.width || 1280;
    const h = size?.height || 720;
    return { fixed: openTag(el, { width: String(w), height: String(h), style: `${style ? `${style.replace(/;?\s*$/, ';')} ` : ''}width:100%;height:auto;aspect-ratio:${w} / ${h}` }), note: 'Width/height (or aspect-ratio) let the browser reserve the video area before it loads.' };
  }
  if (item.embed) {
    const style = getAttributeValue(el, 'style') || '';
    return {
      fixed: openTag(el, { width: String(item.embed.w), height: String(item.embed.h), style: `${style ? `${style.replace(/;?\s*$/, ';')} ` : ''}width:100%;height:auto;aspect-ratio:${item.ratio}` }),
      note: `Reserves a ${item.ratio.replace(/ /g, '')} box for the ${item.embed.kind.toLowerCase()}; change the ratio if your embed is shaped differently.`,
    };
  }
  const style = getAttributeValue(el, 'style') || '';
  return {
    fixed: openTag(el, { style: `${style ? `${style.replace(/;?\s*$/, ';')} ` : ''}min-height:${item.minHeight}px` }),
    note: `Reserve the space the content will need (${item.minHeight}px is a starting point – use the real height of the filled widget on mobile and desktop).`,
  };
}

/** Read width/height from the first bytes of PNG, GIF, JPEG, WebP or SVG files. */
export function imageSizeFromBuffer(buf) {
  if (!buf || buf.length < 24) return null;
  // PNG
  if (buf.readUInt32BE(0) === 0x89504e47) return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
  // GIF
  if (buf.toString('ascii', 0, 3) === 'GIF') return { width: buf.readUInt16LE(6), height: buf.readUInt16LE(8) };
  // WebP
  if (buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP') {
    const chunk = buf.toString('ascii', 12, 16);
    if (chunk === 'VP8 ') return { width: buf.readUInt16LE(26) & 0x3fff, height: buf.readUInt16LE(28) & 0x3fff };
    if (chunk === 'VP8L') {
      const b = buf.readUInt32LE(21);
      return { width: (b & 0x3fff) + 1, height: ((b >> 14) & 0x3fff) + 1 };
    }
    if (chunk === 'VP8X') return { width: 1 + buf.readUIntLE(24, 3), height: 1 + buf.readUIntLE(27, 3) };
  }
  // JPEG
  if (buf[0] === 0xff && buf[1] === 0xd8) {
    let o = 2;
    while (o + 9 < buf.length) {
      if (buf[o] !== 0xff) {
        o += 1;
        continue;
      }
      const marker = buf[o + 1];
      if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) return { width: buf.readUInt16BE(o + 7), height: buf.readUInt16BE(o + 5) };
      o += 2 + buf.readUInt16BE(o + 2);
    }
  }
  // SVG
  const head = buf.toString('utf8', 0, Math.min(buf.length, 4096));
  if (/<svg/i.test(head)) {
    const tag = head.match(/<svg[^>]*>/i)?.[0] || '';
    const w = num(tag.match(/\swidth=["']?([\d.]+)(px)?["'\s>]/i)?.[1]);
    const h = num(tag.match(/\sheight=["']?([\d.]+)(px)?["'\s>]/i)?.[1]);
    if (w && h) return { width: w, height: h };
    const vb = tag.match(/viewBox=["']\s*[\d.-]+[\s,]+[\d.-]+[\s,]+([\d.]+)[\s,]+([\d.]+)/i);
    if (vb) return { width: Math.round(+vb[1]), height: Math.round(+vb[2]) };
  }
  return null;
}
