// "Page load timeline": how long HTML, CSS, JavaScript, images and fonts took to download and run,
// drawn as lanes like a browser loading diagram (HTML → rendering paused for render-blocking CSS/JS
// → rendering), with FCP / LCP markers. Download times come from Lighthouse's network log;
// script execution is each script's measured CPU time, placed right after its download.
import { useMemo, useState } from 'react';
import { Activity, ChevronDown } from 'lucide-react';
import { formatBytes, formatMs, fileName, shortUrl } from '@speedlab/shared/format';
import { Card, CardHeader, cx } from './ui.jsx';

const C = {
  html: '#7ed9a8',
  paused: '#8a8a8a',
  css: '#14a8b0',
  download: '#ffb27a',
  exec: '#ff85c0',
  image: '#a78bfa',
  font: '#60a5fa',
  other: '#94a3b8',
};
const LANES = [
  { key: 'css', label: 'CSS', match: (r) => r.type === 'css' },
  { key: 'js', label: 'JavaScript', match: (r) => r.type === 'js' },
  { key: 'image', label: 'Images', match: (r) => r.type === 'image' },
  { key: 'font', label: 'Fonts', match: (r) => r.type === 'font' },
  { key: 'other', label: 'Other (XHR, media…)', match: (r) => !['document', 'css', 'js', 'image', 'font'].includes(r.type) },
];
const ROWS = 6; // files per lane before "show all"
const sec = (ms) => (ms >= 1000 ? `${(ms / 1000).toFixed(1)} s` : `${Math.round(ms)} ms`);

function Bar({ start, width, color, label, title, max, h = 'h-6', textDark = true }) {
  if (width <= 0) return null;
  const l = (start / max) * 100;
  const w = Math.max(0.35, (width / max) * 100);
  return (
    <div
      className={cx('absolute top-0 flex items-center overflow-hidden rounded-[3px] px-1.5 text-[10px] font-semibold uppercase tracking-wide', h, textDark ? 'text-slate-900' : 'text-white')}
      style={{ left: `${l}%`, width: `${w}%`, background: color }}
      title={title}
    >
      {w > 9 && <span className="truncate">{label}</span>}
    </div>
  );
}

/** One wide band; label inside when it fits, otherwise just after the band. */
function Band({ start, end, color, label, max, h = 40, dark = true, title, narrowLabel = 'after' }) {
  if (end == null || start == null || end <= start) return null;
  const l = (start / max) * 100;
  const w = Math.max(0.6, ((end - start) / max) * 100);
  const inside = w >= 16;
  return (
    <>
      <div
        className={cx('absolute top-0 flex items-center justify-center overflow-hidden px-2 text-center font-medium uppercase italic tracking-wide', dark ? 'text-slate-900' : 'text-white')}
        style={{ left: `${l}%`, width: `${w}%`, height: h, background: color, fontSize: h >= 40 ? 15 : 12 }}
        title={title || label}
      >
        {inside && <span className="truncate">{label}</span>}
      </div>
      {!inside && narrowLabel === 'after' && (
        <span className="absolute whitespace-nowrap text-[11px] font-semibold uppercase italic tracking-wide text-slate-600 dark:text-slate-300" style={{ left: `calc(${l + w}% + 6px)`, top: h / 2 - 8 }}>
          {label}
        </span>
      )}
      {!inside && narrowLabel === 'below' && (
        <span className="absolute z-20 whitespace-nowrap rounded bg-[#8a8a8a] px-1 text-[10px] font-semibold uppercase italic tracking-wide text-white" style={{ left: `${l}%`, top: h - 4 }}>
          {label}
        </span>
      )}
      {!inside && narrowLabel === 'above' && (
        <span className="absolute -top-4 whitespace-nowrap text-[10px] font-semibold uppercase italic tracking-wide text-slate-600 dark:text-slate-300" style={{ left: `${l}%` }}>
          {label}
        </span>
      )}
    </>
  );
}

