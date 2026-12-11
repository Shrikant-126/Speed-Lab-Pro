// CSS optimizer: builds critical (above-the-fold) CSS and purged ("unused removed") stylesheets
// from a page's HTML and its stylesheets – no browser needed.
//
// How it decides:
// - Every CSS selector is matched against the page DOM (htmlparser2 + css-select).
// - Dynamic states (:hover, :focus, ::before …) are stripped before matching, so a rule like
//   `.btn:hover` is kept when `.btn` exists on the page.
// - Classes that JavaScript usually adds later (is-active, open, sticky, swiper-…) are on a
//   safelist and always kept, plus any words the user adds.
// - Selectors the matcher does not understand are kept (never break a page by guessing).
// - Critical CSS = rules that match an element in the first part of the page (header, nav,
//   hero…), approximated by document order because there is no layout engine here.

import { parseDocument } from 'htmlparser2';
import { compile } from 'css-select';
import { getAttributeValue } from 'domutils';
import { parse, walk, generate, clone } from 'css-tree';
import { minify } from 'csso';

// Pseudo-classes / pseudo-elements that depend on user interaction or rendering, not on the DOM.
const DYNAMIC_PSEUDO = new Set([
  'hover', 'focus', 'focus-visible', 'focus-within', 'active', 'visited', 'link', 'any-link', 'target',
  'checked', 'indeterminate', 'default', 'valid', 'invalid', 'in-range', 'out-of-range', 'required', 'optional',
  'placeholder-shown', 'autofill', '-webkit-autofill', 'user-invalid', 'user-valid', 'read-only', 'read-write',
  'enabled', 'disabled', 'fullscreen', 'modal', 'popover-open', 'open', 'closed', 'playing', 'paused',
  'hover-within', 'defined', 'state', 'host', 'host-context',
]);

// Class/id fragments that JavaScript commonly adds after load. Selectors containing them are kept.
export const DEFAULT_SAFELIST = [
  'active', 'open', 'opened', 'show', 'showing', 'shown', 'visible', 'hidden', 'hide', 'toggle', 'toggled',
  'sticky', 'stuck', 'scrolled', 'scrolling', 'fixed', 'expanded', 'collapsed', 'collapse', 'collapsing',
  'current', 'selected', 'checked', 'disabled', 'loading', 'loaded', 'lazyload', 'lazyloaded', 'lazyloading',
  'is-', 'has-', 'js-', 'no-js', 'menu', 'modal', 'popup', 'dropdown', 'overlay', 'drawer', 'offcanvas',
  'tooltip', 'popover', 'tab', 'accordion', 'slick', 'swiper', 'owl-', 'splide', 'glide', 'flickity', 'fancybox',
  'lightbox', 'animate', 'animated', 'fade', 'in-view', 'aos', 'wow', 'error', 'success', 'invalid', 'valid',
  'focus', 'hover', 'mobile', 'nav-', 'cart', 'search', 'cookie', 'consent', 'notice', 'alert', 'toast',
];

const MAX_SELECTORS_PER_RULE = 400;

/** Parse HTML once and build lookup indexes used for fast selector matching. */
export function indexHtml(html) {
  const doc = parseDocument(String(html || ''), { lowerCaseTags: true, lowerCaseAttributeNames: true });
  const all = [];
  const byClass = new Map();
  const byId = new Map();
  const byTag = new Map();
  let body = null;
  const push = (map, key, el) => {
    if (!map.has(key)) map.set(key, []);
    map.get(key).push(el);
  };
  const visit = (node) => {
    for (const child of node.children || []) {
      if (child.type !== 'tag' && child.type !== 'script' && child.type !== 'style') continue;
      if (child.type === 'tag') {
        all.push(child);
        push(byTag, child.name, child);
        if (child.name === 'body' && !body) body = child;
        const cls = getAttributeValue(child, 'class');
        if (cls) for (const c of cls.split(/\s+/)) if (c) push(byClass, c, child);
        const id = getAttributeValue(child, 'id');
        if (id) push(byId, id, child);
      }
      visit(child);
    }
  };
  visit(doc);
  const bodyCount = all.filter((el) => isInside(el, body)).length;
  return { doc, all, byClass, byId, byTag, body, bodyCount };
}

