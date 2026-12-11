// Font helpers for the Font tools: TTF/OTF/WOFF → subsetted WOFF2, font metadata
// (family / weight / style from the name and OS/2 tables) and Google Fonts self-hosting.

import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
let libs = null;
function load() {
  if (!libs) libs = { subsetFont: require('subset-font'), fontverter: require('fontverter') };
  return libs;
}

// Character sets, same ranges Google Fonts uses for its subsets.
export const SUBSETS = {
  latin: 'U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+0304,U+0308,U+0329,U+2000-206F,U+20AC,U+2122,U+2191,U+2193,U+2212,U+2215,U+FEFF,U+FFFD',
  'latin-ext': 'U+0100-02BA,U+02BD-02C5,U+02C7-02CC,U+02CE-02D7,U+02DD-02FF,U+0304,U+0308,U+0329,U+1D00-1DBF,U+1E00-1E9F,U+1EF2-1EFF,U+2020,U+20A0-20AB,U+20AD-20C0,U+2113,U+2C60-2C7F,U+A720-A7FF',
  devanagari: 'U+0900-097F,U+1CD0-1CF9,U+200C-200D,U+20A8,U+20B9,U+20F0,U+25CC,U+A830-A839,U+A8E0-A8FF',
};

function rangeText(ranges) {
  let s = '';
  for (const part of ranges.split(',')) {
    const [a, b] = part.replace(/^U\+/i, '').split('-');
    const from = parseInt(a, 16);
    const to = b ? parseInt(b, 16) : from;
    for (let c = from; c <= to; c += 1) if (c >= 0x20 || c === 0x09) s += String.fromCodePoint(c);
  }
  return s;
}

/** Characters to keep for a subset choice. Returns null for "all" (no subsetting). */
export function subsetText(choice, custom = '') {
  if (choice === 'custom') return [...new Set([...String(custom || '')])].join('') + ' ';
  if (choice === 'latin') return rangeText(SUBSETS.latin);
  if (choice === 'latin-ext') return rangeText(`${SUBSETS.latin},${SUBSETS['latin-ext']}`);
  if (choice === 'latin-devanagari') return rangeText(`${SUBSETS.latin},${SUBSETS.devanagari}`);
  return null;
}
export function unicodeRangeFor(choice) {
  if (choice === 'latin') return SUBSETS.latin;
  if (choice === 'latin-ext') return `${SUBSETS.latin},${SUBSETS['latin-ext']}`;
  if (choice === 'latin-devanagari') return `${SUBSETS.latin},${SUBSETS.devanagari}`;
  return null;
}

/** Read family, weight and style from an SFNT (TTF/OTF) buffer. */
export function fontInfo(sfnt) {
  const info = { family: null, subfamily: null, weight: 400, style: 'normal' };
  try {
    const numTables = sfnt.readUInt16BE(4);
    const tables = {};
    for (let i = 0; i < numTables; i += 1) {
      const o = 12 + i * 16;
      tables[sfnt.toString('latin1', o, o + 4)] = { offset: sfnt.readUInt32BE(o + 8), length: sfnt.readUInt32BE(o + 12) };
    }
    if (tables['OS/2']) {
      const o = tables['OS/2'].offset;
      info.weight = sfnt.readUInt16BE(o + 4) || 400;
      if (sfnt.readUInt16BE(o + 62) & 1) info.style = 'italic';
    }
    if (tables.name) {
      const base = tables.name.offset;
      const count = sfnt.readUInt16BE(base + 2);
      const strings = base + sfnt.readUInt16BE(base + 4);
      const found = {};
      for (let i = 0; i < count; i += 1) {
        const r = base + 6 + i * 12;
        const platform = sfnt.readUInt16BE(r);
        const nameId = sfnt.readUInt16BE(r + 6);
        const len = sfnt.readUInt16BE(r + 8);
        const off = strings + sfnt.readUInt16BE(r + 10);
        if (![1, 2, 16, 17].includes(nameId)) continue;
        let text;
        if (platform === 3 || platform === 0) {
          const chars = [];
          for (let j = 0; j + 1 < len; j += 2) chars.push(sfnt.readUInt16BE(off + j));
          text = String.fromCharCode(...chars);
        } else text = sfnt.toString('latin1', off, off + len);
        if (!found[nameId] || platform === 3) found[nameId] = text.trim();
      }
      info.family = found[16] || found[1] || null;
      info.subfamily = found[17] || found[2] || null;
      if (/italic|oblique/i.test(info.subfamily || '')) info.style = 'italic';
    }
  } catch {
    /* partial info is fine */
  }
  return info;
}

