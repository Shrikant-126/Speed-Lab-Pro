import { test } from 'node:test';
import assert from 'node:assert/strict';
import { verifyTracking, decodeGcs } from '../src/analysis/tracking.js';

const r = (url, startMs = 100, statusCode = 204) => ({ url, startMs, statusCode });

test('decodeGcs', () => {
  assert.deepEqual(decodeGcs('G100'), { ad_storage: 'denied', analytics_storage: 'denied' });
  assert.deepEqual(decodeGcs('G111'), { ad_storage: 'granted', analytics_storage: 'granted' });
  assert.equal(decodeGcs('x'), null);
});

test('verifyTracking: GA4 sending, duplicate page_view, GTM not loaded, Meta loaded without hit', () => {
  const out = verifyTracking({
    analytics: { gtm: ['GTM-AAAA111'], ga4: ['G-ABC1234', 'G-OLD9999'], fbPixel: ['123456789012'] },
    requests: [
      r('https://www.googletagmanager.com/gtag/js?id=G-ABC1234', 50, 200),
      r('https://region1.google-analytics.com/g/collect?v=2&tid=G-ABC1234&en=page_view&gcs=G100', 300),
      r('https://region1.google-analytics.com/g/collect?v=2&tid=G-ABC1234&en=page_view&gcs=G100', 320),
      r('https://connect.facebook.net/en_US/fbevents.js', 80, 200),
    ],
  });
  const by = Object.fromEntries(out.tools.map((t) => [t.key, t]));
  assert.equal(by.ga4.status, 'sending');
  assert.equal(by.ga4.duplicates[0].count, 2);
  assert.equal(by.gtm.status, 'not-loaded');
  assert.equal(by.meta.status, 'loaded-no-hit');
  assert.equal(out.consent.decoded.analytics_storage, 'denied');
  const titles = out.findings.map((f) => f.title).join(' | ');
  assert.match(titles, /page_view sent 2× for G-ABC1234/);
  assert.match(titles, /G-OLD9999 found in the HTML but sent no hit/);
  assert.match(titles, /Google Tag Manager: found in the HTML but not loaded/);
});
