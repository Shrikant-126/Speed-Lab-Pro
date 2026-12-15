// Extra SEO tabs: tracking verification (from the scan's network requests), Google Search Console,
// real-user history (CrUX History API) and a site-wide SEO audit (sitemap crawl).

import { useEffect, useMemo, useState } from 'react';
import { ResponsiveContainer, LineChart, Line, XAxis, YAxis, Tooltip, ReferenceLine, CartesianGrid } from 'recharts';
import { Radar, Search, Globe2, CheckCircle2, AlertTriangle, XCircle, Info, ExternalLink, Download, KeyRound, ShieldCheck } from 'lucide-react';
import { verifyTracking } from '@speedlab/shared/tracking';
import { METRICS, rateMetric } from '@speedlab/shared/thresholds';
import { formatMetric, shortUrl } from '@speedlab/shared/format';
import { api, downloadText } from '../lib/api.js';
import { Card, CardHeader, Button, Badge, Notice, Stat, Tabs, ErrorState, RATING_COLOR, cx } from './ui.jsx';

const FIND = {
  pass: { icon: CheckCircle2, cls: 'text-emerald-500' },
  warn: { icon: AlertTriangle, cls: 'text-amber-500' },
  fail: { icon: XCircle, cls: 'text-red-500' },
  info: { icon: Info, cls: 'text-sky-500' },
};

function Findings({ items }) {
  if (!items.length) return null;
  return (
    <div className="divide-y divide-slate-100 dark:divide-white/[0.05]">
      {items.map((f, i) => {
        const F = FIND[f.severity] || FIND.info;
        return (
          <div key={i} className="flex gap-3 px-5 py-3">
            <F.icon size={18} className={cx('mt-0.5 shrink-0', F.cls)} />
            <div className="min-w-0">
              <p className="font-medium text-slate-900 dark:text-white">{f.title}</p>
              <p className="text-sm text-slate-500 dark:text-slate-400">{f.detail}</p>
            </div>
          </div>
        );
      })}
    </div>
  );
}

const TH = 'px-4 py-2 text-left text-[11px] font-semibold uppercase tracking-wider text-slate-500';
const TD = 'px-4 py-2 align-top text-sm text-slate-700 dark:text-slate-300';

/* ------------------------------------------------------------------ tracking verification */

const TRACK_STATUS = {
  sending: { label: 'Sending data', tone: 'green' },
  loaded: { label: 'Loaded', tone: 'green' },
  'loaded-no-hit': { label: 'Loaded – no hit', tone: 'amber' },
  'not-loaded': { label: 'Not loaded', tone: 'amber' },
  failed: { label: 'Hits failed', tone: 'red' },
};

