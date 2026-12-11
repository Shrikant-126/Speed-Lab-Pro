// Font tools: convert/subset uploaded fonts to WOFF2, and download Google Fonts for self-hosting.

import { Router } from 'express';
import multer from 'multer';
import { safeFetch, readLimited } from '@speedlab/shared/net';
import { requireUser } from '../middleware/auth.js';
import { uploadLimiter } from '../middleware/limits.js';
import { convertFont, parseGoogleCss, googleFaceFileName, selfHostCss } from '../lib/fonts.js';

const router = Router();
// Vercel Functions cap request bodies at ~4.5 MB.
const MAX_FONT = 4 * 1024 * 1024;
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_FONT, files: 1, fields: 5, fieldSize: 16 * 1024 },
});
const CHROME_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36';
const SUBSET_CHOICES = ['latin', 'latin-ext', 'latin-devanagari', 'all', 'custom'];

router.post('/fonts/convert', requireUser, uploadLimiter, upload.single('file'), async (req, res, next) => {
  try {
    if (!req.file) return res.status(400).json({ error: 'Upload a TTF, OTF, WOFF or WOFF2 font file.' });
    const subset = SUBSET_CHOICES.includes(req.body?.subset) ? req.body.subset : 'latin';
    const r = await convertFont(req.file.buffer, req.file.originalname, { subset, text: String(req.body?.text || '').slice(0, 5000) });
    return res.json({ ...r, data: r.data.toString('base64') });
  } catch (err) {
    if (err.code === 'LIMIT_FILE_SIZE') return res.status(413).json({ error: 'Font files up to 4 MB are supported.' });
    return next(err);
  }
});

/** Accept a Google Fonts stylesheet URL or a family list like "Inter:wght@400;700, Roboto". */
function googleCssUrl(input) {
  const s = String(input || '').trim();
  if (/^https?:\/\//i.test(s)) {
    const u = new URL(s);
    if (u.host !== 'fonts.googleapis.com') throw Object.assign(new Error('Use a fonts.googleapis.com stylesheet URL (from the <link> tag of your site).'), { status: 400, expose: true });
    if (!u.searchParams.has('display')) u.searchParams.set('display', 'swap');
    return u.toString();
  }
  const families = s.split(/[,|\n]+/).map((f) => f.trim()).filter(Boolean).slice(0, 6);
  if (!families.length) throw Object.assign(new Error('Enter a Google Fonts URL or family names.'), { status: 400, expose: true });
  const q = families.map((f) => `family=${encodeURIComponent(f).replace(/%20/g, '+').replace(/%3A/g, ':').replace(/%40/g, '@').replace(/%3B/g, ';').replace(/%2C/g, ',')}`).join('&');
  return `https://fonts.googleapis.com/css2?${q}&display=swap`;
}

router.post('/fonts/google', requireUser, uploadLimiter, async (req, res, next) => {
  try {
    const cssUrl = googleCssUrl(req.body?.input);
    const subsets = Array.isArray(req.body?.subsets) && req.body.subsets.length ? req.body.subsets.map(String) : ['latin', 'latin-ext'];
    const { response } = await safeFetch(cssUrl, { timeoutMs: 15_000, headers: { 'user-agent': CHROME_UA, accept: 'text/css,*/*;q=0.1' } });
    if (!response.ok) {
      await response.body?.cancel().catch(() => {});
      return res.status(422).json({ error: `Google Fonts returned HTTP ${response.status}. Check the family names and weights.` });
    }
    const css = (await readLimited(response, 512 * 1024)).toString('utf8');
    let faces = parseGoogleCss(css);
    if (!faces.length) return res.status(422).json({ error: 'No fonts were found in that stylesheet.' });
    const all = [...new Set(faces.map((f) => f.subset).filter(Boolean))];
    if (!subsets.includes('all')) faces = faces.filter((f) => !f.subset || subsets.includes(f.subset));
    // Variable fonts: Google returns the same file for every weight – keep one face with a weight range.
    const bySrc = new Map();
    for (const f of faces) {
      const prev = bySrc.get(f.src);
      if (!prev) bySrc.set(f.src, { ...f, weights: [f.weight] });
      else prev.weights.push(f.weight);
    }
    faces = [...bySrc.values()].map(({ weights, ...f }) => {
      const nums = weights.flatMap((w) => String(w).split(/\s+/)).map(Number).filter((x) => x > 0);
      const lo = Math.min(...nums);
      const hi = Math.max(...nums);
      return { ...f, weight: nums.length && lo !== hi ? `${lo} ${hi}` : f.weight };
    });
    if (faces.length > 60) return res.status(400).json({ error: `That selection has ${faces.length} font files – choose fewer weights or subsets (max 60).` });

    let total = 0;
    const files = [];
    for (const f of faces) {
      const src = new URL(f.src);
      if (src.host !== 'fonts.gstatic.com') continue;
      const { response: r } = await safeFetch(src.toString(), { timeoutMs: 15_000, headers: { 'user-agent': CHROME_UA } });
      if (!r.ok) {
        await r.body?.cancel().catch(() => {});
        continue;
      }
      const buf = await readLimited(r, 1024 * 1024);
      total += buf.length;
      if (total > 3.5 * 1024 * 1024) return res.status(400).json({ error: 'The fonts are larger than 3.5 MB together – choose fewer weights or subsets.' });
      f.fileName = googleFaceFileName(f);
      files.push({ name: f.fileName, bytes: buf.length, data: buf.toString('base64'), family: f.family, weight: f.weight, style: f.style, subset: f.subset });
    }
    const done = faces.filter((f) => f.fileName);
    const families = [...new Set(done.map((f) => f.family))];
    // Preload only the regular latin file(s) – the ones the first screen almost always uses.
    const preload = done.filter((f) => (f.subset || 'latin') === 'latin' && f.style === 'normal' && /^(400|400 \d+|\d+ \d+)$/.test(String(f.weight))).slice(0, 2);
    return res.json({
      source: cssUrl,
      families,
      availableSubsets: all,
      files,
      totalBytes: total,
      css: selfHostCss(done),
      preload: (preload.length ? preload : done.slice(0, 1)).map((f) => `<link rel="preload" href="/fonts/${f.fileName}" as="font" type="font/woff2" crossorigin>`).join('\n'),
    });
  } catch (err) {
    return next(err);
  }
});

export default router;
