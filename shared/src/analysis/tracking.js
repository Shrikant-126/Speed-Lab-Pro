// Tracking verification: did the tags actually SEND data during the test page load?
// Reads the network requests Chrome made in the scan (report.resources.requests) and the IDs
// found in the HTML (report.seo.analytics). Pure function – used in the browser and on the server.

const qp = (url) => {
  try {
    return new URL(url).searchParams;
  } catch {
    return new URLSearchParams();
  }
};

/** Consent Mode "gcs" parameter: G1[ad_storage][analytics_storage] – 1 granted, 0 denied, - not set. */
export function decodeGcs(gcs) {
  const m = /^G1([01-])([01-])$/.exec(gcs || '');
  if (!m) return null;
  const v = (c) => (c === '1' ? 'granted' : c === '0' ? 'denied' : 'not set');
  return { ad_storage: v(m[1]), analytics_storage: v(m[2]) };
}

const TOOLS = [
  {
    key: 'gtm',
    label: 'Google Tag Manager',
    script: /googletagmanager\.com\/gtm\.js/i,
    hit: null,
    idOf: (u) => qp(u).get('id'),
  },
  {
    key: 'ga4',
    label: 'Google Analytics 4',
    script: /googletagmanager\.com\/gtag\/js\?id=G-/i,
    hit: /(google-analytics\.com|analytics\.google\.com)\/(g\/collect|.*\/g\/collect)|\/g\/collect\?v=2/i,
    idOf: (u) => qp(u).get('tid') || qp(u).get('id'),
  },
  {
    key: 'gads',
    label: 'Google Ads',
    script: /googletagmanager\.com\/gtag\/js\?id=AW-/i,
    hit: /googleads\.g\.doubleclick\.net\/pagead\/(viewthroughconversion|conversion)|google\.com\/pagead\/1p-(user-list|conversion)|googleadservices\.com\/pagead\/conversion/i,
    idOf: (u) => {
      const m = /\/(?:viewthroughconversion|conversion|1p-user-list|1p-conversion)\/(\d+)/.exec(u);
      return m ? `AW-${m[1]}` : null;
    },
  },
  {
    key: 'meta',
    label: 'Meta (Facebook) Pixel',
    script: /connect\.facebook\.net\/.*\/fbevents\.js/i,
    hit: /facebook\.com\/tr\/?\?/i,
    idOf: (u) => qp(u).get('id'),
    eventOf: (u) => qp(u).get('ev'),
  },
  {
    key: 'clarity',
    label: 'Microsoft Clarity',
    script: /clarity\.ms\/tag\//i,
    hit: /clarity\.ms\/collect/i,
    idOf: (u) => (/clarity\.ms\/tag\/([a-z0-9]+)/i.exec(u) || [])[1] || null,
  },
  {
    key: 'hotjar',
    label: 'Hotjar',
    script: /static\.hotjar\.com\/c\/hotjar-/i,
    hit: /(in|vc|metrics)\.hotjar\.(com|io)|content\.hotjar\.io/i,
    idOf: (u) => (/hotjar-(\d+)\.js/.exec(u) || [])[1] || null,
  },
  {
    key: 'tiktok',
    label: 'TikTok Pixel',
    script: /analytics\.tiktok\.com\/i18n\/pixel/i,
    hit: /analytics\.tiktok\.com\/api\/v2\/pixel/i,
    idOf: (u) => qp(u).get('sdkid'),
  },
  {
    key: 'linkedin',
    label: 'LinkedIn Insight',
    script: /snap\.licdn\.com\/li\.lms-analytics/i,
    hit: /px\.ads\.linkedin\.com\/(collect|attribution_trigger)/i,
    idOf: (u) => qp(u).get('pid'),
  },
];

const ok = (r) => !r.statusCode || (r.statusCode >= 200 && r.statusCode < 400);

/**
 * @param {{ requests?: object[], analytics?: object }} input
 * @returns {{ observed: boolean, tools: object[], consent: object|null, findings: object[] }}
 */
