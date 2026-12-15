// Google Search Console via a service account (no user OAuth needed).
// Setup: Google Cloud → enable "Google Search Console API" → create a service account → JSON key.
// Env: GSC_SERVICE_ACCOUNT = the JSON key (raw JSON or base64), GSC_ALLOWED_USERS = comma-separated
// SpeedLab login emails allowed to see Search Console data. Then add the service account email as a
// user (Restricted is enough) in each Search Console property.

import { createSign } from 'node:crypto';

const SCOPE = 'https://www.googleapis.com/auth/webmasters.readonly';
let creds;
let token = null;

export function gscCredentials() {
  if (creds !== undefined) return creds;
  const raw = (process.env.GSC_SERVICE_ACCOUNT || '').trim();
  creds = null;
  if (!raw) return creds;
  try {
    const json = JSON.parse(raw.startsWith('{') ? raw : Buffer.from(raw, 'base64').toString('utf8'));
    if (json.client_email && json.private_key) creds = { email: json.client_email, key: json.private_key.replace(/\\n/g, '\n') };
  } catch {
    creds = null;
  }
  return creds;
}

export const gscConfigured = () => !!gscCredentials();

/** Only the listed SpeedLab users may read Search Console data (one service account serves everyone). */
export function gscAllowed(user) {
  if (user?.local) return true;
  const list = (process.env.GSC_ALLOWED_USERS || '').split(',').map((s) => s.trim().toLowerCase()).filter(Boolean);
  return !!user?.email && list.includes(user.email.toLowerCase());
}

const b64url = (s) => Buffer.from(s).toString('base64').replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_');

async function accessToken() {
  if (token && token.expires > Date.now() + 60_000) return token.value;
  const c = gscCredentials();
  if (!c) throw Object.assign(new Error('Search Console is not configured (GSC_SERVICE_ACCOUNT)'), { status: 503, code: 'GSC_NOT_CONFIGURED', expose: true });
  const now = Math.floor(Date.now() / 1000);
  const unsigned = `${b64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }))}.${b64url(JSON.stringify({ iss: c.email, scope: SCOPE, aud: 'https://oauth2.googleapis.com/token', iat: now, exp: now + 3600 }))}`;
  const signature = createSign('RSA-SHA256').update(unsigned).sign(c.key).toString('base64').replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_');
  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: `${unsigned}.${signature}` }),
    signal: AbortSignal.timeout(15_000),
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(`Google sign-in for Search Console failed: ${json.error_description || json.error || res.status}`), { status: 502, expose: true });
  token = { value: json.access_token, expires: Date.now() + (json.expires_in || 3600) * 1000 };
  return token.value;
}