export function TrackingVerification({ report }) {
  const v = useMemo(() => verifyTracking({ requests: report.resources?.requests || [], analytics: report.seo?.analytics || {} }), [report]);
  return (
    <div className="space-y-4">
      <Notice>
        Checks the network requests recorded during the test: was each tag <b>loaded</b>, and did it really <b>send a hit</b> (GA4 collect, Ads
        conversion, Meta pixel …)? The test does not click, scroll or accept cookies – tags delayed until interaction or consent show as “Not loaded”.
      </Notice>
      <Card>
        <CardHeader title="Tracking tools" subtitle={v.tools.length ? `${v.tools.length} tool${v.tools.length > 1 ? 's' : ''} found` : 'No analytics or ad tags found'} icon={Radar} />
        {v.tools.length ? (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[640px]">
              <thead className="border-b border-slate-100 dark:border-white/[0.05]">
                <tr><th className={TH}>Tool</th><th className={TH}>Status</th><th className={TH}>IDs</th><th className={TH}>Hits</th><th className={TH}>Events</th><th className={TH}>First request</th></tr>
              </thead>
              <tbody>
                {v.tools.map((t) => {
                  const S = TRACK_STATUS[t.status] || TRACK_STATUS.loaded;
                  const ids = [...new Set([...t.loadedIds, ...t.hitIds, ...t.idsInHtml])];
                  const events = [...new Set(t.hits.map((h) => h.event).filter(Boolean))];
                  return (
                    <tr key={t.key} className="border-b border-slate-100 last:border-0 dark:border-white/[0.05]">
                      <td className={cx(TD, 'font-medium text-slate-900 dark:text-white')}>{t.label}</td>
                      <td className={TD}><Badge tone={S.tone}>{S.label}</Badge></td>
                      <td className={cx(TD, 'font-mono text-xs')}>{ids.join(', ') || '—'}</td>
                      <td className={TD}>{t.hits.length ? `${t.sent}/${t.hits.length} OK` : '—'}</td>
                      <td className={cx(TD, 'text-xs')}>{events.join(', ') || '—'}</td>
                      <td className={TD}>{t.firstAtMs !== null ? `${Math.round(t.firstAtMs)} ms` : '—'}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="p-5 text-sm text-slate-500">No Google Tag Manager, GA4, Google Ads, Meta, Clarity, Hotjar, TikTok or LinkedIn tag was found in the HTML or the network requests.</p>
        )}
      </Card>
      {v.consent && (
        <Card>
          <CardHeader title="Consent Mode v2 (from the hits)" subtitle={`gcs=${v.consent.gcs.join(', ')}`} icon={ShieldCheck} />
          <div className="flex flex-wrap gap-2 p-5">
            <Badge tone={v.consent.decoded?.analytics_storage === 'granted' ? 'green' : 'amber'}>analytics_storage: {v.consent.decoded?.analytics_storage}</Badge>
            <Badge tone={v.consent.decoded?.ad_storage === 'granted' ? 'green' : 'amber'}>ad_storage: {v.consent.decoded?.ad_storage}</Badge>
          </div>
        </Card>
      )}
      <Card>
        <CardHeader title="Findings" subtitle="Problems first – each with what to check" />
        <Findings items={[...v.findings].sort((a, b) => ['fail', 'warn', 'info', 'pass'].indexOf(a.severity) - ['fail', 'warn', 'info', 'pass'].indexOf(b.severity))} />
        {!v.findings.length && <p className="p-5 text-sm text-slate-500">Nothing to report.</p>}
      </Card>
    </div>
  );
}

/* ------------------------------------------------------------------ Google Search Console */

const pct = (x) => `${(x * 100).toFixed(1)}%`;
function Delta({ now, prev, invert, fmt = (x) => x.toLocaleString() }) {
  if (prev === null || prev === undefined || now === null || now === undefined || !prev) return null;
  const d = (now - prev) / prev;
  const up = d > 0;
  const good = invert ? !up : up;
  if (Math.abs(d) < 0.005) return <span className="text-xs text-slate-400">no change</span>;
  return <span className={cx('text-xs font-medium', good ? 'text-emerald-600' : 'text-red-500')}>{up ? '▲' : '▼'} {Math.abs(d * 100).toFixed(0)}% vs {fmt(prev)}</span>;
}

function GscTotals({ now, prev, title }) {
  return (
    <div>
      <p className="mb-2 text-sm font-semibold text-slate-700 dark:text-slate-200">{title}</p>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Stat label="Clicks" value={now.clicks.toLocaleString()} hint={<Delta now={now.clicks} prev={prev.clicks} />} accent="blue" />
        <Stat label="Impressions" value={now.impressions.toLocaleString()} hint={<Delta now={now.impressions} prev={prev.impressions} />} accent="pink" />
        <Stat label="CTR" value={pct(now.ctr)} hint={<Delta now={now.ctr} prev={prev.ctr} fmt={pct} />} accent="green" />
        <Stat label="Avg. position" value={now.position ? now.position.toFixed(1) : '—'} hint={<Delta now={now.position} prev={prev.position} invert fmt={(x) => x.toFixed(1)} />} accent="amber" />
      </div>
    </div>
  );
}

function GscTable({ rows, keyName, label }) {
  if (!rows?.length) return <p className="p-5 text-sm text-slate-500">No data in the last 28 days.</p>;
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[560px]">
        <thead className="border-b border-slate-100 dark:border-white/[0.05]">
          <tr><th className={TH}>{label}</th><th className={TH}>Clicks</th><th className={TH}>Impr.</th><th className={TH}>CTR</th><th className={TH}>Position</th></tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r[keyName]} className="border-b border-slate-100 last:border-0 dark:border-white/[0.05]">
              <td className={cx(TD, 'max-w-[380px] break-all')}>{keyName === 'page' ? shortUrl(r.page, 80) : r[keyName]}</td>
              <td className={TD}>{r.clicks.toLocaleString()}</td>
              <td className={TD}>{r.impressions.toLocaleString()}</td>
              <td className={TD}>{pct(r.ctr)}</td>
              <td className={TD}>{r.position.toFixed(1)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function GscSetup({ status }) {
  if (status.configured && !status.allowed) {
    return (
      <Notice tone="warn">
        Search Console is connected on this server, but your account is not in <code>GSC_ALLOWED_USERS</code>. Ask the admin to add your login
        email to that Vercel variable and redeploy.
      </Notice>
    );
  }
  return (
    <Card>
      <CardHeader title="Connect Google Search Console" subtitle="One-time setup by the admin (about 10 minutes)" icon={KeyRound} />
      <ol className="list-decimal space-y-2 p-5 pl-10 text-sm text-slate-600 dark:text-slate-300">
        <li>Open <a className="text-brand-600 underline" href="https://console.cloud.google.com/" target="_blank" rel="noopener noreferrer">Google Cloud Console</a> → create (or pick) a project.</li>
        <li>APIs &amp; Services → Library → enable <b>Google Search Console API</b>.</li>
        <li>IAM &amp; Admin → Service accounts → <b>Create service account</b> (no roles needed) → Keys → Add key → JSON. A .json file downloads – keep it private.</li>
        <li>Vercel → Settings → Environment Variables: <code>GSC_SERVICE_ACCOUNT</code> = the whole content of the JSON file, and <code>GSC_ALLOWED_USERS</code> = the login emails allowed to see the data (comma separated).</li>
        <li>Search Console → your property → Settings → Users and permissions → <b>Add user</b> → the service account email (…@….iam.gserviceaccount.com) → Restricted.</li>
        <li>Redeploy on Vercel and reopen this tab.</li>
      </ol>
    </Card>
  );
}

export function SearchConsole({ report }) {
  const [status, setStatus] = useState(null);
  const [data, setData] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [scope, setScope] = useState('page');

  useEffect(() => {
    let live = true;
    api('/gsc/status').then((s) => live && setStatus(s), (e) => live && setError(e.message));
    return () => {
      live = false;
    };
  }, []);

  const load = async () => {
    setBusy(true);
    setError(null);
    try {
      setData(await api('/gsc/report', { method: 'POST', body: { url: report.finalUrl } }));
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };
  useEffect(() => {
    if (status?.configured && status.allowed && !data && !busy) load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [status]);

  if (error && !data) return <ErrorState title="Search Console" message={error} onRetry={status?.allowed ? load : undefined} />;
  if (!status) return <p className="p-5 text-sm text-slate-500">Checking the Search Console connection…</p>;
  if (!status.configured || !status.allowed) return <GscSetup status={status} />;
  if (busy || !data) return <p className="p-5 text-sm text-slate-500">Loading Search Console data (last 28 days)…</p>;
  if (!data.property) {
    return (
      <Notice tone="warn">
        {data.message} Add <b>{status.serviceAccount}</b> as a user of this website’s property in Search Console.
        {data.sites?.length ? ` Properties it can see: ${data.sites.join(', ')}.` : ''}
      </Notice>
    );
  }
  const s = scope === 'page' ? data.pageStats : data.site;
  const ins = data.inspection;
  const fmtDay = (d) => d.slice(5);
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-slate-500">
          Property <b>{data.property}</b> · {data.range.current.startDate} → {data.range.current.endDate} (compared with the 28 days before)
        </p>
        <Tabs tabs={[{ key: 'page', label: 'This page' }, { key: 'site', label: 'Whole site' }]} value={scope} onChange={setScope} />
      </div>
      <GscTotals now={s.current} prev={s.previous} title={scope === 'page' ? shortUrl(data.pageUrl, 90) : 'All pages'} />
      <Card>
        <CardHeader title="Clicks & impressions per day" icon={Search} />
        <div className="h-64 p-4">
          {s.daily.length ? (
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={s.daily}>
                <CartesianGrid strokeDasharray="3 3" stroke="#94a3b833" />
                <XAxis dataKey="date" tickFormatter={fmtDay} fontSize={11} />
                <YAxis yAxisId="c" fontSize={11} />
                <YAxis yAxisId="i" orientation="right" fontSize={11} />
                <Tooltip />
                <Line yAxisId="c" type="monotone" dataKey="clicks" stroke="#3b82f6" dot={false} strokeWidth={2} />
                <Line yAxisId="i" type="monotone" dataKey="impressions" stroke="#a855f7" dot={false} strokeWidth={2} />
              </LineChart>
            </ResponsiveContainer>
          ) : <p className="text-sm text-slate-500">No search traffic in this period.</p>}
        </div>
      </Card>
      <Card>
        <CardHeader title={scope === 'page' ? 'Search queries for this page' : 'Top search queries'} />
        <GscTable rows={s.queries} keyName="query" label="Query" />
      </Card>
      {scope === 'site' && (
        <Card>
          <CardHeader title="Top pages" />
          <GscTable rows={data.site.pages} keyName="page" label="Page" />
        </Card>
      )}
      <Card>
        <CardHeader
          title="URL Inspection (Google index)"
          subtitle={ins ? `${ins.verdict || '—'} · ${ins.coverageState || ''}` : data.inspectionError || 'Unavailable'}
          actions={ins?.link && <a href={ins.link} target="_blank" rel="noopener noreferrer"><Button size="sm" variant="secondary" icon={ExternalLink}>Open in Search Console</Button></a>}
        />
        {ins && (
          <div className="grid gap-x-6 gap-y-2 p-5 text-sm sm:grid-cols-2">
            {[
              ['Verdict', <Badge key="v" tone={ins.verdict === 'PASS' ? 'green' : ins.verdict === 'FAIL' ? 'red' : 'amber'}>{ins.verdict}</Badge>],
              ['Coverage', ins.coverageState],
              ['Indexing allowed', ins.indexingState],
              ['robots.txt', ins.robotsTxtState],
              ['Page fetch', ins.pageFetchState],
              ['Last crawl', ins.lastCrawlTime ? new Date(ins.lastCrawlTime).toLocaleString() : '—'],
              ['Crawled as', ins.crawledAs],
              ['Google canonical', ins.googleCanonical],
              ['Your canonical', ins.userCanonical],
              ['Rich results', ins.richResults ? `${ins.richResults.verdict} – ${ins.richResults.items.map((i) => i.type).join(', ') || 'none'}` : '—'],
            ].map(([k, val]) => (
              <div key={k} className="flex gap-2">
                <span className="w-36 shrink-0 text-slate-500">{k}</span>
                <span className="min-w-0 break-all text-slate-800 dark:text-slate-200">{val || '—'}</span>
              </div>
            ))}
            {ins.googleCanonical && ins.userCanonical && ins.googleCanonical !== ins.userCanonical && (
              <Notice tone="warn" className="sm:col-span-2">Google chose a different canonical than yours – it treats another URL as the main version of this page.</Notice>
            )}
          </div>
        )}
      </Card>
      <Card>
        <CardHeader title="Sitemaps" subtitle={data.sitemapsError || `${data.sitemaps?.length || 0} submitted`} />
        {data.sitemaps?.length ? (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[560px]">
              <thead className="border-b border-slate-100 dark:border-white/[0.05]"><tr><th className={TH}>Sitemap</th><th className={TH}>Last read</th><th className={TH}>URLs</th><th className={TH}>Errors / warnings</th></tr></thead>
              <tbody>
                {data.sitemaps.map((m) => (
                  <tr key={m.path} className="border-b border-slate-100 last:border-0 dark:border-white/[0.05]">
                    <td className={cx(TD, 'break-all')}>{m.path}</td>
                    <td className={TD}>{m.lastDownloaded ? new Date(m.lastDownloaded).toLocaleDateString() : '—'}</td>
                    <td className={TD}>{m.submitted ?? '—'}</td>
                    <td className={TD}><Badge tone={Number(m.errors) ? 'red' : Number(m.warnings) ? 'amber' : 'green'}>{m.errors || 0} / {m.warnings || 0}</Badge></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : !data.sitemapsError && <p className="p-5 text-sm text-slate-500">No sitemap submitted – submit one in Search Console → Sitemaps.</p>}
      </Card>
      <div className="flex justify-end"><Button variant="secondary" size="sm" onClick={load}>Refresh</Button></div>
    </div>
  );
}

/* ------------------------------------------------------------------ CrUX history */

const CRUX_METRICS = ['lcp', 'inp', 'cls', 'fcp', 'ttfb'];

export function CruxHistory({ report }) {
  const [strategy, setStrategy] = useState(report.strategy === 'desktop' ? 'desktop' : 'mobile');
  const [cache, setCache] = useState({});
  const [error, setError] = useState(null);
  const data = cache[strategy];

  useEffect(() => {
    if (cache[strategy]) return undefined;
    let live = true;
    setError(null);
    api('/seo/crux-history', { method: 'POST', body: { url: report.finalUrl, strategy } }).then(
      (d) => live && setCache((c) => ({ ...c, [strategy]: d })),
      (e) => live && setError(e.message),
    );
    return () => {
      live = false;
    };
  }, [strategy, report.finalUrl, cache]);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="max-w-2xl text-sm text-slate-500">
          Real Chrome users over the last ~6 months (Google CrUX, 75th percentile, one point per week). This is what Google uses for Core Web Vitals in ranking.
        </p>
        <Tabs tabs={[{ key: 'mobile', label: 'Mobile' }, { key: 'desktop', label: 'Desktop' }]} value={strategy} onChange={setStrategy} />
      </div>
      {error ? <ErrorState title="Real-user history" message={error} /> : !data ? (
        <p className="p-5 text-sm text-slate-500">Loading real-user history…</p>
      ) : !data.points?.length ? (
        <Notice>{data.message || 'Google has no real-user data for this page or website yet.'}</Notice>
      ) : (
        <>
          {data.scope === 'origin' && <Notice>Not enough visitors for this exact page – showing the whole website (origin) instead.</Notice>}
          <div className="grid gap-4 lg:grid-cols-2">
            {CRUX_METRICS.map((k) => {
              const m = METRICS[k];
              const pts = data.points.filter((p) => p[k] !== null && p[k] !== undefined);
              if (!pts.length) return null;
              const last = pts[pts.length - 1];
              const first = pts[0];
              const rating = rateMetric(k, last[k]);
              return (
                <Card key={k}>
                  <CardHeader
                    title={`${m.short} – ${m.label}`}
                    subtitle={`Now ${formatMetric(k, last[k])} · ${pts.length} weeks ago ${formatMetric(k, first[k])}${last.good?.[k] !== undefined && last.good?.[k] !== null ? ` · ${Math.round(last.good[k] * 100)}% good visits` : ''}`}
                    actions={<Badge tone={rating === 'good' ? 'green' : rating === 'poor' ? 'red' : 'amber'}>{rating === 'good' ? 'Good' : rating === 'poor' ? 'Poor' : 'Needs improvement'}</Badge>}
                  />
                  <div className="h-48 p-3">
                    <ResponsiveContainer width="100%" height="100%">
                      <LineChart data={pts}>
                        <CartesianGrid strokeDasharray="3 3" stroke="#94a3b833" />
                        <XAxis dataKey="end" tickFormatter={(d) => d.slice(5)} fontSize={10} />
                        <YAxis fontSize={10} width={44} domain={[0, (max) => Math.max(max, m.poor) * 1.05]} tickFormatter={(v) => (k === 'cls' ? v.toFixed(2) : v >= 1000 ? `${(v / 1000).toFixed(1)}s` : Math.round(v))} />
                        <Tooltip formatter={(v) => formatMetric(k, v)} labelFormatter={(l) => `Week ending ${l}`} />
                        <ReferenceLine y={m.good} stroke={RATING_COLOR.good} strokeDasharray="4 3" />
                        <ReferenceLine y={m.poor} stroke={RATING_COLOR.poor} strokeDasharray="4 3" />
                        <Line type="monotone" dataKey={k} stroke={RATING_COLOR[rating] || '#3b82f6'} strokeWidth={2} dot={false} />
                      </LineChart>
                    </ResponsiveContainer>
                  </div>
                </Card>
              );
            })}
          </div>
          <p className="text-xs text-slate-400">Green dashed line = “good” limit, red = “poor” limit. Each point is a 28-day window ending on that date.</p>
        </>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ site audit */

export function SiteAudit({ report }) {
  const [data, setData] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [max, setMax] = useState(50);
  const [open, setOpen] = useState(null);

  const run = async () => {
    setBusy(true);
    setError(null);
    try {
      setData(await api('/seo/site-audit', { method: 'POST', body: { url: report.finalUrl, max } }));
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };

  const exportCsv = () => {
    const cols = ['url', 'status', 'title', 'description', 'h1', 'words', 'canonical', 'robots', 'imagesNoAlt', 'ttfbMs'];
    const esc = (v) => `"${String(Array.isArray(v) ? v.join(' | ') : v ?? '').replace(/"/g, '""')}"`;
    downloadText([cols.join(','), ...data.pages.map((p) => cols.map((c) => esc(p[c])).join(','))].join('\n'), 'site-seo-audit.csv', 'text/csv');
  };

  const sevOrder = ['fail', 'warn', 'info'];
  const issues = data ? [...data.issues].sort((a, b) => sevOrder.indexOf(a.severity) - sevOrder.indexOf(b.severity)) : [];

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader
          title="Site-wide SEO audit"
          subtitle="Reads your sitemap (or the home-page links) and checks every page: titles, descriptions, H1, canonical, noindex, thin content, alt text, duplicates."
          icon={Globe2}
        />
        <div className="flex flex-wrap items-center gap-3 p-5">
          <label className="text-sm text-slate-600 dark:text-slate-300">
            Pages:&nbsp;
            <select value={max} onChange={(e) => setMax(Number(e.target.value))} className="rounded-lg border border-slate-200 bg-white px-2 py-1 text-sm dark:border-white/10 dark:bg-white/5">
              {[25, 50, 100].map((n) => <option key={n} value={n}>{n}</option>)}
            </select>
          </label>
          <Button onClick={run} loading={busy} icon={Search}>{data ? 'Run again' : 'Run site audit'}</Button>
          {data && <Button variant="secondary" icon={Download} onClick={exportCsv}>Export CSV</Button>}
          {busy && <span className="text-sm text-slate-500">Crawling up to {max} pages – about 10–60 seconds…</span>}
        </div>
      </Card>
      {error && <ErrorState title="Site audit failed" message={error} onRetry={run} />}
      {data && (
        <>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <Stat label="Pages checked" value={data.checked} hint={data.source === 'sitemap' ? `From ${data.sitemaps.length} sitemap${data.sitemaps.length > 1 ? 's' : ''}` : 'From home-page links (no sitemap found)'} accent="blue" />
            <Stat label="Errors" value={issues.filter((i) => i.severity === 'fail').length} accent="red" />
            <Stat label="Warnings" value={issues.filter((i) => i.severity === 'warn').length} accent="amber" />
            <Stat label="Time" value={`${(data.durationMs / 1000).toFixed(1)} s`} accent="green" />
          </div>
          <Card>
            <CardHeader title="Issues" subtitle="Click an issue to see the affected pages" />
            {issues.length ? issues.map((it, i) => {
              const F = FIND[it.severity] || FIND.info;
              return (
                <div key={i} className="border-b border-slate-100 last:border-0 dark:border-white/[0.05]">
                  <button type="button" onClick={() => setOpen(open === i ? null : i)} className="flex w-full gap-3 px-5 py-3 text-left">
                    <F.icon size={18} className={cx('mt-0.5 shrink-0', F.cls)} />
                    <div className="min-w-0">
                      <p className="font-medium text-slate-900 dark:text-white">{it.title}</p>
                      <p className="text-sm text-slate-500 dark:text-slate-400">{it.detail}</p>
                    </div>
                  </button>
                  {open === i && (
                    <ul className="space-y-1 px-12 pb-3 text-xs">
                      {it.pages.map((u) => (
                        <li key={u}><a href={u} target="_blank" rel="noopener noreferrer" className="break-all text-brand-600 hover:underline">{u}</a></li>
                      ))}
                    </ul>
                  )}
                </div>
              );
            }) : <p className="p-5 text-sm text-emerald-600">No site-wide SEO issues found.</p>}
          </Card>
          <Card>
            <CardHeader title="Pages" subtitle={`${data.pages.length} pages`} />
            <div className="max-h-[520px] overflow-auto">
              <table className="w-full min-w-[760px]">
                <thead className="sticky top-0 border-b border-slate-100 bg-white dark:border-white/[0.05] dark:bg-[#0b1214]">
                  <tr><th className={TH}>Page</th><th className={TH}>Status</th><th className={TH}>Title</th><th className={TH}>H1</th><th className={TH}>Words</th><th className={TH}>TTFB</th></tr>
                </thead>
                <tbody>
                  {data.pages.map((p) => (
                    <tr key={p.url} className="border-b border-slate-100 last:border-0 dark:border-white/[0.05]">
                      <td className={cx(TD, 'max-w-[260px] break-all text-xs')}>{shortUrl(p.url, 70)}</td>
                      <td className={TD}><Badge tone={p.status >= 200 && p.status < 300 ? 'green' : p.status >= 300 && p.status < 400 ? 'amber' : 'red'}>{p.status || 'error'}</Badge></td>
                      <td className={cx(TD, 'max-w-[260px] text-xs')}>{p.title || <span className="text-red-500">missing</span>}{p.title && <span className="ml-1 text-slate-400">({p.title.length})</span>}</td>
                      <td className={TD}>{p.h1?.length ?? 0}</td>
                      <td className={TD}>{p.words}</td>
                      <td className={TD}>{p.ttfbMs ? `${p.ttfbMs} ms` : '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
        </>
      )}
    </div>
  );
}
