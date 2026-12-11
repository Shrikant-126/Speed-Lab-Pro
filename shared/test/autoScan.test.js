import { test } from 'node:test';
import assert from 'node:assert/strict';
import { nextRunAt, evaluateResult, buildEmail } from '../../server/src/lib/autoScan.js';
import { budgetFor } from '../src/budget.js';

test('nextRunAt: daily = next UTC midnight, weekly = next matching weekday', () => {
  const thu = new Date('2026-12-10T15:30:00Z'); // Thursday
  assert.equal(nextRunAt({ frequency: 'daily' }, thu), '2026-12-11T00:00:00.000Z');
  assert.equal(nextRunAt({ frequency: 'weekly', weekday: 1 }, thu), '2026-12-14T00:00:00.000Z'); // Monday
  assert.equal(nextRunAt({ frequency: 'weekly', weekday: 4 }, thu), '2026-12-17T00:00:00.000Z'); // never the same day
  assert.equal(nextRunAt({ frequency: 'weekly', weekday: 5 }, thu), '2026-12-11T00:00:00.000Z');
});

const report = (score, extra = {}) => ({
  url: 'https://shop.example.com/',
  finalUrl: 'https://shop.example.com/',
  strategy: 'mobile',
  scores: { performance: score },
  lab: { lcp: { value: 4200 }, cls: { value: 0.02 }, tbt: { value: 350 } },
  resources: { summary: { bytes: 3e6, byType: { js: { bytes: 900 * 1024 } } } },
  issues: [{ title: 'Reduce unused <JavaScript>' }],
  ...extra,
});

test('evaluateResult: score drop, budget and improvement alerts', () => {
  const custom = budgetFor({ 'shop.example.com': { values: { lcp: 2500 }, enabled: ['lcp', 'js'] } }, 'shop.example.com');
  const drop = evaluateResult({ report: report(60), prev: { performance: 75 }, budget: custom, threshold: 5 });
  assert.deepEqual(drop.alerts.map((a) => [a.kind, a.severity]), [['score-drop', 'critical'], ['budget', 'warn']]);
  assert.equal(drop.delta, -15);
  assert.deepEqual(drop.over.map((o) => o.key), ['lcp', 'js']);

  // Default (not custom) budget never creates budget alerts; small changes are ignored.
  const quiet = evaluateResult({ report: report(73), prev: { performance: 75 }, budget: budgetFor({}, 'shop.example.com') });
  assert.equal(quiet.alerts.length, 0);

  const up = evaluateResult({ report: report(90), prev: { performance: 70 }, budget: null });
  assert.deepEqual(up.alerts.map((a) => a.kind), ['improved']);

  const first = evaluateResult({ report: report(50), prev: null, budget: null });
  assert.equal(first.delta, null);
  assert.equal(first.alerts.length, 0);
});

test('buildEmail escapes content and flags problems', () => {
  const r = report(60);
  const ev = evaluateResult({ report: r, prev: { performance: 80 }, budget: null });
  const mail = buildEmail({ siteUrl: 'https://shop.example.com/', projectName: 'Shop', results: [{ strategy: 'mobile', report: r, scanId: 'abc', ...ev }, { strategy: 'desktop', error: 'Timeout', alerts: [] }] });
  assert.ok(mail.problems);
  assert.match(mail.subject, /Shop – mobile 60, desktop failed/);
  assert.ok(mail.html.includes('Reduce unused &lt;JavaScript&gt;'));
  assert.ok(mail.html.includes('/history?open=abc'));
  assert.ok(mail.html.includes('▼ -20 vs last scan'));
  assert.ok(mail.html.includes('#c5221f')); // poor LCP 4.2 s is red
  const ok = buildEmail({ siteUrl: 'https://x.com', results: [{ strategy: 'mobile', report: report(95), alerts: [], delta: 1 }] });
  assert.equal(ok.problems, false);
});

test('parseEmails: comma list, dedupe, invalid and limit', async () => {
  const { parseEmails } = await import('../../server/src/lib/email.js');
  assert.deepEqual(parseEmails('A@x.com, b@y.org; a@x.com').valid, ['a@x.com', 'b@y.org']);
  assert.deepEqual(parseEmails('ok@x.com, nope').invalid, ['nope']);
  assert.equal(parseEmails('').valid.length, 0);
  assert.ok(parseEmails('1@a.com,2@a.com,3@a.com,4@a.com,5@a.com,6@a.com').tooMany);
});