async function gsc(url, { method = 'GET', body } = {}) {
  const res = await fetch(url, {
    method,
    headers: { authorization: `Bearer ${await accessToken()}`, ...(body ? { 'content-type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(25_000),
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) {
    const msg = json.error?.message || `HTTP ${res.status}`;
    throw Object.assign(new Error(`Search Console: ${msg}`), { status: res.status === 403 ? 403 : 502, expose: true, code: res.status === 403 ? 'GSC_NO_ACCESS' : 'GSC_ERROR' });
  }
  return json;
}

const WM = 'https://www.googleapis.com/webmasters/v3';
const enc = encodeURIComponent;

export async function listSites() {
  const json = await gsc(`${WM}/sites`);
  return (json.siteEntry || []).filter((s) => s.permissionLevel !== 'siteUnverifiedUser');
}

/** Best property for a page: the longest matching URL-prefix property, else the domain property. */
export function matchProperty(pageUrl, sites) {
  const u = new URL(pageUrl);
  const host = u.host.replace(/^www\./, '').toLowerCase();
  const prefix = sites
    .filter((s) => !s.siteUrl.startsWith('sc-domain:') && pageUrl.toLowerCase().startsWith(s.siteUrl.toLowerCase()))
    .sort((a, b) => b.siteUrl.length - a.siteUrl.length)[0];
  if (prefix) return prefix.siteUrl;
  const domain = sites.find((s) => {
    if (!s.siteUrl.startsWith('sc-domain:')) return false;
    const d = s.siteUrl.slice(10).toLowerCase();
    return host === d || host.endsWith(`.${d}`);
  });
  return domain?.siteUrl || null;
}

const day = (d) => d.toISOString().slice(0, 10);
export function ranges(today = new Date()) {
  // Search Console data is ~2–3 days behind.
  const end = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate() - 3));
  const start = new Date(end.getTime() - 27 * 86_400_000);
  const prevEnd = new Date(start.getTime() - 86_400_000);
  const prevStart = new Date(prevEnd.getTime() - 27 * 86_400_000);
  return { current: { startDate: day(start), endDate: day(end) }, previous: { startDate: day(prevStart), endDate: day(prevEnd) } };
}

async function query(siteUrl, body) {
  const json = await gsc(`${WM}/sites/${enc(siteUrl)}/searchAnalytics/query`, { method: 'POST', body: { dataState: 'all', ...body } });
  return json.rows || [];
}
const totals = (rows) => {
  const r = rows[0];
  return r ? { clicks: r.clicks, impressions: r.impressions, ctr: r.ctr, position: r.position } : { clicks: 0, impressions: 0, ctr: 0, position: null };
};
const pageFilter = (url) => [{ filters: [{ dimension: 'page', operator: 'equals', expression: url }] }];

/** Everything shown in the Search Console tab for one page. */
export async function gscReport(pageUrl) {
  const sites = await listSites();
  const siteUrl = matchProperty(pageUrl, sites);
  if (!siteUrl) {
    return { property: null, sites: sites.map((s) => s.siteUrl), message: 'The service account has no access to a Search Console property for this website.' };
  }
  const r = ranges();
  // The page may be stored with or without the trailing slash.
  const alt = pageUrl.endsWith('/') ? pageUrl.slice(0, -1) : `${pageUrl}/`;
  let page = pageUrl;
  let pageNow = totals(await query(siteUrl, { ...r.current, dimensionFilterGroups: pageFilter(page) }));
  if (!pageNow.impressions) {
    const t = totals(await query(siteUrl, { ...r.current, dimensionFilterGroups: pageFilter(alt) }));
    if (t.impressions) {
      page = alt;
      pageNow = t;
    }
  }
  const settled = (p) => p.then((value) => ({ value }), (err) => ({ error: err.message }));
  const [pagePrev, pageDaily, pageQueries, siteNow, sitePrev, siteDaily, topPages, topQueries, inspection, sitemaps] = await Promise.all([
    query(siteUrl, { ...r.previous, dimensionFilterGroups: pageFilter(page) }).then(totals),
    query(siteUrl, { ...r.current, dimensions: ['date'], dimensionFilterGroups: pageFilter(page), rowLimit: 100 }),
    query(siteUrl, { ...r.current, dimensions: ['query'], dimensionFilterGroups: pageFilter(page), rowLimit: 25 }),
    query(siteUrl, r.current).then(totals),
    query(siteUrl, r.previous).then(totals),
    query(siteUrl, { ...r.current, dimensions: ['date'], rowLimit: 100 }),
    query(siteUrl, { ...r.current, dimensions: ['page'], rowLimit: 15 }),
    query(siteUrl, { ...r.current, dimensions: ['query'], rowLimit: 15 }),
    settled(gsc('https://searchconsole.googleapis.com/v1/urlInspection/index:inspect', { method: 'POST', body: { inspectionUrl: page, siteUrl } })),
    settled(gsc(`${WM}/sites/${enc(siteUrl)}/sitemaps`)),
  ]);
  const rows = (list, key) => list.map((x) => ({ [key]: x.keys[0], clicks: x.clicks, impressions: x.impressions, ctr: x.ctr, position: x.position }));
  const ir = inspection.value?.inspectionResult;
  return {
    property: siteUrl,
    pageUrl: page,
    range: r,
    pageStats: { current: pageNow, previous: pagePrev, daily: rows(pageDaily, 'date'), queries: rows(pageQueries, 'query') },
    site: { current: siteNow, previous: sitePrev, daily: rows(siteDaily, 'date'), pages: rows(topPages, 'page'), queries: rows(topQueries, 'query') },
    inspection: ir
      ? {
          verdict: ir.indexStatusResult?.verdict || null,
          coverageState: ir.indexStatusResult?.coverageState || null,
          indexingState: ir.indexStatusResult?.indexingState || null,
          robotsTxtState: ir.indexStatusResult?.robotsTxtState || null,
          pageFetchState: ir.indexStatusResult?.pageFetchState || null,
          lastCrawlTime: ir.indexStatusResult?.lastCrawlTime || null,
          crawledAs: ir.indexStatusResult?.crawledAs || null,
          googleCanonical: ir.indexStatusResult?.googleCanonical || null,
          userCanonical: ir.indexStatusResult?.userCanonical || null,
          sitemaps: ir.indexStatusResult?.sitemap || [],
          referringUrls: (ir.indexStatusResult?.referringUrls || []).slice(0, 5),
          richResults: ir.richResultsResult
            ? { verdict: ir.richResultsResult.verdict, items: (ir.richResultsResult.detectedItems || []).map((d) => ({ type: d.richResultType, issues: (d.items || []).flatMap((i) => (i.issues || []).map((x) => `${x.severity}: ${x.issueMessage}`)) })) }
            : null,
          link: ir.inspectionResultLink || null,
        }
      : null,
    inspectionError: inspection.error || null,
    sitemaps: (sitemaps.value?.sitemap || []).map((s) => ({
      path: s.path,
      lastSubmitted: s.lastSubmitted || null,
      lastDownloaded: s.lastDownloaded || null,
      isPending: !!s.isPending,
      errors: Number(s.errors || 0),
      warnings: Number(s.warnings || 0),
      submitted: (s.contents || []).reduce((n, c) => n + Number(c.submitted || 0), 0),
    })),
    sitemapsError: sitemaps.error || null,
  };
}
