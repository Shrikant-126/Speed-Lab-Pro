// "Why is this metric slow?" – per metric, the elements/resources Lighthouse blamed, cropped out
// of the Lighthouse screenshot with the element outlined, plus the cause and the fix.
import { createPortal } from 'react-dom';
import { useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Stethoscope, Wrench, X, ImageOff, FileCode2, ChevronDown, ArrowRight } from 'lucide-react';
import { Link } from 'react-router-dom';
import CodeBlock from './CodeBlock.jsx';
import { fixGuide } from '../lib/fixGuides.js';
import { METRICS, rateMetric } from '@speedlab/shared/thresholds';
import { formatMetric, shortUrl } from '@speedlab/shared/format';
import { Card, CardHeader, Tabs, RatingBadge, Notice, Badge, cx } from './ui.jsx';

const TABS = [
  { key: 'fcp', field: 'fcp', lab: 'fcp', label: 'FCP' },
  { key: 'lcp', field: 'lcp', lab: 'lcp', label: 'LCP' },
  { key: 'tbt', field: 'inp', lab: 'tbt', label: 'INP / TBT' },
  { key: 'cls', field: 'cls', lab: 'cls', label: 'CLS' },
  { key: 'ttfb', field: 'ttfb', lab: 'ttfb', label: 'TTFB' },
];
const RANK = { poor: 0, 'needs-improvement': 1, good: 2, unavailable: 3 };

/** Crop of the Lighthouse screenshot around one element, with the element outlined. */
export function ElementShot({ shot, rect, maxW = 240, maxH = 170, pad = 24, onClick }) {
  if (!shot?.data || !rect) {
    return (
      <div className="flex h-24 w-full items-center justify-center rounded-xl border border-dashed border-slate-300 text-xs text-slate-400 dark:border-white/10 sm:w-40">
        <ImageOff size={16} className="mr-1.5" /> Not in screenshot
      </div>
    );
  }
  const pageH = shot.height || rect.top + rect.height + pad;
  // Thin, wide elements (bars) get extra vertical context so the crop stays readable.
  const vPad = Math.max(pad, ((rect.width + pad * 2) / 2.6 - rect.height) / 2);
  const left = Math.max(0, rect.left - pad);
  const top = Math.max(0, rect.top - vPad);
  const right = Math.min(shot.width, rect.left + rect.width + pad);
  const bottom = Math.min(pageH, rect.top + rect.height + vPad);
  const cw = Math.max(1, right - left);
  const ch = Math.max(1, bottom - top);
  const s = Math.min(maxW / cw, maxH / ch, 2);
  const Tag = onClick ? 'button' : 'div';
  return (
    <Tag
      type={onClick ? 'button' : undefined}
      onClick={onClick}
      className={cx('relative block shrink-0 overflow-hidden rounded-xl border border-slate-200 bg-slate-100 dark:border-white/10 dark:bg-white/5', onClick && 'cursor-zoom-in transition hover:shadow-lg')}
      style={{ width: cw * s, height: ch * s }}
      aria-label={onClick ? 'Enlarge element screenshot' : undefined}
    >
      <img src={shot.data} alt="" className="absolute max-w-none" style={{ width: shot.width * s, left: -left * s, top: -top * s }} />
      <span
        className="pointer-events-none absolute rounded-sm border-2 border-[#ff4e42] bg-[#ff4e42]/15"
        style={{ left: (rect.left - left) * s, top: (rect.top - top) * s, width: rect.width * s, height: rect.height * s }}
      />
    </Tag>
  );
}

