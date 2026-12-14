// Lazy loading overview for both devices: images above / below the first screen and which use
// lazy loading (report.lazyLoading – shared/src/analysis/lazyLoading.js).
import { useState } from 'react';
import { Layers, Smartphone, Monitor, CheckCircle2, AlertTriangle, XCircle } from 'lucide-react';
import { formatBytes, fileName } from '@speedlab/shared/format';
import { useApp } from '../context/AppContext.jsx';
import ImgThumb from './ImgThumb.jsx';
import { Card, CardHeader, Badge, cx } from './ui.jsx';

const SOURCE = {
  measured: ['green', 'Measured in Chrome'],
  mixed: ['blue', 'Mostly measured'],
  estimate: ['amber', 'Estimated from HTML'],
};
const BASIS = { inspection: 'browser', lcp: 'LCP image', lighthouse: 'Lighthouse', priority: 'Chrome priority', estimate: 'estimate' };
const STATUS = {
  'ok-eager': ['green', 'Loads immediately ✓'],
  'lazy-above': ['red', 'Lazy – should not be'],
  'ok-lazy': ['green', 'Lazy ✓'],
  'not-lazy': ['amber', 'Not lazy'],
};

function verdict(d) {
  if (!d.native && !d.library) return { tone: 'red', Icon: XCircle, text: 'No lazy loading on this page – every image downloads during the first load.' };
  if (!d.belowNotLazy && !d.aboveLazy) return { tone: 'green', Icon: CheckCircle2, text: 'Lazy loading is set up correctly.' };
  const parts = [];
  if (d.belowNotLazy) parts.push(`${d.belowNotLazy} image${d.belowNotLazy > 1 ? 's' : ''} below the fold ${d.belowNotLazy > 1 ? 'are' : 'is'} not lazy${d.belowNotLazyBytes ? ` (${formatBytes(d.belowNotLazyBytes)} loaded too early)` : ''}`);
  if (d.aboveLazy) parts.push(`${d.aboveLazy} image${d.aboveLazy > 1 ? 's' : ''} on the first screen ${d.aboveLazy > 1 ? 'are' : 'is'} lazy (slower to appear)`);
  return { tone: 'amber', Icon: AlertTriangle, text: `${parts.join('; ')}.` };
}

const TONE_TEXT = { green: 'text-emerald-600 dark:text-emerald-400', amber: 'text-amber-600 dark:text-amber-400', red: 'text-rose-600 dark:text-rose-400' };

function Box({ title, count, children }) {
  return (
    <div className="min-w-0 rounded-xl border border-slate-200 p-3 dark:border-white/10">
      <p className="text-xs font-medium text-slate-500">{title}</p>
      <p className="num mt-0.5 text-2xl text-slate-900 dark:text-white">{count}</p>
      <div className="mt-1 space-y-0.5 text-xs">{children}</div>
    </div>
  );
}

