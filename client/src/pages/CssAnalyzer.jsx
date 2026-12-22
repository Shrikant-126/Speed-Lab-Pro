import { Palette, Type } from 'lucide-react';
import { formatBytes, formatMs, shortUrl, fileName } from '@speedlab/shared/format';
import RequireReport from '../components/RequireReport.jsx';
import IssueCard from '../components/IssueCard.jsx';
import ResourceHints from '../components/ResourceHints.jsx';
import { SectionsProvider, SectionNav, Section } from '../components/Sections.jsx';
import CssOptimizer from '../components/CssOptimizer.jsx';
import FontTools from '../components/FontTools.jsx';
import Minifier from '../components/Minifier.jsx';
import { jumpTo, useHashJump, JumpStat, UnusedFilesCard, RenderBlockingCard } from '../components/ResourceBreakdown.jsx';
import { Card, CardHeader, PageHeader, Badge, EmptyState } from '../components/ui.jsx';

function UnusedBar({ percent, bytes }) {
  if (percent == null) return <span className="text-slate-400">Unavailable</span>;
  const p = Math.max(0, Math.min(100, percent));
  return (
    <div className="min-w-[140px]">
      <div className="flex justify-between text-xs">
        <span className="tabular-nums">{formatBytes(bytes)}</span>
        <span className="tabular-nums text-slate-500">{p.toFixed(0)}%</span>
      </div>
      <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800">
        <div className="h-full rounded-full" style={{ width: `${p}%`, background: p > 60 ? '#ff4e42' : p > 30 ? '#ffa400' : '#0cce6b' }} />
      </div>
    </div>
  );
}

const CSS_SECTIONS = [
  { id: 'css-unused', label: 'Unused CSS' },
  { id: 'css-render-blocking', label: 'Render-blocking' },
  { id: 'css-tools', label: 'CSS tools' },
  { id: 'css-minify', label: 'Minify CSS' },
  { id: 'css-hints', label: 'Preload & hints' },
  { id: 'css-files', label: 'All stylesheets' },
  { id: 'css-fonts', label: 'Web fonts' },
  { id: 'font-tools', label: 'Font tools' },
  { id: 'css-recs', label: 'Recommendations' },
];

