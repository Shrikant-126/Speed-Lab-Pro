import { test } from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { buildStandaloneJs, parseSnippet } from '../src/codegen/jsDelay.js';
import { buildDelayCode } from '../src/codegen/delayLoader.js';

const GA = `<!-- Google tag -->
<script async src="https://www.googletagmanager.com/gtag/js?id=G-ABC123"></script>
<script>
  window.dataLayer = window.dataLayer || [];
  function gtag(){dataLayer.push(arguments);}
  gtag('js', new Date());
  gtag('config', 'G-ABC123');
</script>
<script type="application/ld+json">{"@type":"Organization"}</script>
<noscript><img src="x.gif"></noscript>`;

test('parseSnippet keeps order, skips JSON-LD and warns about other HTML', () => {
  const { steps, warnings } = parseSnippet(GA);
  assert.equal(steps.length, 2);
  assert.equal(steps[0].src, 'https://www.googletagmanager.com/gtag/js?id=G-ABC123');
  assert.match(steps[1].code, /function gtag/);
  assert.equal(warnings.length, 2);
  assert.deepEqual(parseSnippet('console.log(1)').steps, [{ code: 'console.log(1)' }]);
});

// Tiny fake browser to run the generated code.
function fakeBrowser() {
  const listeners = {};
  const appended = [];
  const timers = [];
  const ctx = {
    addEventListener: (e, fn) => ((listeners[e] ||= []).push(fn)),
    removeEventListener: (e, fn) => { listeners[e] = (listeners[e] || []).filter((f) => f !== fn); },
    setTimeout: (fn, ms) => { timers.push({ fn, ms }); return timers.length; },
    clearTimeout: () => {},
    document: {
      readyState: 'complete',
      head: { appendChild: (s) => { appended.push(s); if (s.text) vm.runInContext(s.text, ctx); } },
      createElement: () => ({ setAttribute(k, v) { this[k] = v; } }),
      addEventListener() {},
    },
  };
  ctx.globalThis = ctx;
  ctx.window = ctx; // like a browser: window is the global object
  vm.createContext(ctx);
  return { ctx, listeners, appended, timers, fire: (e) => (listeners[e] || []).slice().forEach((f) => f()) };
}

test('generated code waits for interaction, loads files in order and keeps gtag global', () => {
  const out = buildStandaloneJs(GA, { trigger: 'interaction', events: ['scroll', 'keydown'], fallbackMs: 4000 });
  assert.ok(!/SpeedLabDelay/.test(out.js));
  const b = fakeBrowser();
  vm.runInContext(out.js, b.ctx);
  assert.equal(b.appended.length, 0); // nothing before interaction
  assert.equal(b.timers[0].ms, 4000); // fallback armed
  b.fire('scroll');
  assert.equal(b.appended.length, 1); // gtag.js requested first
  assert.equal(b.appended[0].src, 'https://www.googletagmanager.com/gtag/js?id=G-ABC123');
  b.appended[0].onload(); // file loaded → inline code runs
  assert.equal(typeof b.ctx.gtag, 'function');
  assert.equal(b.ctx.dataLayer.length, 2);
  b.fire('keydown'); // runs only once
  assert.equal(b.appended.length, 2);
});

test('timeout trigger and HTML-safe output', () => {
  const out = buildStandaloneJs('var a = "</script><!--";', { trigger: 'timeout', delayMs: 2500 });
  assert.ok(!out.html.slice(0, -10).includes('</script><!--'));
  const b = fakeBrowser();
  vm.runInContext(out.js, b.ctx);
  assert.equal(b.timers[0].ms, 2500);
  b.timers[0].fn();
  assert.equal(b.ctx.a, '</script><!--');
});

test('delay builder: several GTM containers give one noscript step', () => {
  const items = ['GTM-AAAA111', 'GTM-BBBB222'].map((id) => ({ key: 'gtm', id }));
  assert.equal(buildDelayCode(items).placement.length, 3);
  assert.equal(buildDelayCode(items, { consentMode: true }).placement.length, 4);
});