function isInside(el, ancestor) {
  if (!ancestor) return false;
  for (let p = el; p; p = p.parent) if (p === ancestor) return true;
  return false;
}

/**
 * Elements considered "above the fold": everything up to roughly the first screen of content
 * in document order, plus <header>/<nav> and every ancestor (html, body, wrappers).
 */
export function aboveFoldSet(index, { limit, scale = 1 } = {}) {
  const set = new Set();
  const bodyEls = index.all.filter((el) => isInside(el, index.body));
  const k = limit ?? Math.round(Math.min(350, Math.max(60, bodyEls.length * 0.15)) * scale);
  const addWithAncestors = (el) => {
    for (let p = el; p && p.type === 'tag'; p = p.parent) {
      if (set.has(p)) break;
      set.add(p);
    }
  };
  for (const el of index.all) if (!isInside(el, index.body)) set.add(el); // html, head…
  bodyEls.slice(0, k).forEach(addWithAncestors);
  // The site header / main menu near the top of the page is visible on the first screen even
  // when it is long in the HTML (only its first ~120 elements, mega-menu panels are hidden).
  const position = new Map(bodyEls.map((el, i) => [el, i]));
  for (const tag of ['header', 'nav']) {
    for (const h of index.byTag.get(tag) || []) {
      if ((position.get(h) ?? Infinity) > k * 2) continue;
      addWithAncestors(h);
      const queue = [...(h.children || [])];
      let added = 0;
      while (queue.length && added < 120) {
        const n = queue.shift();
        if (n.type === 'tag') {
          set.add(n);
          added += 1;
          queue.push(...(n.children || []));
        }
      }
    }
  }
  return set;
}

/** Remove dynamic pseudo-classes and pseudo-elements so the selector can be matched statically. */
function staticSelector(selectorNode) {
  const copy = clone(selectorNode);
  let pseudoElement = false;
  walk(copy, {
    visit: 'PseudoClassSelector',
    enter(node, item, list) {
      if (list && DYNAMIC_PSEUDO.has(node.name.toLowerCase())) list.remove(item);
      else if (list && node.name.startsWith('-')) list.remove(item);
    },
  });
  walk(copy, {
    visit: 'PseudoElementSelector',
    enter(node, item, list) {
      pseudoElement = true;
      if (list) list.remove(item);
    },
  });
  let text = generate(copy).trim();
  // A trailing combinator (e.g. "a > :hover" → "a >") would be invalid.
  text = text.replace(/[>+~]\s*$/, '').trim();
  if (!text) text = '*';
  return { text, pseudoElement };
}

/** Class names, id and tag of the right-most compound selector (used to pick candidates). */
function rightmostTokens(selectorNode) {
  const kids = selectorNode.children.toArray();
  let start = 0;
  kids.forEach((k, i) => {
    if (k.type === 'Combinator' || (k.type === 'WhiteSpace')) start = i + 1;
  });
  const tokens = { classes: [], id: null, tag: null };
  for (const k of kids.slice(start)) {
    if (k.type === 'ClassSelector') tokens.classes.push(k.name);
    else if (k.type === 'IdSelector') tokens.id = k.name;
    else if (k.type === 'TypeSelector' && k.name !== '*' && !k.name.includes('|')) tokens.tag = k.name.toLowerCase();
  }
  return tokens;
}

function selectorNames(selectorNode) {
  const names = [];
  walk(selectorNode, {
    enter(node) {
      if (node.type === 'ClassSelector' || node.type === 'IdSelector') names.push(node.name.toLowerCase());
    },
  });
  return names;
}

