// CSS optimizer endpoint: downloads a page and its stylesheets (SSRF-safe) and returns
// critical (above-the-fold) CSS plus cleaned stylesheets with unused rules removed.

import { Router } from 'express';
import { validatePublicUrl, safeFetch, readLimited } from '@speedlab/shared/net';
import { optimizeCss, extractStylesheets, criticalHtmlSnippet } from '@speedlab/shared/cssOptimize';
import { requireUser } from '../middleware/auth.js';
import { uploadLimiter } from '../middleware/limits.js';

const router = Router();

const MAX_SHEETS = 25;
const MAX_SHEET_BYTES = 3 * 1024 * 1024;
const MAX_TOTAL_BYTES = 12 * 1024 * 1024;
const MAX_EXTRA_PAGES = 4;
const FOLD_SCALE = { small: 0.5, normal: 1, large: 2 };
const MOBILE_UA = 'Mozilla/5.0 (Linux; Android 11; moto g power (2022)) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Mobile Safari/537.36 SpeedLabPro/1.0';

async function fetchText(url, { signal, accept, maxBytes, timeoutMs = 20_000 }) {
  const { response, url: finalUrl } = await safeFetch(url, { signal, timeoutMs, headers: { 'user-agent': MOBILE_UA, accept, 'accept-encoding': 'br, gzip, deflate' } });
  if (!response.ok) {
    await response.body?.cancel().catch(() => {});
    const err = new Error(`HTTP ${response.status}`);
    err.httpStatus = response.status;
    throw err;
  }
  const buf = await readLimited(response, maxBytes);
  return { text: buf.toString('utf8'), finalUrl };
}

async function mapLimit(items, limit, fn) {
  const out = new Array(items.length);
  let i = 0;
  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, async () => {
      while (i < items.length) {
        const n = i++;
        out[n] = await fn(items[n], n);
      }
    }),
  );
  return out;
}

router.post('/css/optimize', requireUser, uploadLimiter, async (req, res, next) => {
  const controller = new AbortController();
  req.on('close', () => !res.writableEnded && controller.abort());
  const signal = controller.signal;
  try {
    const url = await validatePublicUrl(String(req.body?.url || ''));
    const page = await fetchText(url.toString(), { signal, accept: 'text/html,application/xhtml+xml', maxBytes: 4 * 1024 * 1024 }).catch((err) => {
      const e = new Error(`The page could not be downloaded (${err.message})`);
      e.status = 422;
      e.expose = true;
      throw e;
    });
    const host = new URL(page.finalUrl).host;

    // Optional other pages that use the same stylesheets (only for the cleaned files).
    const extraInput = Array.isArray(req.body?.extraUrls) ? req.body.extraUrls : [];
    const extraUrls = [];
    for (const raw of extraInput.slice(0, MAX_EXTRA_PAGES)) {
      const s = String(raw || '').trim();
      if (!s) continue;
      const u = await validatePublicUrl(s);
      if (u.host.replace(/^www\./, '') !== host.replace(/^www\./, '')) {
        return res.status(400).json({ error: `Extra pages must be on the same website (${host}): ${s}` });
      }
      extraUrls.push(u.toString());
    }
    const warnings = [];
    const extraHtml = await mapLimit(extraUrls, 3, (u) =>
      fetchText(u, { signal, accept: 'text/html', maxBytes: 4 * 1024 * 1024 })
        .then((r) => r.text)
        .catch((err) => {
          warnings.push(`Could not download ${u} (${err.message}) – it was skipped.`);
          return null;
        }),
    );

    const found = extractStylesheets(page.text, page.finalUrl);
    if (!found.length) return res.status(422).json({ error: 'No external stylesheets (<link rel="stylesheet">) were found in the page HTML.' });
    if (found.length > MAX_SHEETS) warnings.push(`The page links ${found.length} stylesheets; only the first ${MAX_SHEETS} were processed.`);

    let total = 0;
    const fetched = await mapLimit(found.slice(0, MAX_SHEETS), 5, async (s) => {
      try {
        const r = await fetchText(s.url, { signal, accept: 'text/css,*/*;q=0.1', maxBytes: MAX_SHEET_BYTES, timeoutMs: 15_000 });
        total += Buffer.byteLength(r.text);
        if (total > MAX_TOTAL_BYTES) throw new Error('total CSS size limit reached');
        return { ...s, css: r.text };
      } catch (err) {
        return { ...s, error: err.code === 'TOO_LARGE' ? 'larger than 3 MB' : err.message };
      }
    });
    const ok = fetched.filter((s) => !s.error);
    const failed = fetched.filter((s) => s.error).map((s) => ({ url: s.url, error: `Could not download: ${s.error}` }));
    if (!ok.length) return res.status(422).json({ error: 'None of the stylesheets could be downloaded.', files: failed });

    const started = Date.now();
    const safelist = String(req.body?.safelist || '').split(/[\s,]+/).filter(Boolean).slice(0, 100);
    const result = optimizeCss({
      html: page.text,
      extraHtml: extraHtml.filter(Boolean),
      sheets: ok,
      safelist,
      foldScale: FOLD_SCALE[req.body?.foldSize] ?? 1,
    });
    const blocking = ok.filter((s) => s.renderBlocking).map((s) => s.url);
    const meta = new Map(ok.map((s) => [s.url, s]));
    return res.json({
      page: page.finalUrl,
      extraPages: extraUrls.length,
      durationMs: Date.now() - started,
      critical: { ...result.critical, snippet: criticalHtmlSnippet(result.critical.css, blocking.length ? blocking : ok.map((s) => s.url)), deferred: blocking.length ? blocking : ok.map((s) => s.url) },
      files: [...result.files.map((f) => ({ ...f, renderBlocking: !!meta.get(f.url)?.renderBlocking })), ...failed],
      totals: result.totals,
      pageElements: result.pageElements,
      warnings: [...warnings, ...result.warnings],
    });
  } catch (err) {
    return next(err);
  }
});

export default router;