function Zoom({ shot, item, onClose }) {
  useEffect(() => {
    const onKey = (e) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  const w = Math.min(window.innerWidth - 48, 900);
  useEffect(() => {
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prev;
    };
  }, []);
  return createPortal(
    <div className="fixed inset-0 z-[90] flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm" onClick={onClose} role="dialog" aria-modal="true">
      <div className="relative max-h-full overflow-auto rounded-2xl bg-[#0d1416] p-4" onClick={(e) => e.stopPropagation()}>
        <button type="button" onClick={onClose} className="absolute right-3 top-3 z-10 rounded-full bg-white/10 p-2 text-white hover:bg-white/20" aria-label="Close">
          <X size={16} />
        </button>
        <p className="mb-3 pr-10 text-sm font-medium text-white">{item.title}</p>
        <ElementShot shot={shot} rect={item.element.rect} maxW={w} maxH={window.innerHeight * 0.7} pad={160} />
      </div>
    </div>,
    document.body,
  );
}

function Culprit({ item, shot, index, metric, platform }) {
  const [zoom, setZoom] = useState(false);
  const [howOpen, setHowOpen] = useState(false);
  const guide = fixGuide(item, metric, platform);
  const isElement = !!item.element;
  return (
    <li className="flex flex-col gap-4 rounded-2xl border border-slate-200 p-4 dark:border-white/[0.08] sm:flex-row">
      {isElement ? (
        <ElementShot shot={shot} rect={item.element.rect} onClick={item.element.rect ? () => setZoom(true) : undefined} />
      ) : (
        <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-slate-100 text-slate-500 dark:bg-white/5">
          <FileCode2 size={20} />
        </div>
      )}
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-semibold text-slate-400">#{index + 1}</span>
          <Badge tone="red">{item.cause.split(',')[0]}</Badge>
          {item.valueLabel && <Badge tone={item.valueLabel === 'risk' ? 'amber' : 'slate'}>{item.valueLabel === 'risk' ? 'can shift' : item.valueLabel}</Badge>}
        </div>
        <p className="mt-1.5 break-words font-medium text-slate-900 dark:text-white" title={item.title}>
          {/^https?:/.test(item.title) ? shortUrl(item.title) : item.title}
        </p>
        {item.element?.selector && <code className="mt-1 block truncate text-xs text-slate-500" title={item.element.selector}>{item.element.selector}</code>}
        {item.element?.snippet && <code className="mt-1 block truncate text-[11px] text-slate-400" title={item.element.snippet}>{item.element.snippet}</code>}
        {item.cause.includes(',') && <p className="mt-1.5 text-xs text-slate-500">Causes: {item.cause}</p>}
        {item.related?.length > 0 && (
          <ul className="mt-1.5 space-y-0.5 text-xs text-slate-500">
            {item.related.map((u) => (
              <li key={u} className="truncate" title={u}>↳ {shortUrl(u)}</li>
            ))}
          </ul>
        )}
        <p className="mt-2.5 flex gap-2 rounded-xl bg-brand-400/10 p-2.5 text-sm text-slate-700 dark:text-slate-200">
          <Wrench size={15} className="mt-0.5 shrink-0 text-brand-600 dark:text-brand-300" />
          <span>{item.fix}</span>
        </p>
        {guide && (
          <div className="mt-2">
            <button type="button" onClick={() => setHowOpen((v) => !v)} className="inline-flex items-center gap-1 text-sm font-semibold text-brand-700 hover:underline dark:text-brand-300" aria-expanded={howOpen}>
              <ChevronDown size={15} className={cx('transition', howOpen && 'rotate-180')} /> {howOpen ? 'Hide steps' : 'How to do it'}
            </button>
            {howOpen && (
              <div className="mt-2 space-y-3 rounded-xl border border-slate-200 p-3 dark:border-white/10">
                <ol className="list-decimal space-y-1.5 pl-5 text-sm text-slate-700 dark:text-slate-200">
                  {guide.steps.map((st) => <li key={st}>{st}</li>)}
                </ol>
                {guide.code.map((c) => <CodeBlock key={c.title} code={c.code} language={c.language} title={c.title} tone={c.title === 'After' ? 'after' : c.title === 'Before' ? 'before' : undefined} maxHeight={260} />)}
                {guide.links.length > 0 && (
                  <div className="flex flex-wrap gap-3 text-xs">
                    {guide.links.map((l) => <Link key={l.to} to={l.to} className="inline-flex items-center gap-1 font-medium text-brand-700 hover:underline dark:text-brand-300">{l.label} <ArrowRight size={12} /></Link>)}
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </div>
      {zoom && <Zoom shot={shot} item={item} onClose={() => setZoom(false)} />}
    </li>
  );
}

export default function MetricDiagnosis({ report }) {
  const d = report.diagnosis;
  const ratingOf = (t) => {
    const f = report.field?.metrics?.[t.field];
    if (f && f.rating !== 'unavailable') return { rating: f.rating, value: f.p75, metric: t.field, src: 'real users' };
    const v = report.lab?.[t.lab]?.value ?? null;
    return { rating: rateMetric(t.lab, v), value: v, metric: t.lab, src: 'lab' };
  };
  const worst = [...TABS].sort((a, b) => RANK[ratingOf(a).rating] - RANK[ratingOf(b).rating])[0].key;
  // ?metric=lcp (from the Overview metrics) opens that tab and scrolls here.
  const [params] = useSearchParams();
  const wanted = { inp: 'tbt', si: 'fcp' }[params.get('metric')] || params.get('metric');
  const fromUrl = TABS.some((x) => x.key === wanted) ? wanted : null;
  const [tab, setTab] = useState(fromUrl || worst);
  useEffect(() => setTab(fromUrl || worst), [report.id, worst, fromUrl]);
  const cardRef = useRef(null);
  useEffect(() => {
    if (!fromUrl) return undefined;
    // Open the collapsible section first (Core Web Vitals page), then scroll to the card.
    window.dispatchEvent(new CustomEvent('speedlab:open-section', { detail: { id: 'metric-diagnosis' } }));
    const t = setTimeout(() => (cardRef.current || document.getElementById('metric-diagnosis'))?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 250);
    return () => clearTimeout(t);
  }, [fromUrl]);

  if (!d) {
    return (
      <Card>
        <CardHeader icon={Stethoscope} title="Why is each metric slow?" />
        <div className="p-5">
          <Notice>This report was created before element diagnosis was added. Press Retest to see which elements cause each problem, with screenshots.</Notice>
        </div>
      </Card>
    );
  }
  const t = TABS.find((x) => x.key === tab);
  const r = ratingOf(t);
  const m = d.metrics[tab] || { items: [] };
  return (
    <Card id="metric-diagnosis" className="scroll-mt-24">
      <div ref={cardRef} />
      <CardHeader
        icon={Stethoscope}
        title="Why is each metric slow?"
        subtitle={`Elements and files Lighthouse blamed · ${report.strategy}${d.screenshot?.kind === 'viewport' ? ' · only the first screen is visible in the screenshot' : ''}`}
        actions={
          <Tabs
            tabs={TABS.map((x) => {
              const rr = ratingOf(x);
              return { key: x.key, label: <span className="inline-flex items-center gap-1.5"><span className={cx('h-2 w-2 rounded-full', rr.rating === 'poor' ? 'bg-[#ff4e42]' : rr.rating === 'needs-improvement' ? 'bg-[#ffa400]' : rr.rating === 'good' ? 'bg-[#0cce6b]' : 'bg-slate-400')} />{x.label}</span> };
            })}
            value={tab}
            onChange={setTab}
          />
        }
      />
      <div className="space-y-4 p-5">
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <span className="font-semibold text-slate-900 dark:text-white">{METRICS[r.metric]?.label}</span>
          <span className="tabular-nums text-slate-600 dark:text-slate-300">{formatMetric(r.metric, r.value)}</span>
          <RatingBadge rating={r.rating} />
          <span className="text-xs text-slate-400">({r.src})</span>
        </div>
        {m.note && (
          <Notice tone="warn">
            {m.note}
          </Notice>
        )}
        {m.items.length ? (
          <ol className="space-y-3">
            {m.items.map((item, i) => (
              <Culprit key={`${item.title}-${i}`} item={item} shot={d.screenshot} index={i} metric={tab} platform={report.platform?.name || null} />
            ))}
          </ol>
        ) : (
          <p className="rounded-2xl border border-dashed border-slate-300 p-6 text-center text-sm text-slate-500 dark:border-white/10">
            Lighthouse found no {t.label} culprit in this {report.strategy} run.{report.strategy === 'mobile' ? ' Check the desktop report too.' : ' Check the mobile report too.'}
          </p>
        )}
      </div>
    </Card>
  );
}
