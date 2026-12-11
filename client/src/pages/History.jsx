import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { History as HistoryIcon, Trash2, ExternalLink, GitCompare, Search, FolderPlus, X, Smartphone, Monitor, RotateCcw } from 'lucide-react';
import { ResponsiveContainer, BarChart, Bar, XAxis, YAxis, Tooltip, Legend, CartesianGrid } from 'recharts';
import { METRICS } from '@speedlab/shared/thresholds';
import { formatBytes, formatMetric, shortUrl } from '@speedlab/shared/format';
import { useApp } from '../context/AppContext.jsx';
import { api } from '../lib/api.js';
import ProjectsManager from '../components/ProjectsManager.jsx';
import { PageHeader, Card, CardHeader, Button, Select, EmptyState, ErrorState, Skeleton, Badge, Notice, SourceTag, scoreRating, RATING_COLOR, cx } from '../components/ui.jsx';

const PAGE = 20;
/** Website key used for filtering: host without www ("relevancerecovery.com"). */
const siteOf = (u) => {
  const v = String(u || '').trim();
  if (!v) return '';
  try {
    return new URL(/^https?:\/\//i.test(v) ? v : `https://${v}`).host.replace(/^www\./i, '').toLowerCase();
  } catch {
    return v.toLowerCase();
  }
};
const SCORE_LABEL = { performance: 'Performance', accessibility: 'Accessibility', bestPractices: 'Best Practices', seo: 'SEO' };
const WEIGHT_LABEL = { image: 'Images', js: 'JavaScript', css: 'CSS', font: 'Fonts', media: 'Media', document: 'HTML', total: 'Total' };

function Delta({ value, lowerBetter = true, format = (v) => v }) {
  if (value === null || value === undefined) return <span className="text-slate-400">—</span>;
  if (value === 0) return <span className="text-slate-500">±0</span>;
  const good = lowerBetter ? value < 0 : value > 0;
  return <span className={good ? 'font-medium text-emerald-600 dark:text-emerald-400' : 'font-medium text-red-600 dark:text-red-400'}>{value > 0 ? '+' : '−'}{format(Math.abs(value))}</span>;
}

function Comparison({ data, onClose }) {
  const { a, b, comparison: c } = data;
  const weightChart = c.weights.filter((w) => ['image', 'js', 'css', 'total'].includes(w.key)).map((w) => ({ name: WEIGHT_LABEL[w.key], Before: w.before ? Math.round(w.before / 1024) : 0, After: w.after ? Math.round(w.after / 1024) : 0 }));
  return (
    <Card>
      <CardHeader icon={GitCompare} title="Before / after comparison" subtitle={a.finalUrl === b.finalUrl ? shortUrl(a.finalUrl, 70) : `${shortUrl(a.finalUrl, 40)} vs ${shortUrl(b.finalUrl, 40)}`} actions={<Button size="sm" variant="ghost" icon={X} onClick={onClose}>Close</Button>} />
      <div className="space-y-6 p-5">
        <div className="grid items-stretch gap-3 sm:grid-cols-[minmax(0,1fr)_auto_1fr]">
          {[['Before', a, c.scores[0]?.before], null, ['After', b, c.scores[0]?.after]].map((side, i) =>
            side ? (
              <div key={side[0]} className="rounded-xl border border-slate-200 p-3 dark:border-white/10">
                <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">{side[0]}</p>
                <p className="mt-1 flex items-center gap-2 text-base font-semibold text-slate-900 dark:text-white">
                  {side[1].strategy === 'desktop' ? <Monitor size={16} /> : <Smartphone size={16} />}
                  <span className="capitalize">{side[1].strategy}</span>
                  <span className="text-sm font-normal text-slate-500">· performance <b style={{ color: RATING_COLOR[scoreRating(side[2])] }}>{side[2] ?? '—'}</b></span>
                </p>
                <p className="text-xs text-slate-500">{new Date(side[1].createdAt).toLocaleString()}</p>
              </div>
            ) : (
              <div key="arrow" className="hidden items-center justify-center text-xl text-slate-400 sm:flex">→</div>
            ),
          )}
        </div>
        {!c.sameStrategy && (
          <Notice tone="warn">
            You are comparing <b className="capitalize">{a.strategy}</b> with <b className="capitalize">{b.strategy}</b>. Mobile and desktop are tested differently, so this is not a fair before/after – select two scans of the same device.
          </Notice>
        )}
        <Notice>
          All values below are <strong>measured</strong> results from the two scans. Lab metrics vary between runs (network, server load), so small differences may be noise.
          {!c.sameUrl && ' Note: the scans are for different URLs.'}
        </Notice>
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {c.scores.map((s) => (
            <div key={s.key} className="rounded-xl border border-slate-200 p-4 dark:border-slate-800">
              <p className="text-xs font-semibold uppercase text-slate-500">{SCORE_LABEL[s.key]}</p>
              <p className="mt-1 text-2xl font-bold tabular-nums">
                <span style={{ color: RATING_COLOR[scoreRating(s.before)] }}>{s.before ?? '—'}</span>
                <span className="mx-2 text-slate-400">→</span>
                <span style={{ color: RATING_COLOR[scoreRating(s.after)] }}>{s.after ?? '—'}</span>
              </p>
              <p className="text-sm"><Delta value={s.delta} lowerBetter={false} /></p>
            </div>
          ))}
        </div>
        <div className="overflow-x-auto">
          <table className="table min-w-[560px]">
            <thead><tr><th>Metric (lab)</th><th className="text-right">Before</th><th className="text-right">After</th><th className="text-right">Change</th><th className="text-right">%</th></tr></thead>
            <tbody>
              {c.metrics.map((m) => (
                <tr key={m.key}>
                  <td>{METRICS[m.key]?.label || m.key}</td>
                  <td className="text-right tabular-nums">{formatMetric(m.key, m.before)}</td>
                  <td className="text-right tabular-nums">{formatMetric(m.key, m.after)}</td>
                  <td className="text-right tabular-nums"><Delta value={m.delta} format={(v) => formatMetric(m.key, v)} /></td>
                  <td className="text-right tabular-nums">{m.percent == null ? '—' : <Delta value={Math.round(m.percent)} format={(v) => `${v}%`} />}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="grid gap-6 xl:grid-cols-2">
          <div className="h-72">
            <ResponsiveContainer>
              <BarChart data={weightChart}>
                <CartesianGrid strokeDasharray="3 3" stroke="#94a3b833" />
                <XAxis dataKey="name" fontSize={12} />
                <YAxis fontSize={12} unit=" KB" width={70} />
                <Tooltip formatter={(v) => `${v} KB`} />
                <Legend />
                <Bar dataKey="Before" fill="#94a3b8" radius={[4, 4, 0, 0]} />
                <Bar dataKey="After" fill="#c2ee2a" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
          <div className="overflow-x-auto">
            <table className="table">
              <thead><tr><th>Resource weight</th><th className="text-right">Before</th><th className="text-right">After</th><th className="text-right">Change</th></tr></thead>
              <tbody>
                {c.weights.map((w) => (
                  <tr key={w.key}>
                    <td>{WEIGHT_LABEL[w.key]}</td>
                    <td className="text-right tabular-nums">{formatBytes(w.before)}</td>
                    <td className="text-right tabular-nums">{formatBytes(w.after)}</td>
                    <td className="text-right tabular-nums"><Delta value={w.delta} format={(v) => formatBytes(v)} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
        <div className="grid gap-4 md:grid-cols-2">
          <div>
            <p className="label">Resolved issue types ({c.issues.resolved.length})</p>
            <div className="flex flex-wrap gap-1.5">{c.issues.resolved.length ? c.issues.resolved.map((t) => <Badge key={t} tone="green">{t}</Badge>) : <span className="text-sm text-slate-500">None</span>}</div>
          </div>
          <div>
            <p className="label">New issue types ({c.issues.introduced.length})</p>
            <div className="flex flex-wrap gap-1.5">{c.issues.introduced.length ? c.issues.introduced.map((t) => <Badge key={t} tone="red">{t}</Badge>) : <span className="text-sm text-slate-500">None</span>}</div>
          </div>
        </div>
        <p className="flex flex-wrap items-center gap-2 text-sm text-slate-600 dark:text-slate-300">
          <SourceTag kind="estimate" /> Potential savings identified in the baseline scan: {formatBytes(c.estimatedSavingsBefore.bytes)} — {c.estimatedSavingsBefore.label}. Issues: {c.issues.before} → {c.issues.after}.
        </p>
      </div>
    </Card>
  );
}

export default function History() {
  const { loadScan, scanning, report } = useApp();
  const projectParam = /^[0-9a-f-]{36}$/i.test(new URLSearchParams(window.location.search).get('project') || '') ? new URLSearchParams(window.location.search).get('project') : '';
  const currentSite = siteOf(report?.finalUrl || report?.url);
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const [rows, setRows] = useState(null);
  const [total, setTotal] = useState(0);
  const [error, setError] = useState(null);
  // Default: only the website selected in the header (or the project from ?project=).
  const [q, setQ] = useState(() => (projectParam ? '' : currentSite));
  const [query, setQuery] = useState(() => (projectParam ? '' : currentSite));
  const [strategy, setStrategy] = useState('');
  const [projectId, setProjectId] = useState(projectParam);
  const [page, setPage] = useState(0);
  const [selected, setSelected] = useState([]);
  const [compare, setCompare] = useState(null);
  const [comparing, setComparing] = useState(false);
  const [projects, setProjects] = useState(null);
  const [opening, setOpening] = useState(null);

  const load = useCallback(async () => {
    setError(null);
    setRows(null);
    try {
      const params = new URLSearchParams({ limit: String(PAGE), offset: String(page * PAGE) });
      if (query) params.set('url', query);
      if (strategy) params.set('strategy', strategy);
      const r = await api(`/scans?${params}`);
      setRows(r.rows);
      setTotal(r.total);
    } catch (e) {
      setError(e.message);
    }
  }, [page, query, strategy, projectId]);
  useEffect(() => { load(); }, [load]);
  const loadProjects = useCallback(() => api('/projects').then(setProjects).catch(() => setProjects([])), []);
  useEffect(() => { loadProjects(); }, [loadProjects]);

  // Filter by website (host), so a project also shows that site's older, unassigned scans.
  const setSite = (site, pid = null) => {
    setPage(0);
    setQ(site);
    setQuery(site);
    setProjectId(pid ?? ((projects || []).find((p) => siteOf(p.url) === site && site)?.id || ''));
  };
  // ?project=<id>: filter to that project's website once projects are loaded.
  useEffect(() => {
    if (!projectParam || !projects) return;
    const p = projects.find((x) => x.id === projectParam);
    if (p) setSite(siteOf(p.url), p.id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projects]);
  // Mark the matching project for the default (header) website.
  useEffect(() => {
    if (projectParam || !projects || projectId || !query) return;
    const m = projects.find((p) => siteOf(p.url) === query);
    if (m) setProjectId(m.id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projects]);
  // When another site is chosen in the header, follow it.
  const lastSite = useRef(currentSite);
  useEffect(() => {
    if (currentSite && currentSite !== lastSite.current) setSite(currentSite);
    lastSite.current = currentSite;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentSite]);

  const toggle = (id) => setSelected((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]));
  const pageIds = (rows || []).map((r) => r.id);
  const allOnPage = pageIds.length > 0 && pageIds.every((id) => selected.includes(id));
  const someOnPage = pageIds.some((id) => selected.includes(id));
  const toggleAll = () => setSelected((s) => (allOnPage ? s.filter((id) => !pageIds.includes(id)) : [...new Set([...s, ...pageIds])]));
  const [deleting, setDeleting] = useState(false);
  const removeSelected = async () => {
    if (!selected.length || !window.confirm(`Delete ${selected.length} selected scan${selected.length === 1 ? '' : 's'} permanently?`)) return;
    setDeleting(true);
    setError(null);
    try {
      for (const id of selected) await api(`/scans/${id}`, { method: 'DELETE' });
      setSelected([]);
      load();
    } catch (e) {
      setError(e.message);
      load();
    } finally {
      setDeleting(false);
    }
  };
  const selectedRows = (rows || []).filter((r) => selected.includes(r.id));
  const mixedDevices = selectedRows.length === 2 && selectedRows[0].strategy !== selectedRows[1].strategy;
  const open = async (id) => {
    setOpening(id);
    try {
      await loadScan(id);
      navigate('/');
    } catch (e) {
      setError(e.message);
    } finally {
      setOpening(null);
    }
  };
  const remove = async (id) => {
    if (!window.confirm('Delete this scan permanently?')) return;
    try {
      await api(`/scans/${id}`, { method: 'DELETE' });
      setSelected((s) => s.filter((x) => x !== id));
      load();
    } catch (e) {
      setError(e.message);
    }
  };
  const compareIds = async (a, b) => {
    setComparing(true);
    setError(null);
    try {
      setCompare(await api(`/scans/compare?a=${a}&b=${b}`));
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (e) {
      setError(e.message);
    } finally {
      setComparing(false);
    }
  };
  const runCompare = async () => {
    const sorted = rows.filter((r) => selected.includes(r.id)).sort((x, y) => Date.parse(x.created_at) - Date.parse(y.created_at));
    const ids = sorted.length === 2 ? sorted.map((r) => r.id) : selected;
    await compareIds(ids[0], ids[1]);
  };
  // /history?a=<before>&b=<after> opens the comparison directly (used after a retest).
  useEffect(() => {
    const a = params.get('a');
    const b = params.get('b');
    if (a && b && /^[0-9a-f-]{36}$/i.test(a) && /^[0-9a-f-]{36}$/i.test(b)) {
      setSelected([a, b]);
      compareIds(a, b);
      setParams({}, { replace: true });
    }
    // /history?open=<scanId> loads that scan (links in alert emails and the alerts bell).
    const o = params.get('open');
    if (o && /^[0-9a-f-]{36}$/i.test(o)) open(o);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [params.get('open')]);
  const retest = (r) => navigate(`/analyzer?url=${encodeURIComponent(r.final_url || r.url)}&strategy=${r.strategy}&base=${r.id}&run=1`);

  return (
    <div className="space-y-6">
      <PageHeader icon={HistoryIcon} title="Scan History" description="All saved scans. Select two scans to compare before/after results." actions={<Button icon={GitCompare} disabled={selected.length !== 2} loading={comparing} onClick={runCompare}>Compare selected ({selected.length}/2)</Button>} />
      <ProjectsManager projects={projects} reload={loadProjects} compact activeId={projectId} onSelect={(p) => setSite(siteOf(p.url), p.id)} />
      {compare && <Comparison data={compare} onClose={() => setCompare(null)} />}
      <Card>
        <div className="flex flex-wrap items-center gap-2 border-b border-slate-100 p-4 dark:border-slate-800">
          <form className="relative min-w-[220px] flex-1" onSubmit={(e) => { e.preventDefault(); setSite(siteOf(q) || q.trim().toLowerCase()); }}>
            <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
            <input className="input pl-9" placeholder="Filter by URL (press Enter)" value={q} onChange={(e) => setQ(e.target.value)} />
          </form>
          <Select value={strategy} onChange={(v) => { setPage(0); setStrategy(v); }} options={[{ value: '', label: 'All devices' }, { value: 'mobile', label: 'Mobile' }, { value: 'desktop', label: 'Desktop' }]} />
          <Select value={projectId} onChange={(v) => { const p = (projects || []).find((x) => x.id === v); setSite(p ? siteOf(p.url) : '', v); }} options={[{ value: '', label: query && !projectId ? 'No project' : 'All websites' }, ...(projects || []).map((p) => ({ value: p.id, label: p.name }))]} />
        </div>
        <div className="flex flex-wrap items-center gap-2 border-b border-slate-100 px-4 py-2.5 text-sm dark:border-slate-800">
          {query ? (
            <>
              <span className="text-slate-500 dark:text-slate-400">Showing scans of</span>
              <span className="rounded-full bg-brand-400/15 px-2.5 py-0.5 font-semibold text-brand-700 dark:text-brand-300">{query}</span>
              {projectId && <span className="text-xs text-slate-500">project “{(projects || []).find((p) => p.id === projectId)?.name}”</span>}
              <span className="text-xs text-slate-400">· {total} scan{total === 1 ? '' : 's'}</span>
              <button type="button" onClick={() => setSite('', '')} className="ml-auto inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-medium text-slate-500 hover:bg-slate-100 hover:text-slate-800 dark:hover:bg-white/5 dark:hover:text-white">
                <X size={13} /> Show all websites
              </button>
            </>
          ) : (
            <>
              <span className="text-slate-500 dark:text-slate-400">Showing scans of all websites · {total}</span>
              {currentSite && (
                <button type="button" onClick={() => setSite(currentSite)} className="ml-auto rounded-lg px-2 py-1 text-xs font-medium text-brand-700 hover:bg-brand-400/10 dark:text-brand-300">
                  Only {currentSite}
                </button>
              )}
            </>
          )}
        </div>
        {selected.length > 0 && (
          <div className="flex flex-wrap items-center gap-2 border-b border-slate-100 bg-brand-400/[0.06] px-4 py-2.5 text-sm dark:border-slate-800">
            <span className="font-semibold text-slate-800 dark:text-slate-100">{selected.length} selected</span>
            {selected.length === 2 ? (
              mixedDevices ? (
                <span className="text-xs text-amber-600 dark:text-amber-400">Mobile vs desktop – pick two scans of the same device for a fair comparison</span>
              ) : (
                <span className="text-xs text-slate-500">Ready to compare</span>
              )
            ) : (
              <span className="text-xs text-slate-500">Select exactly 2 scans to compare</span>
            )}
            <div className="ml-auto flex flex-wrap gap-2">
              <Button size="sm" icon={GitCompare} disabled={selected.length !== 2} loading={comparing} onClick={runCompare}>Compare</Button>
              <Button size="sm" variant="danger-outline" icon={Trash2} loading={deleting} onClick={removeSelected}>Delete selected</Button>
              <Button size="sm" variant="ghost" icon={X} onClick={() => setSelected([])}>Clear selection</Button>
            </div>
          </div>
        )}
        {error && <div className="p-4"><ErrorState message={error} onRetry={load} /></div>}
        {rows === null && !error ? (
          <div className="space-y-2 p-4">{[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-12" />)}</div>
        ) : rows && !rows.length ? (
          <div className="p-5"><EmptyState icon={HistoryIcon} title="No scans found" description="Scans you run are saved here automatically." /></div>
        ) : rows ? (
          <div className="overflow-x-auto">
            <table className="table min-w-[900px]">
              <thead>
                <tr>
                  <th className="w-8">
                    <input
                      type="checkbox"
                      checked={allOnPage}
                      ref={(el) => { if (el) el.indeterminate = !allOnPage && someOnPage; }}
                      onChange={toggleAll}
                      aria-label={allOnPage ? 'Clear selection on this page' : 'Select all scans on this page'}
                      title={allOnPage ? 'Clear selection on this page' : 'Select all on this page'}
                    />
                  </th>
                  <th>URL</th><th>Device</th><th>Date</th><th className="text-right">Perf.</th><th className="text-right">LCP</th><th className="text-right">CLS</th><th className="text-right">TBT</th><th className="text-right">Weight</th><th className="text-right">Issues</th><th /></tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.id} className={cx(selected.includes(r.id) && 'bg-brand-50/60 dark:bg-brand-500/5')}>
                    <td><input type="checkbox" checked={selected.includes(r.id)} onChange={() => toggle(r.id)} aria-label="Select scan" /></td>
                    <td className="max-w-[260px]"><p className="truncate font-medium" title={r.final_url || r.url}>{shortUrl(r.final_url || r.url, 50)}</p>{r.platform && <p className="text-xs text-slate-500">{r.platform}</p>}</td>
                    <td>{r.strategy === 'mobile' ? <Smartphone size={15} /> : <Monitor size={15} />}</td>
                    <td className="whitespace-nowrap text-xs text-slate-500">{new Date(r.created_at).toLocaleString()}</td>
                    <td className="text-right font-semibold tabular-nums" style={{ color: RATING_COLOR[scoreRating(r.performance)] }}>{r.performance ?? '—'}</td>
                    <td className="text-right tabular-nums">{formatMetric('lcp', r.lcp_ms)}</td>
                    <td className="text-right tabular-nums">{formatMetric('cls', r.cls)}</td>
                    <td className="text-right tabular-nums">{formatMetric('tbt', r.tbt_ms)}</td>
                    <td className="text-right tabular-nums">{formatBytes(r.total_bytes)}</td>
                    <td className="text-right tabular-nums">{r.issue_count ?? '—'}</td>
                    <td className="whitespace-nowrap text-right">
                      <Button size="sm" variant="secondary" icon={ExternalLink} loading={opening === r.id} onClick={() => open(r.id)}>Open</Button>{' '}
                      <Button size="sm" variant="secondary" icon={RotateCcw} disabled={scanning} onClick={() => retest(r)} title="Scan this URL again">Retest</Button>
                      <Button size="sm" variant="ghost" icon={Trash2} onClick={() => remove(r.id)} aria-label="Delete scan" />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : null}
        {total > PAGE && (
          <div className="flex items-center justify-between gap-2 p-4 text-sm">
            <span className="text-slate-500">Page {page + 1} of {Math.ceil(total / PAGE)} · {total} scans</span>
            <div className="flex gap-2">
              <Button size="sm" variant="secondary" disabled={page === 0} onClick={() => setPage(page - 1)}>Previous</Button>
              <Button size="sm" variant="secondary" disabled={(page + 1) * PAGE >= total} onClick={() => setPage(page + 1)}>Next</Button>
            </div>
          </div>
        )}
      </Card>
    </div>
  );
}
