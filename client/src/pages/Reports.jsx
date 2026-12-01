import { useCallback, useEffect, useState } from 'react';
import { FileText, Download, Trash2, FileDown, FileType2, Sheet } from 'lucide-react';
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

export default function Reports() {
  const { report } = useApp();
  const [scans, setScans] = useState(null);
  const [saved, setSaved] = useState(null);
  const [scanId, setScanId] = useState('');
  const [compareId, setCompareId] = useState('');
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

  const build = async (sid, cid, t, record, format = 'pdf') => {
    const full = await api(`/scans/${sid}`);
    let compare = null;
    if (cid) {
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
    const name = `speedlab-${host}-${full.strategy}-${new Date(full.createdAt).toISOString().slice(0, 10)}`;
    if (format === 'docx') {
      const { generateDocxReport } = await import('../lib/reportDocx.js');
      downloadBlob(await generateDocxReport({ report: full, compare }), `${name}.docx`);
    } else if (format === 'xlsx') {
      const { generateExcelReport } = await import('../lib/reportExcel.js');
      downloadBlob(await generateExcelReport({ report: full, compare }), `${name}.xlsx`);
    } else {
      const { generatePdfReport } = await import('../lib/pdf.js');
      (await generatePdfReport({ report: full, compare })).save(`${name}.pdf`);
    }
    if (record) await api('/reports', { method: 'POST', body: { scanId: sid, compareScanId: cid || null, title: t || `Performance report – ${host}` } });
  };

  const generate = async (format) => {
    if (!scanId) return;
    setBusy(`new-${format}`);
    setError(null);
    try {
      await build(scanId, compareId, title, true, format);
      await load();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(null);
    }
  };

  const options = (scans || []).map((s) => ({ value: s.id, label: label(s) }));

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
                  <span className="label">Compare with baseline (optional)</span>
                  <Select className="w-full" value={compareId} onChange={setCompareId} options={[{ value: '', label: 'No comparison' }, ...options.filter((o) => o.value !== scanId)]} />
                </div>
              </div>
              <div>
                <span className="label">Report title</span>
                <input className="input" maxLength={200} placeholder="Performance report – example.com" value={title} onChange={(e) => setTitle(e.target.value)} />
              </div>
              {compareId && <Notice>The comparison section shows measured results of both scans; estimated savings are labelled separately.</Notice>}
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
                              await build(r.scan_id, r.compare_scan_id, r.title, false, f.key);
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
