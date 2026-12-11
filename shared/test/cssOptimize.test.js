import { test } from 'node:test';
import assert from 'node:assert/strict';
import { optimizeCss, extractStylesheets, criticalHtmlSnippet } from '../src/codegen/cssOptimize.js';

const body =
  '<header class="site-header"><nav class="menu"><a class="logo" href="/">L</a></nav></header>' +
  '<section class="hero"><h1 class="hero__title">Hi</h1></section>' +
  Array.from({ length: 600 }, (_, i) => `<div class="card"><p class="text">Item ${i} lorem ipsum dolor</p></div>`).join('') +
  '<footer class="site-footer"><p class="copy">c</p></footer>';
const html = `<!doctype html><html><head><link rel="stylesheet" href="/css/s.css"><link rel="preload" as="style" href="https://cdn.ex.com/x.css"><link rel="stylesheet" media="print" href="/p.css"></head><body>${body}</body></html>`;
const css = `@import url(x.css);
body{font-family:"Open Sans",sans-serif}
@font-face{font-family:"Open Sans";src:url(../fonts/os.woff2)}
@font-face{font-family:"Never";src:url(n.woff2)}
.site-header{background:url(img/bg.png)}.menu a:hover{color:red}.hero__title::before{content:""}
.hero{animation:fade 1s}@keyframes fade{from{opacity:0}}@keyframes spin{to{opacity:1}}
.card{padding:1px}.site-footer{color:#999}.never-used{color:blue}.widget .missing{color:green}
.is-open{display:block}.menu.open{x:1}.my-widget{x:2}
@media (max-width:600px){.hero{padding:0}.nothing{margin:0}}`;

test('extractStylesheets finds linked and preloaded CSS in order', () => {
  const s = extractStylesheets(html, 'https://ex.com/page/');
  assert.deepEqual(s.map((x) => x.url), ['https://ex.com/css/s.css', 'https://cdn.ex.com/x.css', 'https://ex.com/p.css']);
  assert.equal(s[0].renderBlocking, true);
  assert.equal(s[1].renderBlocking, false);
  assert.equal(s[2].renderBlocking, false);
});

test('purge removes unused rules but keeps states, JS classes and used fonts', () => {
  const r = optimizeCss({ html, sheets: [{ url: 'https://ex.com/css/s.css', css }], safelist: ['my-widget'] });
  const out = r.files[0].css;
  for (const keep of ['.menu a:hover', '.hero__title::before', '.card{', '.site-footer', '.is-open', '.menu.open', '.my-widget', '"Open Sans"', '@keyframes fade', 'url(../fonts/os.woff2)']) {
    assert.ok(out.includes(keep), `kept ${keep}`);
  }
  for (const drop of ['.never-used', '.missing', 'Never', '@keyframes spin', '.nothing']) assert.ok(!out.includes(drop), `removed ${drop}`);
  assert.ok(r.files[0].removedBytes > 0);
});

test('critical CSS covers the first screen only and is safe to inline', () => {
  const r = optimizeCss({ html, sheets: [{ url: 'https://ex.com/css/s.css', css }] });
  const c = r.critical.css;
  assert.ok(c.includes('.site-header') && c.includes('.hero') && c.includes('.card'));
  assert.ok(!c.includes('.site-footer'), 'footer is not above the fold');
  assert.ok(c.includes('url(https://ex.com/css/img/bg.png)'), 'urls made absolute');
  assert.ok(!c.includes('@import') && !c.includes('@font-face'), 'no @import / @font-face inlined');
  const snippet = criticalHtmlSnippet(c, ['https://ex.com/css/s.css']);
  assert.match(snippet, /<style id="critical-css">/);
  assert.match(snippet, /rel="preload" href="https:\/\/ex.com\/css\/s.css" as="style" onload=/);
  assert.match(snippet, /<noscript><link rel="stylesheet"/);
});

test('JavaScript-rendered shells get a warning', () => {
  const r = optimizeCss({ html: '<html><body><div id="root"></div><script src="/app.js"></script></body></html>', sheets: [{ url: 'https://ex.com/a.css', css: '.x{color:red}' }] });
  assert.ok(r.warnings.some((w) => /built by JavaScript/.test(w)));
});
