import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pageFacts, auditIssues } from '../src/net/siteAudit.js';
import { shapeCruxHistory } from '../src/net/google.js';

test('pageFacts reads title, description, canonical, h1, lang, words', () => {
  const f = pageFacts('<html lang="en"><head><title> Shop  Home </title><meta name="description" content="Best shop"><link rel="canonical" href="/"><meta name="robots" content="noindex"></head><body><h1>Welcome</h1><script>var x=1</script><p>one two three</p><img src="a.jpg"></body></html>', 'https://x.com/a');
  assert.equal(f.title, 'Shop Home');
  assert.equal(f.description, 'Best shop');
  assert.equal(f.canonical, 'https://x.com/');
  assert.equal(f.robots, 'noindex');
  assert.deepEqual(f.h1, ['Welcome']);
  assert.equal(f.lang, 'en');
  assert.equal(f.words, 4);
  assert.equal(f.imagesNoAlt, 1);
});

test('auditIssues groups duplicates and errors', () => {
  const base = { status: 200, redirects: 0, h1: ['x'], words: 500, imagesNoAlt: 0, lang: 'en', ogImage: 'a', ttfbMs: 200, description: 'd' };
  const pages = [
    { ...base, url: 'https://x.com/a', finalUrl: 'https://x.com/a', canonical: 'https://x.com/a', title: 'Same title here' },
    { ...base, url: 'https://x.com/b', finalUrl: 'https://x.com/b', canonical: 'https://x.com/b', title: 'Same title here', h1: [] },
    { url: 'https://x.com/c', status: 404, h1: [], words: 0, imagesNoAlt: 0 },
  ];
  const keys = auditIssues(pages).map((i) => `${i.key}:${i.pages.length}`);
  assert.ok(keys.includes('error:1'));
  assert.ok(keys.includes('dup-title:2'));
  assert.ok(keys.includes('dup-desc:2'));
  assert.ok(keys.includes('no-h1:1'));
});

test('shapeCruxHistory flattens weekly p75 values', () => {
  const pts = shapeCruxHistory({
    collectionPeriods: [{ firstDate: { year: 2026, month: 11, day: 1 }, lastDate: { year: 2026, month: 11, day: 28 } }],
    metrics: { largest_contentful_paint: { percentilesTimeseries: { p75s: [2600] }, histogramTimeseries: [{ densities: [0.7] }] }, cumulative_layout_shift: { percentilesTimeseries: { p75s: ['0.05'] } } },
  });
  assert.deepEqual(pts[0].end, '2026-11-28');
  assert.equal(pts[0].lcp, 2600);
  assert.equal(pts[0].cls, 0.05);
  assert.equal(pts[0].good.lcp, 0.7);
});
