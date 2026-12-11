// CLS debugger (Core Web Vitals page):
// - "Shift map": the page screenshot with every element that shifted (or can shift) outlined and
//   numbered, next to the cause and the fix.
// - "Missing sizes": scans the live page HTML for images / embeds / ad slots / widget containers
//   without reserved space and gives the fixed HTML with the real image sizes.

import { useState } from 'react';
import { Move, ScanSearch, ImageOff } from 'lucide-react';
import { shortUrl } from '@speedlab/shared/format';
import { api } from '../lib/api.js';
import CodeBlock from './CodeBlock.jsx';
import { Card, CardHeader, Tabs, Button, Notice, Badge, cx } from './ui.jsx';

const cache = new Map();

function ShiftMap({ report }) {
  const shot = report.diagnosis?.screenshot;
  const items = report.diagnosis?.metrics?.cls?.items || [];
  const [active, setActive] = useState(null);
  if (!report.diagnosis) return <Notice>This report was created before element diagnosis was added. Press Retest to get the shift map.</Notice>;
  if (!items.length) {
    return <p className="rounded-2xl border border-dashed border-slate-300 p-6 text-center text-sm text-slate-500 dark:border-white/10">No layout shifts or unsized images were found in this {report.strategy} run. Use “Missing sizes” to check the live HTML as well.</p>;
  }
  const placed = items.map((it, i) => ({ ...it, n: i + 1 })).filter((it) => it.element?.rect && shot?.data);
  const displayW = shot ? Math.min(shot.width, report.strategy === 'mobile' ? 360 : 640) : 0;
  const s = shot ? displayW / shot.width : 1;
  const maxH = 900;
  return (
    <div className="grid gap-5 lg:grid-cols-[auto_minmax(0,1fr)]">
      {shot?.data ? (
        <div className="relative mx-auto overflow-y-auto overflow-x-hidden rounded-xl border border-slate-200 bg-slate-100 dark:border-white/10 dark:bg-white/5" style={{ width: displayW, maxHeight: maxH }}>
          <div className="relative" style={{ width: displayW, height: (shot.height || 0) * s }}>
            <img src={shot.data} alt="Page screenshot" className="absolute left-0 top-0 max-w-none" style={{ width: displayW }} />
            {placed.map((it) => (
              <button
                key={it.n}
                type="button"
                onMouseEnter={() => setActive(it.n)}
                onMouseLeave={() => setActive(null)}
                onClick={() => setActive(it.n)}
                className={cx('absolute rounded-sm border-2 transition', it.value ? 'border-[#ff4e42] bg-[#ff4e42]/15' : 'border-[#ffa400] bg-[#ffa400]/15', active === it.n && 'z-10 bg-white/30 ring-4 ring-white/70')}
                style={{ left: it.element.rect.left * s, top: it.element.rect.top * s, width: Math.max(6, it.element.rect.width * s), height: Math.max(6, it.element.rect.height * s) }}
                aria-label={`Element ${it.n}`}
              >
                <span className={cx('absolute -left-2 -top-2 flex h-5 min-w-5 items-center justify-center rounded-full px-1 text-[11px] font-bold text-white shadow', it.value ? 'bg-[#ff4e42]' : 'bg-[#ffa400]')}>{it.n}</span>
              </button>
            ))}
          </div>
        </div>
      ) : (
        <div className="flex h-40 w-64 items-center justify-center rounded-xl border border-dashed border-slate-300 text-xs text-slate-400 dark:border-white/10"><ImageOff size={16} className="mr-1.5" /> No screenshot in this report</div>
      )}
      <div className="min-w-0 space-y-2">
        <div className="flex flex-wrap gap-3 text-xs text-slate-500">
          <span className="inline-flex items-center gap-1.5"><span className="h-3 w-3 rounded-sm border-2 border-[#ff4e42] bg-[#ff4e42]/15" /> shifted in this load</span>
          <span className="inline-flex items-center gap-1.5"><span className="h-3 w-3 rounded-sm border-2 border-[#ffa400] bg-[#ffa400]/15" /> can shift (no reserved space)</span>
          {shot?.kind === 'viewport' && <span>Only the first screen is in the screenshot.</span>}
        </div>
        <ol className="space-y-2">
          {items.map((it, i) => (
            <li
              key={`${it.title}-${i}`}
              onMouseEnter={() => setActive(i + 1)}
              onMouseLeave={() => setActive(null)}
              className={cx('min-w-0 break-words rounded-xl border p-3 text-sm transition', active === i + 1 ? 'border-brand-400 bg-brand-400/5' : 'border-slate-200 dark:border-white/10')}
            >
              <div className="flex flex-wrap items-center gap-2">
                <span className={cx('flex h-5 min-w-5 items-center justify-center rounded-full px-1 text-[11px] font-bold text-white', it.value ? 'bg-[#ff4e42]' : 'bg-[#ffa400]')}>{i + 1}</span>
                <span className="min-w-0 break-words font-medium text-slate-900 dark:text-white">{/^https?:/.test(it.title) ? shortUrl(it.title) : it.title}</span>
                {it.valueLabel && <Badge tone={it.value ? 'red' : 'amber'}>{it.valueLabel === 'risk' ? 'can shift' : it.valueLabel}</Badge>}
                {!it.element?.rect && <Badge>not in screenshot</Badge>}
              </div>
              {it.element?.selector && <code className="mt-1 block truncate text-xs text-slate-500" title={it.element.selector}>{it.element.selector}</code>}
              <p className="mt-1 text-xs text-slate-500">Cause: {it.cause}</p>
              <p className="mt-1 text-slate-700 dark:text-slate-300">{it.fix}</p>
            </li>
          ))}
        </ol>
      </div>
    </div>
  );
}