export function verifyTracking({ requests = [], analytics = {} } = {}) {
  const observed = requests.length > 0;
  const a = analytics || {};
  const detected = {
    gtm: a.gtm || [],
    ga4: a.ga4 || [],
    gads: a.ads || [],
    meta: a.fbPixel || [],
    clarity: a.clarity || [],
    hotjar: a.hotjar || [],
    tiktok: a.tiktok ? ['(found)'] : [],
    linkedin: a.linkedin ? ['(found)'] : [],
  };

  const gcsSeen = new Set();
  const tools = [];
  for (const t of TOOLS) {
    const scripts = requests.filter((r) => t.script.test(r.url));
    const hits = t.hit ? requests.filter((r) => t.hit.test(r.url)) : [];
    const ids = detected[t.key] || [];
    if (!scripts.length && !hits.length && !ids.length) continue;

    const hitRows = hits.map((r) => {
      const p = qp(r.url);
      const gcs = p.get('gcs');
      if (gcs) gcsSeen.add(gcs);
      return {
        id: t.idOf(r.url),
        event: t.key === 'ga4' ? p.get('en') || '(batched events)' : t.eventOf ? t.eventOf(r.url) : null,
        gcs: gcs || null,
        status: r.statusCode ?? null,
        ok: ok(r),
        atMs: r.startMs ?? null,
      };
    });
    const loadedIds = [...new Set(scripts.map((r) => t.idOf(r.url)).filter(Boolean))];
    const sent = hitRows.filter((h) => h.ok);

    let status;
    if (t.key === 'gtm') status = scripts.length ? 'loaded' : ids.length ? 'not-loaded' : 'loaded';
    else if (sent.length) status = 'sending';
    else if (hitRows.length) status = 'failed';
    else if (scripts.length) status = 'loaded-no-hit';
    else status = 'not-loaded';

    // Same event sent twice for the same ID (e.g. GA4 page_view from gtag.js AND from GTM).
    const counts = new Map();
    for (const h of sent) {
      if (!h.event || h.event === '(batched events)') continue;
      const k = `${h.id}|${h.event}`;
      counts.set(k, (counts.get(k) || 0) + 1);
    }
    const duplicates = [...counts].filter(([k, n]) => n > 1 && /page_?view|PageView/i.test(k)).map(([k, n]) => ({ id: k.split('|')[0], event: k.split('|')[1], count: n }));

    const firstAt = [...scripts, ...hits].map((r) => r.startMs).filter((x) => typeof x === 'number');
    tools.push({
      key: t.key,
      label: t.label,
      idsInHtml: ids.filter((x) => x !== '(found)'),
      loadedIds,
      hitIds: [...new Set(sent.map((h) => h.id).filter(Boolean))],
      scripts: scripts.length,
      hits: hitRows.slice(0, 30),
      sent: sent.length,
      status,
      duplicates,
      firstAtMs: firstAt.length ? Math.min(...firstAt) : null,
    });
  }

  const gcs = [...gcsSeen];
  const consent = gcs.length ? { gcs, decoded: decodeGcs(gcs[0]) } : null;

  const findings = [];
  const add = (severity, title, detail) => findings.push({ severity, title, detail });
  if (!observed) add('info', 'No network data in this scan', 'Tracking can only be verified from scans that include the network requests – run a new scan.');
  for (const t of tools) {
    if (t.status === 'sending') add('pass', `${t.label} is sending data`, `${t.sent} hit${t.sent > 1 ? 's' : ''}${t.hitIds.length ? ` for ${t.hitIds.join(', ')}` : ''}${t.hits[0]?.event ? ` (first event: ${t.hits[0].event})` : ''}.`);
    if (t.status === 'loaded' && t.key === 'gtm') add('pass', 'Google Tag Manager loaded', `Container${t.loadedIds.length > 1 ? 's' : ''} ${t.loadedIds.join(', ') || t.idsInHtml.join(', ')} requested during the page load.`);
    if (t.status === 'not-loaded' && observed) {
      add('warn', `${t.label}: found in the HTML but not loaded during the test`, `ID${t.idsInHtml.length > 1 ? 's' : ''} ${t.idsInHtml.join(', ') || '(found)'} – the script was never requested. It may be delayed until the first interaction (the test does not click or scroll), blocked until cookie consent, or broken.`);
    }
    if (t.status === 'loaded-no-hit') add('warn', `${t.label}: script loaded but no data was sent`, 'The library downloaded, but no tracking hit followed during the test. Typical causes: waiting for cookie consent, a tag fired only on interaction, or a configuration error.');
    if (t.status === 'failed') add('fail', `${t.label}: tracking requests failed`, `Hits were sent but returned an error status (${[...new Set(t.hits.map((h) => h.status))].join(', ')}).`);
    for (const d of t.duplicates) add('fail', `${t.label}: ${d.event} sent ${d.count}× for ${d.id}`, 'The same page view was recorded more than once – usually gtag.js on the page AND the same tag inside GTM. Sessions and page views are inflated; remove one of them.');
    if (t.key === 'ga4') {
      const notSending = t.idsInHtml.filter((id) => !t.hitIds.includes(id));
      if (t.sent && notSending.length) add('warn', `GA4 ${notSending.join(', ')} found in the HTML but sent no hit`, 'Another GA4 ID sent data, these did not – check whether they are old properties that can be removed.');
    }
  }
  if (consent?.decoded) {
    const d = consent.decoded;
    add(
      d.analytics_storage === 'denied' ? 'info' : 'pass',
      `Consent Mode: analytics_storage ${d.analytics_storage}, ad_storage ${d.ad_storage}`,
      d.analytics_storage === 'denied'
        ? 'Before consent Google tags send cookieless pings only (correct for EU visitors). After “Accept” the next hits should show gcs=G111.'
        : 'Hits were sent with this consent state (gcs=' + consent.gcs.join(', ') + ').',
    );
  } else if (tools.some((t) => t.key === 'ga4' && t.sent)) {
    add('info', 'No Consent Mode signal on the GA4 hits', 'Hits carry no gcs parameter, so Consent Mode v2 is not active. Required for visitors from the EEA/UK when you use Google Ads or GA4 audiences.');
  }
  return { observed, tools, consent, findings };
}