function makeSafelist(extra = []) {
  const words = [...DEFAULT_SAFELIST, ...extra.map((w) => String(w).trim().toLowerCase()).filter(Boolean)];
  return (names) => names.some((n) => words.some((w) => (w.endsWith('-') ? n.startsWith(w) || n.includes(`-${w}`) : n === w || n.startsWith(`${w}-`) || n.endsWith(`-${w}`) || n.includes(`-${w}-`) || n.startsWith(`${w}_`) || n.includes(`--${w}`))));
}

/**
 * Build a matcher: matches(selectorNode, scope) → true when the selector matches an element
 * of at least one indexed page (scope 'all') or of the above-the-fold set (scope 'fold').
 */
function makeMatcher(indexes, foldSets, safelisted) {
  const cache = new Map();
  return (selectorNode, scope) => {
    const raw = generate(selectorNode);
    const key = `${scope}|${raw}`;
    if (cache.has(key)) return cache.get(key);
    let result;
    const names = selectorNames(selectorNode);
    if (scope === 'all' && safelisted(names)) result = true;
    else {
      const { text } = staticSelector(selectorNode);
      if (text === '*' || /^(html|:root|body|\*)$/i.test(text)) result = true;
      else {
        let fn;
        try {
          fn = compile(text);
        } catch {
          fn = null;
        }
        if (!fn) result = true; // unknown syntax → keep
        else {
          const tokens = rightmostTokens(selectorNode);
          result = indexes.some((idx, i) => {
            let candidates;
            if (tokens.id) candidates = idx.byId.get(tokens.id) || [];
            else if (tokens.classes.length) {
              const lists = tokens.classes.map((c) => idx.byClass.get(c) || []);
              candidates = lists.reduce((a, b) => (a.length <= b.length ? a : b));
            } else if (tokens.tag) candidates = idx.byTag.get(tokens.tag) || [];
            else candidates = idx.all;
            const fold = scope === 'fold' ? foldSets[i] : null;
            for (const el of candidates) {
              if (fold && !fold.has(el)) continue;
              try {
                if (fn(el)) return true;
              } catch {
                return true;
              }
            }
            return false;
          });
        }
      }
    }
    cache.set(key, result);
    return result;
  };
}