const slug = (s) => String(s || 'font').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'font';

/** Convert (and optionally subset) one uploaded font to WOFF2. */
export async function convertFont(buf, originalName, { subset = 'latin', text = '' } = {}) {
  const { subsetFont, fontverter } = load();
  const format = fontverter.detectFormat(buf);
  if (!['truetype', 'cff', 'woff', 'woff2', 'sfnt'].includes(format)) {
    const e = new Error('This is not a TTF, OTF, WOFF or WOFF2 font file.');
    e.status = 400;
    e.expose = true;
    throw e;
  }
  const sfnt = format === 'truetype' || format === 'cff' || format === 'sfnt' ? buf : await fontverter.convert(buf, 'sfnt');
  const info = fontInfo(sfnt);
  const keep = subsetText(subset, text);
  if (subset === 'custom' && keep.trim().length === 0) {
    const e = new Error('Type the characters to keep for a custom subset.');
    e.status = 400;
    e.expose = true;
    throw e;
  }
  const out = keep ? await subsetFont(sfnt, keep, { targetFormat: 'woff2' }) : await fontverter.convert(sfnt, 'woff2');
  const family = info.family || originalName.replace(/\.[a-z0-9]+$/i, '');
  const fileName = `${slug(family)}-${info.weight}${info.style === 'italic' ? '-italic' : ''}${keep ? `-${subset}` : ''}.woff2`;
  const range = subset === 'custom' ? null : unicodeRangeFor(subset);
  const css = [
    '@font-face {',
    `  font-family: '${family.replace(/'/g, '')}';`,
    `  src: url('/fonts/${fileName}') format('woff2');`,
    `  font-weight: ${info.weight};`,
    `  font-style: ${info.style};`,
    '  font-display: swap;',
    range ? `  unicode-range: ${range};` : null,
    '}',
  ].filter(Boolean).join('\n');
  return {
    name: originalName,
    inputFormat: format === 'cff' ? 'otf' : format === 'truetype' ? 'ttf' : format,
    family,
    weight: info.weight,
    style: info.style,
    subset: keep ? subset : 'all',
    originalBytes: buf.length,
    outputBytes: out.length,
    fileName,
    css,
    preload: `<link rel="preload" href="/fonts/${fileName}" as="font" type="font/woff2" crossorigin>`,
    data: Buffer.from(out),
  };
}

/** Parse the @font-face blocks of a Google Fonts stylesheet. */
export function parseGoogleCss(css) {
  const faces = [];
  const re = /(?:\/\*\s*([\w-]+)\s*\*\/\s*)?@font-face\s*\{([^}]*)\}/g;
  let m;
  while ((m = re.exec(css))) {
    const body = m[2];
    const get = (p) => (body.match(new RegExp(`${p}\\s*:\\s*([^;]+);`, 'i')) || [])[1]?.trim() || null;
    const src = (body.match(/url\(([^)]+)\)/) || [])[1]?.replace(/["']/g, '') || null;
    if (!src) continue;
    faces.push({
      subset: m[1] || null,
      family: (get('font-family') || '').replace(/["']/g, ''),
      style: get('font-style') || 'normal',
      weight: get('font-weight') || '400',
      stretch: get('font-stretch'),
      unicodeRange: get('unicode-range'),
      src,
    });
  }
  return faces;
}

export function googleFaceFileName(f) {
  return `${slug(f.family)}-${String(f.weight).replace(/\s+/g, '_')}${f.style === 'italic' ? '-italic' : ''}${f.subset ? `-${f.subset}` : ''}.woff2`;
}

export function selfHostCss(faces, dir = '/fonts') {
  return faces
    .map((f) => [
      `/* ${f.family} ${f.weight} ${f.style}${f.subset ? ` – ${f.subset}` : ''} */`,
      '@font-face {',
      `  font-family: '${f.family}';`,
      `  font-style: ${f.style};`,
      `  font-weight: ${f.weight};`,
      f.stretch ? `  font-stretch: ${f.stretch};` : null,
      '  font-display: swap;',
      `  src: url('${dir}/${f.fileName}') format('woff2');`,
      f.unicodeRange ? `  unicode-range: ${f.unicodeRange};` : null,
      '}',
    ].filter(Boolean).join('\n'))
    .join('\n\n');
}
