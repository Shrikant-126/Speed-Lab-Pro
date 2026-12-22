// CSS / JavaScript minifier used by the "Minify CSS" and "Minify JS" tools (server only – pulls in
// csso and terser). Safe defaults: CSS keeps the rule order (no restructuring) unless level "max";
// JS uses terser without unsafe transforms.

import { gzipSync } from 'node:zlib';

export const MINIFY_MAX_BYTES = 5 * 1024 * 1024;

const gz = (s) => gzipSync(Buffer.from(s, 'utf8'), { level: 9 }).length;
const bytes = (s) => Buffer.byteLength(s, 'utf8');

/**
 * @param {'css'|'js'} type
 * @param {string} source
 * @param {{ level?: 'safe'|'max', dropConsole?: boolean, keepNames?: boolean, comments?: boolean }} options
 *   comments: keep /*! license *\/ comments (default true)
 */
export async function minifyCode(type, source, options = {}) {
  const src = String(source ?? '');
  if (!src.trim()) throw Object.assign(new Error('There is no code to minify'), { status: 400, expose: true });
  if (bytes(src) > MINIFY_MAX_BYTES) throw Object.assign(new Error('The file is larger than 5 MB'), { status: 413, expose: true });
  const keepLicense = options.comments !== false;
  const warnings = [];
  let code;

  if (type === 'css') {
    const { minify } = await import('csso');
    try {
      code = minify(src, { restructure: options.level === 'max', comments: keepLicense ? 'exclamation' : false }).css;
    } catch (err) {
      throw Object.assign(new Error(`CSS could not be parsed: ${err.message}`), { status: 422, expose: true });
    }
  } else if (type === 'js') {
    const { minify } = await import('terser');
    const isModule = /^\s*(import\s|export\s)|\n\s*(import\s[\w{*'"]|export\s)/.test(src);
    try {
      const r = await minify(src, {
        module: isModule,
        compress: { passes: options.level === 'max' ? 2 : 1, unsafe: false, drop_console: !!options.dropConsole },
        mangle: options.keepNames ? { keep_fnames: true, keep_classnames: true } : true,
        keep_fnames: !!options.keepNames,
        keep_classnames: !!options.keepNames,
        format: { comments: keepLicense ? 'some' : false },
      });
      code = r.code ?? '';
    } catch (err) {
      const where = err.line ? ` (line ${err.line}, column ${err.col})` : '';
      throw Object.assign(new Error(`JavaScript could not be parsed${where}: ${err.message}`), { status: 422, expose: true });
    }
    if (isModule) warnings.push('Detected an ES module (import/export) – minified as a module.');
  } else {
    throw Object.assign(new Error('type must be css or js'), { status: 400, expose: true });
  }

  const before = bytes(src);
  const after = bytes(code);
  if (after >= before) warnings.push('The file is already minified – the result is not smaller.');
  return {
    type,
    code,
    stats: {
      before,
      after,
      savedBytes: Math.max(0, before - after),
      savedPct: before ? Math.max(0, Math.round((1 - after / before) * 1000) / 10) : 0,
      gzipBefore: gz(src),
      gzipAfter: gz(code),
    },
    warnings,
  };
}

/** "https://x.com/a/style.css?ver=1" → "style.min.css" */
export function minifiedName(url, type) {
  let base = '';
  try {
    base = decodeURIComponent(new URL(url).pathname.split('/').pop() || '');
  } catch {
    base = '';
  }
  base = base.replace(/[^\w.-]/g, '') || `file.${type}`;
  if (/\.min\.(css|js)$/i.test(base)) return base;
  return /\.(css|js|mjs)$/i.test(base) ? base.replace(/\.(css|js|mjs)$/i, '.min.$1') : `${base}.min.${type}`;
}
