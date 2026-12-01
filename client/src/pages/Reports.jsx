import { useCallback, useEffect, useState } from 'react';
import { FileText, Download, Trash2, FileDown, FileType2, Sheet, Smartphone, Monitor, Layers } from 'lucide-react';
import { useApp } from '../context/AppContext.jsx';
import { api, downloadBlob } from '../lib/api.js';

// Each format is generated in the browser from the saved scan (libraries load on demand).
const FORMATS = [
  { key: 'pdf', label: 'PDF', icon: FileDown, hint: 'Best for sharing and printing' },
  { key: 'docx', label: 'Word', icon: FileType2, hint: 'Editable document (.docx)' },
  { key: 'xlsx', label: 'Excel', icon: Sheet, hint: 'Sheets + fix tracker (.xlsx)' },
];
import { Card, CardHeader, PageHeader, Button, Select, ErrorState, EmptyState, Skeleton, Notice } from '../components/ui.jsx';
import { shortUrl } from '@speedlab/shared/format';

const label = (s) => `${shortUrl(s.final_url || s.url, 50)} · ${s.strategy} · ${new Date(s.created_at).toLocaleString()} · perf ${s.performance ?? '—'}`;

// Saved Mobile + Desktop reports are recognised by this title suffix (no schema change needed).
const BOTH_SUFFIX = ' · Mobile + Desktop';
const urlOf = (s) => (s?.final_url || s?.url || '').replace(/\/$/, '');

/** The scan of the other device for the same URL, closest in time to this one. */
function partnerOf(scans, id) {
  const me = scans?.find((x) => x.id === id);
  if (!me) return null;
  const t = new Date(me.created_at).getTime();
  return (
    scans
      .filter((x) => x.strategy !== me.strategy && urlOf(x) === urlOf(me))
      .sort((a, b) => Math.abs(new Date(a.created_at).getTime() - t) - Math.abs(new Date(b.created_at).getTime() - t))[0] || null
  );
}

