// SEO endpoints: broken link checker, CrUX history (real users, ~6 months), site-wide audit from the
// sitemap, and Google Search Console (service account).

import { Router } from 'express';
import { validatePublicUrl, probeDocument, extractLinks, checkLinks, fetchCruxHistory, siteAudit } from '@speedlab/shared/net';
import { gscConfigured, gscAllowed, gscCredentials, gscReport, listSites } from '../lib/gsc.js';
import { requireUser } from '../middleware/auth.js';
import { uploadLimiter } from '../middleware/limits.js';

const router = Router();

router.post('/seo/links', requireUser, uploadLimiter, async (req, res, next) => {
  const controller = new AbortController();
  req.on('close', () => !res.writableEnded && controller.abort());
  try {
    const url = await validatePublicUrl(String(req.body?.url || ''));
    const max = Math.min(Math.max(Number(req.body?.max) || 150, 10), 200);
    const page = await probeDocument(url, { signal: controller.signal });
    if (!page.html) return res.status(422).json({ error: 'The page HTML could not be downloaded' });
    const items = extractLinks(page.html, page.finalUrl);
    const started = Date.now();
    const result = await checkLinks(items, { signal: controller.signal, max, concurrency: 8, timeoutMs: 9000 });
    return res.json({ page: page.finalUrl, statusCode: page.statusCode, durationMs: Date.now() - started, ...result });
  } catch (err) {
    return next(err);
  }
});

// ---------------------------------------------------------------- CrUX history
const cruxCache = new Map(); // key → { at, value }
router.post('/seo/crux-history', requireUser, async (req, res, next) => {
  try {
    const apiKey = process.env.CRUX_API_KEY || process.env.PAGESPEED_API_KEY;
    if (!apiKey) return res.status(503).json({ error: 'CrUX needs PAGESPEED_API_KEY (or CRUX_API_KEY) on the server', code: 'NO_KEY' });
    const url = await validatePublicUrl(String(req.body?.url || ''));
    const strategy = req.body?.strategy === 'desktop' ? 'desktop' : 'mobile';
    const key = `${url}|${strategy}`;
    const hit = cruxCache.get(key);
    if (hit && Date.now() - hit.at < 6 * 3600_000) return res.json(hit.value);
    const data = await fetchCruxHistory(url, strategy, { apiKey });
    const value = data || { scope: null, points: [], message: 'Google has no real-user (CrUX) data for this page or website yet – it needs enough Chrome visitors.' };
    cruxCache.set(key, { at: Date.now(), value });
    if (cruxCache.size > 500) cruxCache.clear();
    return res.json(value);
  } catch (err) {
    return next(err);
  }
});

// ---------------------------------------------------------------- site audit
router.post('/seo/site-audit', requireUser, uploadLimiter, async (req, res, next) => {
  const controller = new AbortController();
  req.on('close', () => !res.writableEnded && controller.abort());
  try {
    const url = await validatePublicUrl(String(req.body?.url || ''));
    const max = Math.min(Math.max(Number(req.body?.max) || 50, 5), 100);
    const result = await siteAudit(url, { max, signal: AbortSignal.any([controller.signal, AbortSignal.timeout(240_000)]) });
    return res.json(result);
  } catch (err) {
    return next(err);
  }
});

// ---------------------------------------------------------------- Google Search Console
router.get('/gsc/status', requireUser, async (req, res, next) => {
  try {
    const configured = gscConfigured();
    const allowed = gscAllowed(req.user);
    const out = { configured, allowed, serviceAccount: configured && allowed ? gscCredentials().email : null, sites: [] };
    if (configured && allowed) {
      try {
        out.sites = (await listSites()).map((s) => ({ siteUrl: s.siteUrl, permission: s.permissionLevel }));
      } catch (err) {
        out.error = err.message;
      }
    }
    return res.json(out);
  } catch (err) {
    return next(err);
  }
});

router.post('/gsc/report', requireUser, async (req, res, next) => {
  try {
    if (!gscConfigured()) return res.status(503).json({ error: 'Search Console is not connected yet', code: 'GSC_NOT_CONFIGURED' });
    if (!gscAllowed(req.user)) return res.status(403).json({ error: 'Your account is not allowed to view Search Console data (GSC_ALLOWED_USERS)', code: 'GSC_NOT_ALLOWED' });
    const url = await validatePublicUrl(String(req.body?.url || ''));
    return res.json(await gscReport(url));
  } catch (err) {
    return next(err);
  }
});

export default router;