/** Big overview: HTML download → parsing paused → parsing, with CSS / script download + execution / images / fonts below. */
function OverviewDiagram({ data }) {
  const { doc, docEnd, blockEnd, fcp, lcp, lanes } = data;
  const lane = (k) => lanes.find((l) => l.key === k);
  const span = (l) => (l && l.list.length ? [Math.min(...l.list.map((r) => r.startMs)), Math.max(...l.list.map((r) => r.startMs + r.durationMs))] : null);
  const css = span(lane('css'));
  const js = span(lane('js'));
  const img = span(lane('image'));
  const font = span(lane('font'));
  const execMs = lane('js')?.execMs || 0;
  const exec = js && execMs ? [js[1], js[1] + execMs] : null;
  const parseEnd = Math.max(fcp ?? 0, blockEnd, exec ? exec[1] : 0);
  const max = Math.max(1, docEnd, parseEnd, css?.[1] || 0, js?.[1] || 0, img?.[1] || 0, font?.[1] || 0, lcp || 0) * 1.03;
  const ticks = Array.from({ length: 6 }, (_, i) => (max / 5) * i);
  const dur = (a) => (a ? sec(a[1] - a[0]) : '');
  const rows = [
    css && { key: 'css', bands: [{ s: css, color: C.css, label: `CSS download · ${dur(css)}` }] },
    js && { key: 'js', bands: [{ s: js, color: C.download, label: `Script download · ${dur(js)}` }, exec && { s: exec, color: C.exec, label: `Script execution · ${sec(execMs)}` }].filter(Boolean) },
    img && { key: 'img', bands: [{ s: img, color: C.image, label: `Images · ${dur(img)}` }] },
    font && { key: 'font', bands: [{ s: font, color: C.font, label: `Fonts · ${dur(font)}` }] },
  ].filter(Boolean);
  const height = 44 + 8 + rows.length * 38;
  const line = (ms, label, color) =>
    typeof ms === 'number' ? (
      <div className="pointer-events-none absolute z-10 border-l-2 border-dashed" style={{ left: `${(ms / max) * 100}%`, top: -18, height: height + 18, borderColor: color }}>
        <span className="absolute -top-0.5 left-1 whitespace-nowrap text-[10px] font-bold" style={{ color }}>{label} {sec(ms)}</span>
      </div>
    ) : null;
  return (
    <div className="overflow-x-auto">
      <div className="min-w-[680px] px-1 pt-8">
        <div className="relative" style={{ height }}>
          {line(fcp, 'FCP', '#16a34a')}
          {line(lcp, 'LCP', '#dc2626')}
          <div className="absolute inset-x-0 top-0" style={{ height: 44 }}>
            {doc && <Band start={doc.startMs} end={docEnd} color={C.html} label={`HTML download · ${sec(doc.durationMs)}`} max={max} h={44} narrowLabel="above" title={`HTML download · ${sec(doc.durationMs)}`} />}
            <Band start={docEnd} end={blockEnd} color={C.paused} label={`Parsing paused · ${sec(blockEnd - docEnd)}`} max={max} h={44} narrowLabel="below" title={`Rendering paused ${sec(blockEnd - docEnd)} – waiting for render-blocking CSS/JS`} />
            <Band start={blockEnd} end={parseEnd} color={C.html} label="HTML parsing" max={max} h={44} title="HTML parsing / rendering continues" />
          </div>
          {rows.map((r, i) => (
            <div key={r.key} className="absolute inset-x-0" style={{ top: 52 + i * 38, height: 32 }}>
              {r.bands.map((b) => <Band key={b.label} start={b.s[0]} end={b.s[1]} color={b.color} label={b.label} max={max} h={32} />)}
            </div>
          ))}
        </div>
        <div className="relative mt-2 h-4 text-[10px] text-slate-400">
          {ticks.map((t, i) => <span key={t} className={cx('absolute whitespace-nowrap', i === 0 ? '' : i === ticks.length - 1 ? '-translate-x-full' : '-translate-x-1/2')} style={{ left: `${(t / max) * 100}%` }}>{sec(t)}</span>)}
        </div>
      </div>
    </div>
  );
}

