// CLS checker endpoint: downloads the page HTML (SSRF-safe), finds images / embeds / ad slots /
// widget containers without reserved space, measures the real image sizes and returns fixed HTML.

import { Router } from 'express';
import { validatePublicUrl, safeFetch, readLimited } from '@speedlab/shared/net';
import { findClsRisks, fixFor, imageSizeFromBuffer } from '@speedlab/shared/clsCheck';
import { loadSharp } from '@speedlab/shared/images';
import { requireUser } from '../middleware/auth.js';
import { uploadLimiter } from '../middleware/limits.js';

const router = Router();
const MOBILE_UA = 'Mozilla/5.0 (Linux; Android 11; moto g power (2022)) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Mobile Safari/537.36 SpeedLabPro/1.0';
const MAX_MEASURE = 40;

async function headBytes(url, signal, max = 256 * 1024) {
  const { response } = await safeFetch(url, { signal, timeoutMs: 12_000, headers: { 'user-agent': MOBILE_UA, accept: 'image/avif,image/webp,image/*,*/*;q=0.8' } });
  if (!response.ok) {
    await response.body?.cancel().catch(() => {});
    throw new Error(`HTTP ${response.status}`);
  }
  try {
    return await readLimited(response, max);
  } catch (err) {
    if (err.code === 'TOO_LARGE') return err.partial;
    throw err;
  }
}

async function measure(url, signal) {
  let buf = await headBytes(url, signal);
  let size = imageSizeFromBuffer(buf);
  if (!size) {
    const sharp = await loadSharp();
    if (sharp) {
      try {
        const m = await sharp(buf, { failOn: 'none' }).metadata();
        if (m.width && m.height) size = { width: m.width, height: m.height };
      } catch {
        // AVIF/JPEG with a big header: read the whole file once and try again.
        buf = await headBytes(url, signal, 4 * 1024 * 1024).catch(() => null);
        if (buf) {
          const m = await sharp(buf, { failOn: 'none' }).metadata().catch(() => null);
          if (m?.width && m?.height) size = { width: m.width, height: m.height };
        }
      }
    }
  }
  if (size && (size.width > 20000 || size.height > 20000 || !size.width || !size.height)) return null;
  return size;
}

router.post('/cls/check', requireUser, uploadLimiter, async (req, res, next) => {
  const controller = new AbortController();
  req.on('close', () => !res.writableEnded && controller.abort());
  const signal = controller.signal;
  try {
    const url = await validatePublicUrl(String(req.body?.url || ''));
    const { response, url: finalUrl } = await safeFetch(url, { signal, timeoutMs: 20_000, headers: { 'user-agent': MOBILE_UA, accept: 'text/html,application/xhtml+xml' } });
    if (!response.ok) {
      await response.body?.cancel().catch(() => {});
      return res.status(422).json({ error: `The page returned HTTP ${response.status}` });
    }
    let html;
    try {
      html = (await readLimited(response, 4 * 1024 * 1024)).toString('utf8');
    } catch (err) {
      if (err.code !== 'TOO_LARGE') throw err;
      html = err.partial.toString('utf8');
    }
    const started = Date.now();
    const { items, counts } = findClsRisks(html, finalUrl);

    // Measure image sizes (5 at a time, first 40 images).
    const toMeasure = items.filter((i) => i.needsSize && i.src).slice(0, MAX_MEASURE);
    const sizes = new Map();
    let n = 0;
    await Promise.all(
      Array.from({ length: 5 }, async () => {
        while (n < toMeasure.length) {
          const it = toMeasure[n++];
          if (sizes.has(it.src)) continue;
          sizes.set(it.src, null);
          sizes.set(it.src, await measure(it.src, signal).catch(() => null));
        }
      }),
    );

    const out = items.slice(0, 120).map(({ el, ...it }) => {
      const size = it.src ? sizes.get(it.src) : null;
      const { fixed, note } = fixFor({ ...it, el }, size);
      return { ...it, size: size || null, fixed, note };
    });
    return res.json({
      page: finalUrl,
      durationMs: Date.now() - started,
      counts: { ...counts, aboveFold: out.filter((i) => i.aboveFold).length, measured: [...sizes.values()].filter(Boolean).length },
      items: out,
      truncated: items.length > out.length,
      css: 'img, video {\n  max-width: 100%;\n  height: auto; /* keeps images responsive when width/height attributes are set */\n}',
    });
  } catch (err) {
    return next(err);
  }
});

export default router;