function MissingSizes({ report }) {
  const [url, setUrl] = useState(report.finalUrl || report.url || '');
  const [result, setResult] = useState(() => cache.get(report.finalUrl) || null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [showAll, setShowAll] = useState(false);
  const run = async () => {
    setBusy(true);
    setError(null);
    try {
      const r = await api('/cls/check', { method: 'POST', body: { url } });
      cache.set(report.finalUrl, r);
      setResult(r);
    } catch (e) {
      setError(e.status === 401 ? 'Please sign in to use the CLS checker.' : e.message);
    } finally {
      setBusy(false);
    }
  };
  const items = result?.items || [];
  const shown = showAll ? items : items.slice(0, 12);
  return (
    <div className="space-y-4">
      <p className="text-sm text-slate-600 dark:text-slate-300">Checks the live HTML for things that have no reserved space and push content down when they load: images, videos and iframes without width/height, ad slots and empty widget containers (reviews, banners). Image sizes are measured, so the fixed code has the real numbers.</p>
      <div className="grid gap-3 md:grid-cols-[minmax(0,1fr)_auto]">
        <input className="input" value={url} onChange={(e) => setUrl(e.target.value)} aria-label="Page URL" />
        <Button icon={ScanSearch} loading={busy} disabled={!url.trim()} onClick={run}>{busy ? 'Checking…' : 'Check page'}</Button>
      </div>
      {error && <Notice tone="warn">{error}</Notice>}
      {result && !busy && (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <Badge tone={items.length ? 'amber' : 'green'}>{items.length} element{items.length === 1 ? '' : 's'} without reserved space</Badge>
            {result.counts.aboveFold > 0 && <Badge tone="red">{result.counts.aboveFold} on the first screen</Badge>}
            <Badge>{result.counts.measured} image sizes measured</Badge>
          </div>
          {items.length === 0 ? (
            <Notice>Every image, video and embed in the HTML has width and height – nice. If CLS is still high, the shift comes from content added by JavaScript (see “Shift map”) or from web-font swaps (CSS Analyzer → Font tools).</Notice>
          ) : (
            <>
              <CodeBlock code={result.css} language="css" title="Add once to your main CSS – keeps images responsive with width/height set" />
              <ol className="space-y-3">
                {shown.map((it, i) => (
                  <li key={`${it.snippet}-${i}`} className="min-w-0 space-y-2 break-words rounded-xl border border-slate-200 p-3 dark:border-white/10">
                    <div className="flex flex-wrap items-center gap-2 text-sm">
                      <span className="text-xs font-semibold text-slate-400">#{i + 1}</span>
                      <Badge tone="amber">{it.kind}</Badge>
                      {it.aboveFold && <Badge tone="red">first screen</Badge>}
                      {it.size && <Badge tone="slate">{it.size.width} × {it.size.height}px</Badge>}
                      {it.src && <span className="max-w-[360px] truncate text-xs text-slate-400" title={it.src}>{shortUrl(it.src, 70)}</span>}
                    </div>
                    <CodeBlock code={it.snippet} language="html" title="Before" tone="before" maxHeight={120} />
                    {it.fixed && <CodeBlock code={it.fixed} language="html" title="After" tone="after" maxHeight={140} />}
                    <p className="text-xs text-slate-500">{it.note}</p>
                  </li>
                ))}
              </ol>
              {items.length > shown.length && <Button size="sm" variant="secondary" onClick={() => setShowAll(true)}>Show all {items.length}</Button>}
              <p className="text-xs text-slate-400">The tags come from the HTML the server sends. In WordPress/Shopify themes the tag is built by the theme or a plugin – add the width/height there (or enable “Add missing image dimensions” in WP Rocket / Perfmatters / LiteSpeed).</p>
            </>
          )}
        </div>
      )}
    </div>
  );
}

export default function ClsTools({ report }) {
  const [tab, setTab] = useState('map');
  return (
    <Card id="cls-tools" className="scroll-mt-20">
      <CardHeader
        icon={Move}
        title="CLS debugger"
        subtitle="See which elements move and fix them with the right sizes"
        actions={<Tabs tabs={[{ key: 'map', label: 'Shift map' }, { key: 'sizes', label: 'Missing sizes' }]} value={tab} onChange={setTab} />}
      />
      <div className="p-5">{tab === 'map' ? <ShiftMap report={report} /> : <MissingSizes report={report} />}</div>
    </Card>
  );
}