export default function LoadTimeline({ report }) {
  const [showFiles, setShowFiles] = useState(false);
  const [openLane, setOpenLane] = useState({});
  const data = useMemo(() => {
    const reqs = (report.resources?.requests || []).filter((r) => typeof r.startMs === 'number');
    if (!reqs.length) return null;
    const jsFiles = report.js?.files || [];
    const cssFiles = report.css?.files || [];
    const same = (a, b) => a && b && a.split('#')[0] === b.split('#')[0];
    const doc = reqs.find((r) => r.type === 'document') || null;
    const blocking = [...cssFiles.filter((f) => f.renderBlocking), ...jsFiles.filter((f) => f.renderBlocking)]
      .map((f) => reqs.find((r) => same(r.url, f.url)))
      .filter(Boolean);
    const docEnd = doc ? doc.startMs + doc.durationMs : 0;
    const blockEnd = blocking.length ? Math.max(...blocking.map((r) => r.startMs + r.durationMs)) : docEnd;
    const fcp = report.lab?.fcp?.value ?? null;
    const lcp = report.lab?.lcp?.value ?? null;
    const lanes = LANES.map((lane) => {
      const list = reqs
        .filter(lane.match)
        .map((r) => {
          const js = lane.key === 'js' ? jsFiles.find((f) => same(f.url, r.url)) : null;
          return { ...r, execMs: js?.bootupMs ?? null, parseMs: js?.parseMs ?? null, blocking: blocking.includes(r) };
        })
        .sort((a, b) => a.startMs - b.startMs);
      return {
        ...lane,
        list,
        downloadMs: list.reduce((s, r) => s + (r.durationMs || 0), 0),
        bytes: list.reduce((s, r) => s + (r.transferSize || 0), 0),
        execMs: list.reduce((s, r) => s + (r.execMs || 0), 0),
      };
    }).filter((l) => l.list.length);
    const ends = [docEnd, blockEnd, fcp || 0, lcp || 0, ...reqs.map((r) => r.startMs + r.durationMs), ...lanes.flatMap((l) => l.list.map((r) => r.startMs + r.durationMs + (r.execMs || 0)))];
    const max = Math.max(1, ...ends) * 1.02;
    const groups = Object.fromEntries((report.js?.mainThread || []).map((g) => [g.group, g.ms]));
    return { doc, docEnd, blockEnd, blocking, fcp, lcp, lanes, max, groups };
  }, [report]);

  if (!data) return null;
  const { doc, docEnd, blockEnd, blocking, fcp, lcp, lanes, max, groups } = data;
  const parseHtmlCss = groups['Parse HTML & CSS'] ?? null;
  const scriptEval = groups['Script Evaluation'] ?? null;
  const paused = Math.max(0, blockEnd - docEnd);
  const ticks = Array.from({ length: 6 }, (_, i) => (max / 5) * i);
  const marker = (ms, label, color) =>
    typeof ms === 'number' ? (
      <div className="pointer-events-none absolute inset-y-0 z-10 border-l-2 border-dashed" style={{ left: `${(ms / max) * 100}%`, borderColor: color }}>
        {label && <span className="absolute -top-5 -translate-x-1/2 whitespace-nowrap rounded px-1 text-[10px] font-bold" style={{ color }}>{label} {sec(ms)}</span>}
      </div>
    ) : null;

  return (
    <Card>
      <CardHeader
        icon={Activity}
        title="Page load timeline"
        subtitle="How long HTML, CSS, JavaScript, images and fonts took to download and run on this page"
      />
      <div className="space-y-5 p-5">
        {/* summary */}
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div className="rounded-xl border border-slate-200 p-3 dark:border-white/10">
            <p className="text-[11px] font-semibold uppercase text-slate-500">HTML</p>
            <p className="mt-1 text-sm text-slate-700 dark:text-slate-200">Download <b>{doc ? sec(doc.durationMs) : '—'}</b>{doc ? ` · ${formatBytes(doc.transferSize)}` : ''}</p>
            <p className="text-sm text-slate-700 dark:text-slate-200">Rendering paused <b className={paused > 300 ? 'text-red-500' : ''}>{sec(paused)}</b></p>
            {parseHtmlCss != null && <p className="text-xs text-slate-500">Parse HTML & CSS (CPU): {sec(parseHtmlCss)}</p>}
          </div>
          {lanes.filter((l) => l.key !== 'other').slice(0, 3).map((l) => (
            <div key={l.key} className="rounded-xl border border-slate-200 p-3 dark:border-white/10">
              <p className="text-[11px] font-semibold uppercase text-slate-500">{l.label} · {l.list.length}</p>
              <p className="mt-1 text-sm text-slate-700 dark:text-slate-200">Download <b>{sec(l.downloadMs)}</b> total · {formatBytes(l.bytes)}</p>
              {l.key === 'js' && <p className="text-sm text-slate-700 dark:text-slate-200">Execution <b className={l.execMs > 2000 ? 'text-red-500' : ''}>{sec(l.execMs)}</b>{scriptEval != null ? ` (evaluation ${sec(scriptEval)})` : ''}</p>}
              {l.key === 'css' && <p className="text-xs text-slate-500">{l.list.filter((r) => r.blocking).length} render-blocking</p>}
              {l.key === 'image' && <p className="text-xs text-slate-500">Images do not block rendering</p>}
            </div>
          ))}
        </div>

        <OverviewDiagram data={data} />

        {/* legend */}
        <div className="flex flex-wrap gap-x-4 gap-y-1.5 text-xs text-slate-600 dark:text-slate-300">
          {[['HTML download / parsing', C.html], ['Rendering paused (waiting for CSS/JS)', C.paused], ['CSS download', C.css], ['Script download', C.download], ['Script execution', C.exec], ['Image download', C.image], ['Font download', C.font]].map(([l, c]) => (
            <span key={l} className="inline-flex items-center gap-1.5"><span className="h-2.5 w-4 rounded-sm" style={{ background: c }} />{l}</span>
          ))}
        </div>

        <button type="button" onClick={() => setShowFiles((v) => !v)} className="inline-flex items-center gap-1 text-sm font-semibold text-brand-700 hover:underline dark:text-brand-300" aria-expanded={showFiles}>
          <ChevronDown size={15} className={cx('transition', showFiles && 'rotate-180')} /> {showFiles ? 'Hide per-file timeline' : 'Show per-file timeline'}
        </button>

        {/* timeline */}
        {showFiles && (
        <div className="overflow-x-auto">
          <div className="min-w-[720px]">
            <div className="relative ml-36 h-5 text-[10px] text-slate-400">
              {ticks.map((t) => <span key={t} className="absolute -translate-x-1/2" style={{ left: `${(t / max) * 100}%` }}>{sec(t)}</span>)}
            </div>
            <div className="relative">
              {/* HTML lane */}
              <div className="flex items-center gap-2 border-b border-slate-100 py-2 dark:border-white/[0.06]">
                <div className="w-[136px] shrink-0 text-xs font-semibold text-slate-700 dark:text-slate-200">HTML</div>
                <div className="relative h-6 flex-1">
                  {marker(fcp, 'FCP', '#16a34a')}
                  {marker(lcp, 'LCP', '#dc2626')}
                  {doc && <Bar start={doc.startMs} width={doc.durationMs} color={C.html} label="HTML download" title={`HTML download · ${sec(doc.durationMs)} · ${formatBytes(doc.transferSize)}`} max={max} />}
                  <Bar start={docEnd} width={paused} color={C.paused} label="Rendering paused" textDark={false} title={`Rendering paused ${sec(paused)} – waiting for ${blocking.length} render-blocking CSS/JS file(s)`} max={max} />
                  <Bar start={blockEnd} width={Math.max(0, (fcp ?? blockEnd) - blockEnd) || max * 0.04} color={C.html} label="HTML parsing / render" title="HTML parsing continues and the page renders" max={max} />
                </div>
              </div>
              {lanes.map((lane) => {
                const all = openLane[lane.key];
                const shown = all ? lane.list : [...lane.list].sort((a, b) => b.durationMs + (b.execMs || 0) - (a.durationMs + (a.execMs || 0))).slice(0, ROWS).sort((a, b) => a.startMs - b.startMs);
                return (
                  <div key={lane.key} className="border-b border-slate-100 py-2 dark:border-white/[0.06]">
                    <div className="mb-1 flex items-center gap-2">
                      <div className="w-[136px] shrink-0 text-xs font-semibold text-slate-700 dark:text-slate-200">{lane.label} <span className="font-normal text-slate-400">({lane.list.length})</span></div>
                      {lane.list.length > ROWS && (
                        <button type="button" onClick={() => setOpenLane((o) => ({ ...o, [lane.key]: !o[lane.key] }))} className="inline-flex items-center gap-1 text-[11px] font-medium text-brand-700 hover:underline dark:text-brand-300">
                          <ChevronDown size={12} className={cx('transition', all && 'rotate-180')} /> {all ? 'Show slowest only' : `Show all ${lane.list.length}`}
                        </button>
                      )}
                    </div>
                    <div className="space-y-1">
                      {shown.map((r) => (
                        <div key={r.url} className="flex items-center gap-2">
                          <div className="w-[136px] shrink-0 truncate text-[11px] text-slate-500" title={r.url}>
                            {r.blocking && <span className="mr-1 rounded bg-red-500/15 px-1 text-[9px] font-bold text-red-500">BLOCKS</span>}
                            {fileName(r.url) || shortUrl(r.url, 30)}
                          </div>
                          <div className="relative h-5 flex-1">
                            {marker(fcp, '', '#16a34a')}
                            {marker(lcp, '', '#dc2626')}
                            <Bar
                              h="h-5"
                              start={r.startMs}
                              width={r.durationMs}
                              color={lane.key === 'css' ? C.css : lane.key === 'js' ? C.download : lane.key === 'image' ? C.image : lane.key === 'font' ? C.font : C.other}
                              label={lane.key === 'js' ? 'download' : sec(r.durationMs)}
                              title={`${fileName(r.url)} · download ${sec(r.durationMs)} (from ${sec(r.startMs)}) · ${formatBytes(r.transferSize)}${r.blocking ? ' · render-blocking' : ''}`}
                              max={max}
                            />
                            {lane.key === 'js' && r.execMs > 0 && (
                              <Bar h="h-5" start={r.startMs + r.durationMs} width={r.execMs} color={C.exec} label="execution" title={`${fileName(r.url)} · execution ${formatMs(r.execMs)}${r.parseMs ? ` (parse/compile ${formatMs(r.parseMs)})` : ''}`} max={max} />
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
        )}
        <p className="text-xs text-slate-500">
          Download times are measured by Lighthouse (simulated {report.strategy === 'desktop' ? 'desktop' : 'mobile 4G'} network). Script execution is each script’s measured CPU time, drawn right after its download – the exact moment the browser ran it can differ. “Rendering paused” lasts until the last render-blocking CSS/JS file has downloaded. Hover a bar for details.
        </p>
      </div>
    </Card>
  );
}