function CssPage({ report }) {
  useHashJump();
  const css = report.css || { files: [], fonts: [], totals: {} };
  const files = css.files || [];
  const fonts = css.fonts || [];
  const t = css.totals || {};
  const issues = (report.issues || []).filter((i) => i.category === 'css' || i.category === 'fonts');

  return (
    <SectionsProvider sections={CSS_SECTIONS}>
    <div className="space-y-6">
      <PageHeader icon={Palette} title="CSS Analyzer" description="Render-blocking, unused, large and duplicate CSS, @import chains, selector counts and web-font loading." />
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
        <JumpStat target="css-files" label="Stylesheets" value={t.count ?? files.length} />
        <JumpStat target="css-files" label="CSS transferred" value={formatBytes(t.bytes)} />
        <JumpStat target="css-unused" label="Unused CSS" hint="Click to see which files" value={formatBytes(t.unusedBytes)} tone="text-amber-600 dark:text-amber-400" />
        <JumpStat target="css-render-blocking" label="Render-blocking" hint="CSS files · click for details" value={t.renderBlocking ?? 0} tone={t.renderBlocking ? 'text-red-600 dark:text-red-400' : undefined} />
        <JumpStat target="css-files" label="Inline CSS" value={t.inlineStyleBytes == null ? 'Unavailable' : formatBytes(t.inlineStyleBytes)} hint="Critical CSS indicator" />
      </div>

      <SectionNav />
      <Section id="css-unused"><UnusedFilesCard id="css-unused" files={files} kind="css" /></Section>
      <Section id="css-render-blocking"><RenderBlockingCard id="css-render-blocking" report={report} /></Section>
      <Section id="css-tools"><CssOptimizer report={report} /></Section>
      <Section id="css-minify"><Minifier type="css" id="css-minify" files={files} /></Section>
      <Section id="css-hints"><ResourceHints report={report} /></Section>

      <Section id="css-files">
      <Card id="css-files" className="scroll-mt-20">
        <CardHeader title="All stylesheets" subtitle="Unused bytes come from Lighthouse or Chrome CSS coverage · click a red value for details" />
        {files.length ? (
          <div className="overflow-x-auto p-2">
            <table className="table">
              <thead>
                <tr>
                  <th>Stylesheet</th>
                  <th>Size</th>
                  <th>Render-blocking</th>
                  <th>Unused</th>
                  <th>Selectors</th>
                  <th>@import</th>
                  <th>Duplicate rules</th>
                </tr>
              </thead>
              <tbody>
                {files.map((f) => (
                  <tr key={f.url}>
                    <td>
                      <p className="max-w-[300px] truncate font-medium" title={f.url}>{fileName(f.url)}</p>
                      <p className="max-w-[300px] truncate text-xs text-slate-400">{shortUrl(f.url, 50)}</p>
                      {f.thirdParty && <Badge tone="violet" className="mt-0.5">3rd party</Badge>}
                    </td>
                    <td className="tabular-nums">{f.transferSize != null ? formatBytes(f.transferSize) : '—'}</td>
                    <td>{f.renderBlocking ? <button type="button" onClick={() => jumpTo('css-render-blocking')}><Badge tone="red">Yes{f.blockingMs ? ` · ${formatMs(f.blockingMs)}` : ''} →</Badge></button> : <Badge tone="green">No</Badge>}</td>
                    <td>{f.unusedBytes ? <button type="button" className="w-full text-left" onClick={() => jumpTo('css-unused')}><UnusedBar percent={f.unusedPercent} bytes={f.unusedBytes} /></button> : <UnusedBar percent={f.unusedPercent} bytes={f.unusedBytes} />}</td>
                    <td className="tabular-nums">{f.selectors != null ? f.selectors.toLocaleString() : '—'}</td>
                    <td>{f.imports?.length ? <Badge tone="amber">{f.imports.length}</Badge> : '—'}</td>
                    <td className="tabular-nums">{f.duplicateRules != null ? f.duplicateRules : '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="p-5"><EmptyState icon={Palette} title="No external stylesheets detected" /></div>
        )}
      </Card>
      </Section>

      <Section id="css-fonts">
      <Card>
        <CardHeader icon={Type} title="Web fonts" subtitle={`${fonts.length} font file${fonts.length === 1 ? '' : 's'}`} />
        {fonts.length ? (
          <div className="overflow-x-auto p-2">
            <table className="table">
              <thead><tr><th>Font</th><th>Format</th><th>Size</th><th>Preloaded</th><th>font-display</th><th>Requested at</th></tr></thead>
              <tbody>
                {fonts.map((f) => (
                  <tr key={f.url}>
                    <td>
                      <p className="max-w-[300px] truncate font-medium" title={f.url}>{f.family || fileName(f.url)}</p>
                      <p className="max-w-[300px] truncate text-xs text-slate-400">{shortUrl(f.url, 50)}</p>
                    </td>
                    <td className="uppercase">{f.format || '—'}</td>
                    <td className="tabular-nums">{formatBytes(f.transferSize)}</td>
                    <td>{f.preloaded ? <Badge tone="green">Yes</Badge> : <Badge>No</Badge>}</td>
                    <td>{f.fontDisplayIssue ? <Badge tone="red">Blocks text</Badge> : <Badge tone="green">OK</Badge>}</td>
                    <td className="tabular-nums">{formatMs(f.startMs)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="p-5"><EmptyState icon={Type} title="No web fonts loaded" /></div>
        )}
      </Card>
      </Section>

      <Section id="font-tools"><FontTools report={report} /></Section>

      <Section id="css-recs" title={`CSS & font recommendations (${issues.length})`}>
        {issues.length ? issues.map((i) => <IssueCard key={i.id} issue={i} report={report} />) : <EmptyState title="No CSS or font issues found" />}
      </Section>
    </div>
    </SectionsProvider>
  );
}

export default function CssAnalyzer() {
  return <RequireReport title="CSS Analyzer">{(report) => <CssPage report={report} />}</RequireReport>;
}
