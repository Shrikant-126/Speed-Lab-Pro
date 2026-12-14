import { test } from 'node:test';
import assert from 'node:assert/strict';
import { analyzeLazyLoading, imagesFromHtml } from '../src/analysis/lazyLoading.js';

const HTML = `<html><body>
<header><img src="/logo.png" alt="logo"></header>
<main>
  <img src="/hero.jpg" fetchpriority="high">
  <img src="/lazy-top.jpg" loading="lazy">
  ${Array.from({ length: 6 }, (_, i) => `<p>text ${i}</p>`).join('')}
  <img src="/a.jpg">
  <img src="/b.jpg" loading="lazy">
  <img class="lazyload" src="data:image/gif;base64,R0lGOD" data-src="/c.jpg">
  <img src="/d.jpg">
  <img src="https://www.facebook.com/tr?id=1" width="1" height="1">
  <noscript><img src="/ns.jpg"></noscript>
</main></body></html>`;

const req = (path, priority, transferSize = 50_000) => ({ type: 'image', url: `https://shop.example.com${path}`, priority, transferSize });

test('imagesFromHtml: skips pixels and noscript, reads lazy library sources', () => {
  const imgs = imagesFromHtml(HTML, 'https://shop.example.com/');
  assert.equal(imgs.length, 7);
  const c = imgs.find((i) => i.url?.endsWith('/c.jpg'));
  assert.ok(c.lazyLib);
});

test('analyzeLazyLoading uses LCP, Chrome priority and Lighthouse offscreen audit', () => {
  const out = analyzeLazyLoading({
    html: HTML,
    finalUrl: 'https://shop.example.com/',
    strategy: 'mobile',
    lcpImageUrl: 'https://shop.example.com/hero.jpg?width=800',
    requests: [req('/logo.png', 'High', 4000), req('/hero.jpg', 'High'), req('/lazy-top.jpg', 'High'), req('/a.jpg', 'Low', 80_000), req('/d.jpg', 'Medium', 30_000)],
    lhr: { audits: { 'offscreen-images': { details: { items: [{ url: 'https://shop.example.com/d.jpg', wastedBytes: 30_000 }] } } } },
  });
  const by = Object.fromEntries(out.items.map((i) => [i.url.split('/').pop().split('?')[0], i]));
  assert.equal(by['hero.jpg'].basis, 'lcp');
  assert.equal(by['logo.png'].aboveFold, true);
  assert.equal(by['lazy-top.jpg'].status, 'lazy-above');
  assert.equal(by['a.jpg'].status, 'not-lazy');
  assert.equal(by['d.jpg'].basis, 'lighthouse');
  assert.equal(by['c.jpg'].status === 'ok-lazy' || by['c.jpg'].status === 'lazy-above', true);
  assert.equal(out.above >= 3, true);
  assert.equal(out.aboveLazy >= 1, true);
  assert.equal(out.belowNotLazyBytes, 110_000);
  assert.equal(out.native, 2);
  assert.equal(out.library, 1);
});