/** Rewrite relative url(...) values to absolute ones (needed when CSS is inlined into the HTML). */
function absolutizeUrls(ast, baseUrl) {
  if (!baseUrl) return;
  walk(ast, {
    visit: 'Url',
    enter(node) {
      const v = typeof node.value === 'string' ? node.value : node.value?.value;
      if (!v || /^(data:|https?:|\/\/|#)/i.test(v)) return;
      try {
        const abs = new URL(v, baseUrl).toString();
        if (typeof node.value === 'string') node.value = abs;
        else node.value.value = abs;
      } catch {
        /* leave as is */
      }
    },
  });
}

/** Record font families and animation names used by declarations in a block. */
function collectUsage(block, used) {
  walk(block, {
    visit: 'Declaration',
    enter(decl) {
      const prop = decl.property.toLowerCase();
      if (!/^(font|font-family|animation|animation-name)$/.test(prop)) return;
      noteUsage(prop, generate(decl.value), used);
    },
  });
}

function noteUsage(prop, value, used) {
  const addAll = (list, set) => list.split(',').forEach((f) => {
    const n = f.replace(/["']/g, '').trim().toLowerCase();
    if (n) set.add(n);
  });
  if (/var\(/i.test(value)) (prop.startsWith('font') ? used.fonts : used.animations).add('*');
  if (prop === 'font-family') addAll(value, used.fonts);
  else if (prop === 'font') {
    const m = value.match(/[\d.](?:px|em|rem|%|pt|vw|vh|ch|ex)?(?:\s*\/\s*[\d.]+[a-z%]*)?\s+(.+)$/i);
    if (m) addAll(m[1], used.fonts);
  } else value.split(/[\s,]+/).forEach((a) => used.animations.add(a.toLowerCase()));
}

/** Font families / animations used in the page's own <style> tags and style="" attributes. */
function htmlUsage(html, used) {
  for (const m of String(html || '').matchAll(/(font-family|animation-name|animation)\s*:\s*([^;}<>]+)/gi)) noteUsage(m[1].toLowerCase(), m[2].replace(/&quot;/g, '"'), used);
}

/**
 * Filter a parsed stylesheet in place, keeping only rules whose selectors match.
 * Returns counts of kept and removed rules plus the font families and animations still used.
 */
function filterSheet(ast, matches, scope, used) {
  const stats = { keptRules: 0, removedRules: 0, keptSelectors: 0, removedSelectors: 0 };
  const collectUse = (block) => collectUsage(block, used);
  const filterList = (list) => {
    list.forEach((node, item) => {
      if (node.type === 'Rule') {
        if (node.prelude?.type !== 'SelectorList') return; // raw prelude → keep
        const selectors = node.prelude.children;
        if (selectors.size > MAX_SELECTORS_PER_RULE) {
          stats.keptRules += 1;
          collectUse(node.block);
          return;
        }
        selectors.forEach((sel, selItem) => {
          if (matches(sel, scope)) stats.keptSelectors += 1;
          else {
            stats.removedSelectors += 1;
            selectors.remove(selItem);
          }
        });
        if (selectors.isEmpty) {
          stats.removedRules += 1;
          list.remove(item);
        } else {
          stats.keptRules += 1;
          collectUse(node.block);
        }
      } else if (node.type === 'Atrule') {
        const name = node.name.toLowerCase();
        if (['media', 'supports', 'layer', 'container', 'document', '-moz-document'].includes(name) && node.block) {
          filterList(node.block.children);
          if (node.block.children.isEmpty) list.remove(item);
        } else if (scope === 'fold' && ['page', 'counter-style', 'property', 'viewport', '-ms-viewport'].includes(name)) {
          list.remove(item);
        }
        // @font-face / @keyframes handled in a second pass; @import, @charset, @layer statements kept.
      }
    });
  };
  filterList(ast.children);
  return stats;
}

/** Second pass, after every sheet was filtered: drop @font-face / @keyframes nobody uses. */
function pruneSheet(ast, used, stats) {
  const prune = (list) => {
    list.forEach((node, item) => {
      if (node.type !== 'Atrule') return;
      const name = node.name.toLowerCase();
      if (name === 'font-face' && node.block) {
        let family = null;
        walk(node.block, { visit: 'Declaration', enter(d) { if (d.property.toLowerCase() === 'font-family') family = generate(d.value).replace(/["']/g, '').trim().toLowerCase(); } });
        if (family && !used.fonts.has('*') && !used.fonts.has(family)) {
          list.remove(item);
          stats.removedRules += 1;
        }
      } else if (/(^|-)keyframes$/.test(name)) {
        const anim = node.prelude ? generate(node.prelude).replace(/["']/g, '').trim().toLowerCase() : '';
        if (anim && !used.animations.has('*') && !used.animations.has(anim)) {
          list.remove(item);
          stats.removedRules += 1;
        }
      } else if (node.block && ['media', 'supports', 'layer', 'container'].includes(name)) {
        prune(node.block.children);
        if (node.block.children.isEmpty) list.remove(item);
      }
    });
  };
  prune(ast.children);
}

/**
 * Keep inlined critical CSS small: @font-face rules and big embedded (data:) images are left to
 * the full stylesheet, which loads right after first paint.
 */
function slimCritical(ast) {
  const clean = (list) => {
    list.forEach((node, item) => {
      if (node.type === 'Atrule') {
        const name = node.name.toLowerCase();
        if (name === 'font-face') list.remove(item);
        else if (node.block) {
          clean(node.block.children);
          if (node.block.children.isEmpty && !/keyframes$/.test(name)) list.remove(item);
        }
      } else if (node.type === 'Rule' && node.block) {
        node.block.children.forEach((decl, dItem, dList) => {
          if (decl.type !== 'Declaration') return;
          const value = generate(decl.value);
          if (value.length > 2000 && /url\(\s*["']?data:/i.test(value)) dList.remove(dItem);
        });
        if (node.block.children.isEmpty) list.remove(item);
      }
    });
  };
  clean(ast.children);
}

const bytes = (s) => Buffer.byteLength(s || '', 'utf8');

function safeMinify(css) {
  try {
    return minify(css, { restructure: false, comments: false }).css;
  } catch {
    return css;
  }
}

/** Heuristic: is the page content mostly rendered by JavaScript (empty HTML shell)? */
export function looksClientRendered(index) {
  const body = index.body;
  if (!body) return true;
  const textLen = (function text(n) {
    if (n.type === 'text') return n.data.trim().length;
    if (n.type === 'script' || n.type === 'style') return 0;
    return (n.children || []).reduce((s, c) => s + text(c), 0);
  })(body);
  return index.bodyCount < 40 || textLen < 200;
}

/**
 * Optimise stylesheets for one page (plus optional extra pages that share the same CSS).
 * @param {object} input
 * @param {string} input.html                 – HTML of the main page
 * @param {string[]} [input.extraHtml]        – HTML of other pages that use the same CSS (purge only)
 * @param {{url:string, css:string, media?:string}[]} input.sheets – stylesheets in document order
 * @param {string[]} [input.safelist]         – extra class/id words to always keep
 * @param {number} [input.foldLimit]          – how many body elements count as above the fold
 * @param {number} [input.foldScale]          – 0.5 = smaller first screen, 2 = larger
 */
export function optimizeCss({ html, extraHtml = [], sheets = [], safelist = [], foldLimit, foldScale = 1 } = {}) {
  const main = indexHtml(html);
  const extras = extraHtml.filter(Boolean).map(indexHtml);
  const safelisted = makeSafelist(safelist);
  const fold = aboveFoldSet(main, { limit: foldLimit, scale: foldScale });
  const warnings = [];
  if (looksClientRendered(main)) {
    warnings.push('This page looks like it is built by JavaScript in the browser (the HTML has very little content). Many selectors will look unused even though the app needs them – do not use the cleaned files without testing, and prefer build-time tools (PurgeCSS / Tailwind) for this site.');
  }

  const purgeMatch = makeMatcher([main, ...extras], [], safelisted);
  const foldMatch = makeMatcher([main], [fold], safelisted);

  const files = [];
  const criticalParts = [];
  const usedAll = { fonts: new Set(), animations: new Set() };
  const usedFold = { fonts: new Set(), animations: new Set() };
  htmlUsage(html, usedAll);
  htmlUsage(html, usedFold);
  for (const x of extraHtml) htmlUsage(x, usedAll);

  // Pass 1: filter rules of every sheet (font/animation usage is collected across all sheets,
  // because a font is often declared in one file and used in another).
  const work = [];
  for (const sheet of sheets) {
    let ast;
    try {
      ast = parse(sheet.css || '', { parseValue: true, parseCustomProperty: false, onParseError: () => {} });
    } catch (err) {
      work.push({ sheet, error: `Could not parse this stylesheet: ${err.message}` });
      continue;
    }
    const purgeAst = clone(ast);
    const pStats = filterSheet(purgeAst, purgeMatch, 'all', usedAll);
    const printOnly = sheet.media && /print/i.test(sheet.media) && !/screen|all/i.test(sheet.media);
    const critAst = printOnly ? null : clone(ast);
    const cStats = critAst ? filterSheet(critAst, foldMatch, 'fold', usedFold) : { keptRules: 0 };
    work.push({ sheet, purgeAst, pStats, critAst, cStats });
  }

  // Pass 2: drop unused @font-face / @keyframes, then print the results.
  for (const w of work) {
    const { sheet } = w;
    if (w.error) {
      files.push({ url: sheet.url, error: w.error });
      continue;
    }
    const originalBytes = bytes(sheet.css);
    // Purge keeps relative urls – the cleaned file replaces the original at the same place.
    pruneSheet(w.purgeAst, usedAll, w.pStats);
    const purged = safeMinify(generate(w.purgeAst));
    const pStats = w.pStats;
    const cStats = w.cStats;
    if (w.critAst) {
      // Critical CSS moves into the HTML, so urls become absolute and @import is dropped.
      pruneSheet(w.critAst, usedFold, cStats);
      absolutizeUrls(w.critAst, sheet.url);
      w.critAst.children.forEach((node, item, list) => {
        if (node.type === 'Atrule' && ['import', 'charset'].includes(node.name.toLowerCase())) list.remove(item);
      });
      slimCritical(w.critAst);
      let crit = safeMinify(generate(w.critAst));
      if (crit && sheet.media && !/^(all|screen)?$/i.test(sheet.media.trim())) crit = `@media ${sheet.media}{${crit}}`;
      if (crit) criticalParts.push(crit);
    }

    files.push({
      url: sheet.url,
      media: sheet.media || null,
      originalBytes,
      purgedBytes: bytes(purged),
      removedBytes: Math.max(0, originalBytes - bytes(purged)),
      removedPercent: originalBytes ? Math.max(0, Math.round((1 - bytes(purged) / originalBytes) * 100)) : 0,
      keptRules: pStats.keptRules,
      removedRules: pStats.removedRules,
      removedSelectors: pStats.removedSelectors,
      criticalRules: cStats.keptRules,
      css: purged,
    });
  }

  const critical = criticalParts.join('\n');
  const criticalBytes = bytes(critical);
  if (criticalBytes > 50_000) warnings.push(`The critical CSS is large (${Math.round(criticalBytes / 1024)} KB). Ideally it stays under ~15–20 KB; try a smaller "above the fold" size or clean up the theme CSS first.`);

  return {
    critical: { css: critical, bytes: criticalBytes, aboveFoldElements: fold.size },
    files,
    totals: {
      originalBytes: files.reduce((s, f) => s + (f.originalBytes || 0), 0),
      purgedBytes: files.reduce((s, f) => s + (f.purgedBytes || 0), 0),
      removedBytes: files.reduce((s, f) => s + (f.removedBytes || 0), 0),
    },
    pageElements: main.bodyCount,
    warnings,
  };
}

/** HTML to put in <head>: inline critical CSS + load the full stylesheets without blocking. */
export function criticalHtmlSnippet(criticalCss, sheetUrls = []) {
  const links = sheetUrls
    .map((u) => `<link rel="preload" href="${u}" as="style" onload="this.onload=null;this.rel='stylesheet'">\n<noscript><link rel="stylesheet" href="${u}"></noscript>`)
    .join('\n');
  return `<style id="critical-css">${criticalCss}</style>\n${links}`;
}

/** Stylesheets linked from the page, in document order: <link rel="stylesheet"> and preloaded styles. */
export function extractStylesheets(html, baseUrl) {
  const index = indexHtml(html);
  const out = [];
  const seen = new Set();
  for (const el of index.byTag.get('link') || []) {
    const rel = (getAttributeValue(el, 'rel') || '').toLowerCase().split(/\s+/);
    const as = (getAttributeValue(el, 'as') || '').toLowerCase();
    const isSheet = rel.includes('stylesheet') && !rel.includes('alternate');
    const isPreload = rel.includes('preload') && as === 'style';
    if (!isSheet && !isPreload) continue;
    const href = getAttributeValue(el, 'href');
    if (!href) continue;
    let url;
    try {
      url = new URL(href.trim(), baseUrl).toString();
    } catch {
      continue;
    }
    if (!/^https?:/i.test(url) || seen.has(url)) continue;
    seen.add(url);
    const media = getAttributeValue(el, 'media') || null;
    const inHead = !!index.byTag.get('head')?.some((h) => isInside(el, h));
    out.push({ url, media: media === 'print' && getAttributeValue(el, 'onload') ? null : media, renderBlocking: isSheet && inHead && (!media || /^(all|screen)$/i.test(media)) });
  }
  return out;
}