export default function Reports() {
  const { report } = useApp();
  const [scans, setScans] = useState(null);
  const [saved, setSaved] = useState(null);
  const [scanId, setScanId] = useState('');
  const [compareId, setCompareId] = useState('');
  const [mode, setMode] = useState('both'); // 'both' | 'single'
  const [title, setTitle] = useState('');
  const [busy, setBusy] = useState(null);
  const [error, setError] = useState(null);

  const load = useCallback(async () => {
    setError(null);
    try {
      const [s, r] = await Promise.all([api('/scans?limit=200'), api('/reports')]);
      setScans(s.rows);
      setSaved(r);
      setScanId((cur) => cur || (report?.id && s.rows.some((x) => x.id === report.id) ? report.id : s.rows[0]?.id || ''));
    } catch (e) {
      setError(e.message);
      setScans([]);
      setSaved([]);
    }
  }, [report?.id]);
  useEffect(() => {
    load();
  }, [load]);

  const build = async (sid, cid, t, record, format = 'pdf', partnerId = null) => {
    const full = await api(`/scans/${sid}`);
    const other = partnerId ? await api(`/scans/${partnerId}`) : null;
    const reports = other ? [full, other] : null;
    let compare = null;
    if (cid && !other) {
      const res = await api(`/scans/compare?a=${cid}&b=${sid}`);
      compare = res;
    }
    const host = (() => {
      try {
        return new URL(full.finalUrl).host;
      } catch {
        return 'site';
      }
    })();
    const name = `speedlab-${host}-${other ? 'mobile-desktop' : full.strategy}-${new Date(full.createdAt).toISOString().slice(0, 10)}`;
    const input = { report: full, reports, compare };
    if (format === 'docx') {
      const { generateDocxReport } = await import('../lib/reportDocx.js');
      downloadBlob(await generateDocxReport(input), `${name}.docx`);
    } else if (format === 'xlsx') {
      const { generateExcelReport } = await import('../lib/reportExcel.js');
      downloadBlob(await generateExcelReport(input), `${name}.xlsx`);
    } else {
      const { generatePdfReport } = await import('../lib/pdf.js');
      (await generatePdfReport(input)).save(`${name}.pdf`);
    }
    if (record) {
      const base = (t || `Performance report – ${host}`).replace(BOTH_SUFFIX, '');
      await api('/reports', { method: 'POST', body: { scanId: sid, compareScanId: other ? null : cid || null, title: other ? `${base}${BOTH_SUFFIX}` : base } });
    }
  };

  const generate = async (format) => {
    if (!scanId) return;
    setBusy(`new-${format}`);
    setError(null);
    try {
      await build(scanId, compareId, title, true, format, mode === 'both' ? partner?.id : null);
      await load();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(null);
    }
  };

  const options = (scans || []).map((s) => ({ value: s.id, label: label(s) }));
  const partner = partnerOf(scans, scanId);
  const together = mode === 'both' && !!partner;

  return (
    <div className="space-y-6">
      <PageHeader icon={FileText} title="Reports" description="Easy-to-read reports for clients and teams: verdict, what each metric means, what is good, what to fix first, images, CSS/JS and an optional before/after comparison – as PDF, Word or Excel." />
      {error && <ErrorState message={error} onRetry={load} />}
      <Card>
        <CardHeader title="Generate report" subtitle="Choose a scan, then download it in the format you need" icon={FileDown} />
        <div className="space-y-4 p-5">
          {scans === null ? (
            <Skeleton className="h-32" />
          ) : !scans.length ? (
            <EmptyState title="No saved scans" description="Run a scan first – reports are generated from saved scans." />
          ) : (
            <>
              <div className="grid gap-4 lg:grid-cols-2">
                <div>
                  <span className="label">Scan</span>
                  <Select className="w-full" value={scanId} onChange={setScanId} options={options} />
                </div>
                <div>
                  <span className="label">Devices in the report</span>
                  <div className="flex rounded-xl border border-slate-200 p-1 dark:border-white/10" role="radiogroup" aria-label="Devices">
                    {[
                      ['both', Layers, 'Mobile + Desktop'],
                      ['single', scans.find((x) => x.id === scanId)?.strategy === 'desktop' ? Monitor : Smartphone, 'Only this scan'],
                    ].map(([k, Icon, l]) => (
                      <button key={k} type="button" role="radio" aria-checked={mode === k} onClick={() => setMode(k)} className={`flex flex-1 items-center justify-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-medium transition ${mode === k ? 'bg-brand-400 text-[#04090a]' : 'text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white'}`}>
                        <Icon size={15} /> {l}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
              {mode === 'both' && (
                partner ? (
                  <Notice>
                    One report with both devices: this {scans.find((x) => x.id === scanId)?.strategy} scan + the {partner.strategy} scan from {new Date(partner.created_at).toLocaleString()} (performance {partner.performance ?? '—'}).
                  </Notice>
                ) : (
                  <Notice tone="warn">
                    No {scans.find((x) => x.id === scanId)?.strategy === 'mobile' ? 'desktop' : 'mobile'} scan found for this URL, so the report will contain only this scan. Run a scan with <b>Both</b> selected in the Website Analyzer to get Mobile + Desktop together.
                  </Notice>
                )
              )}
              {!together && (
                <div>
                  <span className="label">Compare with baseline (optional)</span>
                  <Select className="w-full" value={compareId} onChange={setCompareId} options={[{ value: '', label: 'No comparison' }, ...options.filter((o) => o.value !== scanId)]} />
                </div>
              )}
              <div>
                <span className="label">Report title</span>
                <input className="input" maxLength={200} placeholder="Performance report – example.com" value={title} onChange={(e) => setTitle(e.target.value)} />
              </div>
              {compareId && !together && <Notice>The comparison section shows measured results of both scans; estimated savings are labelled separately.</Notice>}
              <div>
                <span className="label">Download as</span>
                <div className="grid gap-3 sm:grid-cols-3">
                  {FORMATS.map((f) => (
                    <button
                      key={f.key}
                      type="button"
                      onClick={() => generate(f.key)}
                      disabled={!scanId || !!busy}
                      className="flex items-center gap-3 rounded-xl border border-slate-200 p-3 text-left transition hover:border-brand-400 hover:bg-brand-400/5 disabled:opacity-50 dark:border-white/10"
                    >
                      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-brand-400 text-[#04090a]">
                        {busy === `new-${f.key}` ? <Download size={18} className="animate-bounce" /> : <f.icon size={18} />}
                      </span>
                      <span>
                        <span className="block font-semibold text-slate-900 dark:text-white">{busy === `new-${f.key}` ? 'Preparing…' : `Download ${f.label}`}</span>
                        <span className="block text-xs text-slate-500 dark:text-slate-400">{f.hint}</span>
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            </>
          )}
        </div>
      </Card>
      <Card>
        <CardHeader title="Generated reports" subtitle="Reports are regenerated from the stored scan data when downloaded again" />
        <div className="overflow-x-auto">
          {saved === null ? (
            <div className="p-5"><Skeleton className="h-24" /></div>
          ) : !saved.length ? (
            <p className="p-5 text-sm text-slate-500">No reports generated yet.</p>
          ) : (
            <table className="table">
              <thead>
                <tr>
                  <th>Title</th>
                  <th>Created</th>
                  <th>Comparison</th>
                  <th className="text-right">Actions</th>
                </tr>
              </thead>
              <tbody>
                {saved.map((r) => (
                  <tr key={r.id}>
                    <td className="font-medium">{r.title}</td>
                    <td className="whitespace-nowrap text-slate-500">{new Date(r.created_at).toLocaleString()}</td>
                    <td>{r.compare_scan_id ? 'Yes' : '—'}</td>
                    <td className="whitespace-nowrap text-right">
                      {FORMATS.map((f) => (
                        <Button
                          key={f.key}
                          size="sm"
                          variant="secondary"
                          icon={f.icon}
                          className="mr-1.5"
                          loading={busy === `${r.id}-${f.key}`}
                          disabled={!!busy}
                          onClick={async () => {
                            setBusy(`${r.id}-${f.key}`);
                            setError(null);
                            try {
                              const isBoth = (r.title || '').endsWith(BOTH_SUFFIX);
                              await build(r.scan_id, isBoth ? null : r.compare_scan_id, r.title, false, f.key, isBoth ? partnerOf(scans, r.scan_id)?.id : null);
                            } catch (e) {
                              setError(e.status === 404 ? 'The scan for this report was deleted.' : e.message);
                            } finally {
                              setBusy(null);
                            }
                          }}
                        >
                          {f.label}
                        </Button>
                      ))}
                      <Button
                        size="sm"
                        variant="danger-outline"
                        icon={Trash2}
                        onClick={async () => {
                          if (!window.confirm('Delete this report entry?')) return;
                          await api(`/reports/${r.id}`, { method: 'DELETE' }).catch((e) => setError(e.message));
                          load();
                        }}
                        aria-label="Delete report"
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </Card>
    </div>
  );
}
