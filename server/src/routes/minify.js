// Minify tool: POST /api/minify
//   JSON  { type: 'css'|'js', url, level, dropConsole, keepNames, comments } → downloads the file (SSRF-safe)
//   text  body = the code, options in the query string (?type=css&level=safe…) → minifies pasted code
// Returns { code, stats, warnings, filename, sourceUrl }.

import express, { Router } from 'express';
import { validatePublicUrl, safeFetch, readLimited } from '@speedlab/shared/net';
import { minifyCode, minifiedName, MINIFY_MAX_BYTES } from '@speedlab/shared/minify';
import { requireUser } from '../middleware/auth.js';
import { minifyLimiter } from '../middleware/limits.js';

const router = Router();
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36 SpeedLabPro/1.0';

const opts = (o) => ({
  level: o.level === 'max' ? 'max' : 'safe',
  dropConsole: o.dropConsole === true || o.dropConsole === 'true' || o.dropConsole === '1',
  keepNames: o.keepNames === true || o.keepNames === 'true' || o.keepNames === '1',
  comments: !(o.comments === false || o.comments === 'false' || o.comments === '0'),
});

async function download(url, type, signal) {
  const { response, url: finalUrl } = await safeFetch(url, {
    signal,
    timeoutMs: 25_000,
    headers: { 'user-agent': UA, accept: type === 'css' ? 'text/css,*/*;q=0.1' : 'application/javascript,text/javascript,*/*;q=0.1', 'accept-encoding': 'br, gzip, deflate' },
  });
  if (!response.ok) {
    await response.body?.cancel().catch(() => {});
    throw Object.assign(new Error(`The file could not be downloaded (HTTP ${response.status})`), { status: 422, expose: true });
  }
  const ct = response.headers.get('content-type') || '';
  if (/text\/html/i.test(ct)) {
    await response.body?.cancel().catch(() => {});
    throw Object.assign(new Error(`This URL returns an HTML page, not a ${type.toUpperCase()} file. Open the page source and copy the link of the .${type} file.`), { status: 422, expose: true });
  }
  try {
    return { text: (await readLimited(response, MINIFY_MAX_BYTES)).toString('utf8'), finalUrl };
  } catch (err) {
    if (err.code === 'TOO_LARGE') throw Object.assign(new Error('The file is larger than 5 MB'), { status: 413, expose: true });
    throw err;
  }
}

router.post('/minify', requireUser, minifyLimiter, express.text({ type: 'text/*', limit: '4mb' }), async (req, res, next) => {
  const controller = new AbortController();
  req.on('close', () => !res.writableEnded && controller.abort());
  try {
    const pasted = typeof req.body === 'string';
    const input = pasted ? req.query : req.body || {};
    const type = input.type === 'js' ? 'js' : input.type === 'css' ? 'css' : null;
    if (!type) return res.status(400).json({ error: 'type must be css or js' });
    let source;
    let sourceUrl = null;
    if (pasted) {
      source = req.body;
    } else {
      const url = await validatePublicUrl(String(input.url || ''));
      const file = await download(url.toString(), type, controller.signal);
      source = file.text;
      sourceUrl = file.finalUrl;
    }
    const result = await minifyCode(type, source, opts(input));
    return res.json({ ...result, sourceUrl, filename: sourceUrl ? minifiedName(sourceUrl, type) : `code.min.${type}` });
  } catch (err) {
    return next(err);
  }
});

export default router;
