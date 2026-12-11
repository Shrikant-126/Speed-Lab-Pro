import { test } from 'node:test';
import assert from 'node:assert/strict';
import { findClsRisks, fixFor, imageSizeFromBuffer } from '../src/codegen/clsCheck.js';

const html = `<!doctype html><html><body>
<header><img src="/logo.png" class="logo" loading="lazy"></header>
<img src="/sized.jpg" width="800" height="600">
<img data-src="/lazy.webp" src="data:image/gif;base64,R0lGOD" class="lazyload">
<img src="https://www.facebook.com/tr?id=1">
<img src="/abs.png" class="absolute top-0">
<iframe src="https://www.youtube.com/embed/abc"></iframe>
<ins class="adsbygoogle" data-ad-client="x"></ins>
<div class="reviews-widget"></div>
${'<p>text text text text</p>'.repeat(400)}
</body></html>`;

test('CLS checker finds unsized media, ad slots and empty widgets', () => {
  const { items } = findClsRisks(html, 'https://ex.com/');
  const kinds = items.map((i) => `${i.tag}:${i.src || ''}`);
  assert.ok(kinds.includes('img:https://ex.com/logo.png'));
  assert.ok(kinds.includes('img:https://ex.com/lazy.webp'), 'lazy plugin data-src is used');
  assert.ok(!kinds.some((k) => k.includes('sized.jpg')), 'sized image skipped');
  assert.ok(!kinds.some((k) => k.includes('facebook')), 'tracking pixel skipped');
  assert.ok(!kinds.some((k) => k.includes('abs.png')), 'absolutely positioned image skipped');
  assert.ok(items.some((i) => i.tag === 'iframe' && i.ratio === '16 / 9'));
  assert.ok(items.some((i) => i.tag === 'ins'));
  assert.ok(items.some((i) => /widget/i.test(i.kind)));
  const logo = items.find((i) => i.src === 'https://ex.com/logo.png');
  assert.equal(logo.aboveFold, true);
  const { fixed } = fixFor(logo, { width: 240, height: 60 });
  assert.match(fixed, /width="240" height="60"/);
  assert.doesNotMatch(fixed, /loading="lazy"/, 'first-screen image is not lazy any more');
  assert.doesNotMatch(fixed, /style=/, 'no inline style that could override CSS classes');
  const yt = fixFor(items.find((i) => i.tag === 'iframe'));
  assert.match(yt.fixed, /aspect-ratio:16 \/ 9/);
});

test('image sizes are read from file headers', () => {
  const png = Buffer.alloc(24);
  png.writeUInt32BE(0x89504e47, 0);
  png.writeUInt32BE(320, 16);
  png.writeUInt32BE(200, 20);
  assert.deepEqual(imageSizeFromBuffer(png), { width: 320, height: 200 });
  const gif = Buffer.concat([Buffer.from('GIF89a'), Buffer.from([0x40, 0x01, 0xf0, 0x00]), Buffer.alloc(20)]);
  assert.deepEqual(imageSizeFromBuffer(gif), { width: 320, height: 240 });
  const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 40"><path/></svg>              ');
  assert.deepEqual(imageSizeFromBuffer(svg), { width: 120, height: 40 });
});

test('Google Fonts CSS is parsed and rewritten for self-hosting', async () => {
  const { parseGoogleCss, googleFaceFileName, selfHostCss, subsetText } = await import('../../server/src/lib/fonts.js');
  const css = `/* latin */\n@font-face {\n  font-family: 'Inter';\n  font-style: normal;\n  font-weight: 400;\n  font-display: swap;\n  src: url(https://fonts.gstatic.com/s/inter/v1/a.woff2) format('woff2');\n  unicode-range: U+0000-00FF;\n}`;
  const faces = parseGoogleCss(css);
  assert.equal(faces.length, 1);
  assert.equal(faces[0].subset, 'latin');
  faces[0].fileName = googleFaceFileName(faces[0]);
  assert.equal(faces[0].fileName, 'inter-400-latin.woff2');
  const out = selfHostCss(faces);
  assert.match(out, /src: url\('\/fonts\/inter-400-latin\.woff2'\)/);
  assert.match(out, /font-display: swap/);
  assert.ok(subsetText('latin').includes('é'));
  assert.ok(subsetText('latin-devanagari').includes('क'));
  assert.equal(subsetText('all'), null);
});

test('performance budget flags limits that are exceeded', async () => {
  const { evaluateBudget, BUDGET_PRESETS } = await import('../../client/src/lib/budgets.js');
  const report = { scores: { performance: 72 }, lab: { lcp: { value: 3400 }, tbt: { value: 150 }, cls: { value: 0.02 } }, resources: { summary: { bytes: 1_000_000, byType: { js: { bytes: 620 * 1024 } } } } };
  const r = evaluateBudget(report, { values: BUDGET_PRESETS.good.values, enabled: ['performance', 'lcp', 'tbt', 'cls', 'weight', 'js'] });
  assert.deepEqual(r.over.map((x) => x.key).sort(), ['js', 'lcp', 'performance']);
  assert.equal(r.checked, 6);
});
