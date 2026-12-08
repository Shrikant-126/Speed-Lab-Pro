import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { TerminalSquare, AlertTriangle, XCircle, Wrench, ExternalLink, FileX, ShieldAlert, CheckCircle2, Lightbulb } from 'lucide-react';
import { shortUrl, fileName } from '@speedlab/shared/format';
import RequireReport from '../components/RequireReport.jsx';
import { ownerOf } from '../components/ResourceBreakdown.jsx';
import { PageHeader, Card, Badge, Stat, Notice, EmptyState, Tabs, cx } from '../components/ui.jsx';

const FILTERS = [
  { key: 'all', label: 'All' },
  { key: 'error', label: 'Errors' },
  { key: 'warning', label: 'Warnings' },
  { key: 'network', label: 'Missing files' },
  { key: 'issue', label: 'Browser issues' },
];
const ORIGIN = { console: 'Console', exception: 'Uncaught exception', network: 'Network', deprecation: 'Deprecation', issue: 'Browser issue' };

function ConsoleItem({ it, platform }) {
  const owner = it.url && /^https?:/.test(it.url) ? ownerOf({ url: it.url }) : null;
  const tip = platform === 'wordpress' ? it.wordpress : platform === 'shopify' ? it.shopify : null;
  return (
    <li className="rounded-2xl border border-slate-200 p-4 dark:border-white/[0.08]">
      <div className="flex flex-wrap items-center gap-2">
        {it.level === 'error' ? <XCircle size={16} className="text-red-500" /> : <AlertTriangle size={16} className="text-amber-500" />}
        <Badge tone={it.level === 'error' ? 'red' : 'amber'}>{it.category}</Badge>
        <Badge>{ORIGIN[it.origin] || it.origin}</Badge>
        {it.count > 1 && <Badge tone="slate">{it.count}×</Badge>}
        {owner && <Badge tone={owner.tone}>{owner.label}</Badge>}
      </div>
      <pre className="mt-2 whitespace-pre-wrap break-words rounded-xl bg-slate-950 p-3 font-mono text-xs leading-relaxed text-red-200">{it.text}</pre>
      {it.url && (
        <p className="mt-1.5 flex flex-wrap items-center gap-1 text-xs text-slate-500">
          <span>at</span>
          <a href={it.url} target="_blank" rel="noopener noreferrer nofollow" className="inline-flex items-center gap-1 font-medium text-brand-700 hover:underline dark:text-brand-300" title={it.url}>
            {fileName(it.url) || shortUrl(it.url, 60)}{it.line ? `:${it.line}${it.column ? `:${it.column}` : ''}` : ''} <ExternalLink size={11} />
          </a>
          <span className="truncate text-slate-400">({shortUrl(it.url, 70)})</span>
        </p>
      )}
      {it.related?.length > 0 && <p className="mt-1 text-xs text-slate-500">Also: {it.related.map((u) => shortUrl(u, 50)).join(', ')}</p>}
      <div className="mt-3 grid gap-2 md:grid-cols-2">
        <p className="rounded-xl bg-slate-50 p-2.5 text-sm text-slate-700 dark:bg-white/[0.04] dark:text-slate-200"><b className="mb-0.5 block text-xs uppercase tracking-wide text-slate-500">Why it happens</b>{it.why}</p>
        <p className="flex gap-2 rounded-xl bg-brand-400/10 p-2.5 text-sm text-slate-700 dark:text-slate-200">
          <Wrench size={15} className="mt-0.5 shrink-0 text-brand-600 dark:text-brand-300" />
          <span><b className="mb-0.5 block text-xs uppercase tracking-wide text-slate-500">How to fix</b>{it.fix}</span>
        </p>
      </div>
      {tip && (
        <p className="mt-2 flex gap-2 rounded-xl border border-sky-200 bg-sky-50 p-2.5 text-sm text-sky-900 dark:border-sky-500/30 dark:bg-sky-500/10 dark:text-sky-100">
          <Lightbulb size={15} className="mt-0.5 shrink-0" />
          <span><b>{platform === 'wordpress' ? 'WordPress' : 'Shopify'}:</b> {tip}</span>
        </p>
      )}
    </li>
  );
}

function ConsolePage({ report }) {
  const data = report.console;
  const [filter, setFilter] = useState('all');
  const platform = report.platform?.name === 'wordpress' || report.platform?.name === 'shopify' ? report.platform.name : null;
  const items = useMemo(() => {
    const all = data?.items || [];
    if (filter === 'error' || filter === 'warning') return all.filter((i) => i.level === filter);
    if (filter === 'network') return all.filter((i) => ['not-found', 'server-error', 'blocked-network', 'favicon'].includes(i.ruleId) || i.origin === 'network');
    if (filter === 'issue') return all.filter((i) => i.origin === 'issue' || i.origin === 'deprecation');
    return all;
  }, [data, filter]);

  return (
    <div className="space-y-6">
      <PageHeader icon={TerminalSquare} title="Console" description="JavaScript errors, missing files and browser warnings on this page – what each one means and how to fix it." />
      {!data ? (
        <Notice tone="warn">This report was created before the Console tab was added. Press <b>Retest</b> on the Overview page to collect console errors.</Notice>
      ) : (
        <>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <Stat label="Errors" value={data.counts.errors} tone={data.counts.errors ? 'text-red-600 dark:text-red-400' : 'text-emerald-600 dark:text-emerald-400'} icon={XCircle} />
            <Stat label="Warnings" value={data.counts.warnings} tone={data.counts.warnings ? 'text-amber-600 dark:text-amber-400' : undefined} icon={AlertTriangle} />
            <Stat label="Missing / failed files" value={data.counts.network} icon={FileX} />
            <Stat label="Browser issues" value={data.counts.browserIssues} hint="Deprecations, cookies, mixed content, CSP" icon={ShieldAlert} />
          </div>
          {!data.items.length ? (
            <Card className="p-6">
              <p className="flex items-center gap-2 text-sm font-medium text-emerald-700 dark:text-emerald-300"><CheckCircle2 size={18} /> No console errors or browser warnings were reported while this page loaded.</p>
            </Card>
          ) : (
            <Card className="p-5">
              <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
                <Tabs tabs={FILTERS.map((f) => ({ ...f, count: f.key === 'all' ? data.items.length : undefined }))} value={filter} onChange={setFilter} />
                <p className="text-xs text-slate-500">Identical messages from the same file are grouped (×N).</p>
              </div>
              {items.length ? (
                <ol className="space-y-3">{items.map((it, i) => <ConsoleItem key={`${it.text}-${i}`} it={it} platform={platform} />)}</ol>
              ) : (
                <EmptyState title="Nothing in this filter" className="py-6" />
              )}
            </Card>
          )}
          <p className="text-xs text-slate-500">
            Collected while the page loaded{data.sources.browser ? ' (Lighthouse + browser)' : ' by Lighthouse'}. Errors that only happen after a click or scroll are not included – press F12 → Console on the live site to see those. Scripts slowing the page? See the <Link to="/javascript" className="text-brand-700 hover:underline dark:text-brand-300">JavaScript Analyzer</Link>.
          </p>
        </>
      )}
    </div>
  );
}

export default function Console() {
  return <RequireReport title="Console">{(report) => <ConsolePage report={report} />}</RequireReport>;
}