/** Eager = no lazy loading, downloaded with the page. Fine on the first screen, wasteful below it. */
function EagerGroup({ title, hint, list, tone }) {
  if (!list.length) return null;
  return (
    <div className="min-w-0">
      <p className={cx('text-xs font-semibold', TONE_TEXT[tone])}>
        {title} ({list.length})
      </p>
      <p className="mb-1.5 text-[11px] text-slate-500">{hint}</p>
      <ul className="max-h-[320px] space-y-1 overflow-y-auto pr-1">
        {list.map((i, n) => (
          <li key={`${i.url}-${n}`} className="flex items-center gap-2 rounded-lg bg-white px-2 py-1 text-xs dark:bg-white/[0.03]">
            <ImgThumb src={i.url} size={26} />
            <span className="min-w-0 flex-1 truncate text-slate-700 dark:text-slate-200" title={i.url}>
              {i.isLcp && <Badge tone="violet" className="mr-1">LCP</Badge>}
              {fileName(i.url || '') || i.url}
            </span>
            <span className="shrink-0 text-[11px] text-slate-400">
              {i.loading === 'eager' ? 'loading="eager"' : 'no loading attr'}
              {i.bytes ? ` · ${formatBytes(i.bytes)}` : ''}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function EagerImages({ items }) {
  const eager = items.filter((i) => !i.lazy);
  const above = eager.filter((i) => i.aboveFold);
  const below = eager.filter((i) => !i.aboveFold).sort((a, b) => (b.bytes || 0) - (a.bytes || 0));
  return (
    <div className="space-y-3 rounded-xl border border-slate-200 p-3 dark:border-white/10">
      <p className="text-sm font-semibold text-slate-900 dark:text-white">
        Eager images – load immediately ({eager.length})
      </p>
      {!eager.length && <p className="text-xs text-slate-500">None – every image is lazy-loaded (check that the first-screen images are not).</p>}
      <EagerGroup title="On the first screen ✓" hint="Correct – these must load immediately (logo, hero, LCP image)." list={above} tone="green" />
      <EagerGroup title="Below the fold – should be lazy" hint='Add loading="lazy" decoding="async" to these images.' list={below} tone="amber" />
    </div>
  );
}

export function DeviceColumn({ device, report, active }) {
  const [open, setOpen] = useState(false);
  const Icon = device === 'desktop' ? Monitor : Smartphone;
  const d = report?.lazyLoading;
  return (
    <div className={cx('min-w-0 space-y-3 rounded-2xl p-4', active ? 'bg-brand-500/[0.06] ring-1 ring-brand-400/40' : 'bg-slate-50 dark:bg-white/[0.02]')}>
      <div className="flex flex-wrap items-center gap-2">
        <Icon size={16} />
        <p className="font-semibold capitalize text-slate-900 dark:text-white">{device}</p>
        {d && <Badge tone={SOURCE[d.source][0]}>{SOURCE[d.source][1]}</Badge>}
      </div>
      {!report ? (
        <p className="text-sm text-slate-500">No {device} scan loaded – scan with “Both” devices to compare.</p>
      ) : !d ? (
        <p className="text-sm text-slate-500">Not available for this scan – run a new scan to see it.</p>
      ) : (
        <>
          {(() => {
            const v = verdict(d);
            return (
              <p className={cx('flex items-start gap-1.5 text-sm font-medium', TONE_TEXT[v.tone])}>
                <v.Icon size={16} className="mt-0.5 shrink-0" /> {v.text}
              </p>
            );
          })()}
          <div className="grid grid-cols-2 gap-2">
            <Box title="Above the fold (first screen)" count={d.above}>
              <p className="text-slate-500">loads immediately: {d.above - d.aboveLazy}</p>
              <p className={d.aboveLazy ? 'font-medium text-rose-600 dark:text-rose-400' : 'text-slate-500'}>lazy: {d.aboveLazy}{d.aboveLazy ? ' ✗' : ''}</p>
            </Box>
            <Box title="Below the fold" count={d.below}>
              <p className="text-emerald-600 dark:text-emerald-400">lazy: {d.belowLazy} ✓</p>
              <p className={d.belowNotLazy ? 'font-medium text-amber-600 dark:text-amber-400' : 'text-slate-500'}>
                not lazy: {d.belowNotLazy}
                {d.belowNotLazyBytes ? ` · ${formatBytes(d.belowNotLazyBytes)}` : ''}
              </p>
            </Box>
          </div>
          <p className="text-xs text-slate-500">
            {d.total} images · native loading="lazy": {d.native} · JavaScript lazy library: {d.library}
            {d.estimated > 0 && d.source !== 'estimate' ? ` · ${d.estimated} position${d.estimated > 1 ? 's' : ''} estimated` : ''}
          </p>
          <EagerImages items={d.items} />
          <button type="button" onClick={() => setOpen((o) => !o)} className="text-xs font-medium text-brand-600 underline dark:text-brand-300">
            {open ? 'Hide all images' : `Show all images (${d.items.length})`}
          </button>
          {open && (
            <ul className="max-h-[420px] space-y-1 overflow-y-auto pr-1">
              {[...d.items]
                .sort((a, b) => Number(b.aboveFold) - Number(a.aboveFold) || (b.status === 'lazy-above' || b.status === 'not-lazy') - (a.status === 'lazy-above' || a.status === 'not-lazy'))
                .map((i, n) => (
                  <li key={`${i.url}-${n}`} className="flex items-center gap-2 rounded-lg bg-white px-2 py-1.5 text-xs dark:bg-white/[0.03]">
                    <ImgThumb src={i.url} size={28} />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-slate-700 dark:text-slate-200" title={i.url}>
                        {i.isLcp && <Badge tone="violet" className="mr-1">LCP</Badge>}
                        {fileName(i.url || '') || i.url}
                      </span>
                      <span className="block text-[11px] text-slate-400">
                        {i.aboveFold ? 'Above' : 'Below'} the fold ({BASIS[i.basis] || i.basis}) · {i.loading === 'lazy' ? 'loading="lazy"' : i.lazyLib ? 'JS lazy library' : 'no lazy'}
                        {i.bytes ? ` · ${formatBytes(i.bytes)}` : i.loaded ? '' : ' · not downloaded'}
                      </span>
                    </span>
                    <Badge tone={STATUS[i.status][0]}>{STATUS[i.status][1]}</Badge>
                  </li>
                ))}
            </ul>
          )}
        </>
      )}
    </div>
  );
}

export default function LazyLoadingCard({ report }) {
  const { reports } = useApp();
  const byDevice = { mobile: reports?.mobile || null, desktop: reports?.desktop || null };
  byDevice[report.strategy] = report;
  return (
    <Card id="lazy-loading" className="scroll-mt-20">
      <CardHeader icon={Layers} title="Lazy loading – above & below the fold" subtitle="How many images are on the first screen and which ones use lazy loading, for mobile and desktop" />
      <div className="grid gap-4 p-5 md:grid-cols-2">
        <DeviceColumn device="mobile" report={byDevice.mobile} active={report.strategy === 'mobile'} />
        <DeviceColumn device="desktop" report={byDevice.desktop} active={report.strategy === 'desktop'} />
      </div>
      <div className="space-y-1 border-t border-slate-100 px-5 py-4 text-xs text-slate-500 dark:border-white/[0.06]">
        <p>
          <b>Rule:</b> images on the first screen (logo, hero, LCP image) must load immediately – no loading="lazy", hero with fetchpriority="high". Every image below the fold should have
          loading="lazy" decoding="async", so it downloads only when the visitor scrolls near it.
        </p>
        <p>Position comes from the real Chrome run for each device (image priority, Lighthouse “offscreen images”, the LCP image); “estimate” means it was judged from the image’s place in the HTML.</p>
      </div>
    </Card>
  );
}
