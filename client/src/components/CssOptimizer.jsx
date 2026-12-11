// CSS tools on the CSS Analyzer page:
// - "Critical CSS": generates the above-the-fold CSS to inline in <head> plus non-blocking
//   <link> tags for the full stylesheets.
// - "Remove unused CSS": downloads cleaned (purged + minified) copies of every stylesheet.
// Both run on the server (POST /api/css/optimize), which downloads the page and its CSS.

import { useState } from 'react';
import JSZip from 'jszip';
import { Scissors, Zap, Download, FileDown, Wand2 } from 'lucide-react';
import { formatBytes, fileName, shortUrl } from '@speedlab/shared/format';
import { api, downloadText, downloadBlob } from '../lib/api.js';
import CodeBlock from './CodeBlock.jsx';
import { Card, CardHeader, Tabs, Button, Select, Notice, Badge } from './ui.jsx';

// Results survive switching pages (same browser tab).
const cache = new Map();

const host = (u) => {
  try {
    return new URL(u).host;
  } catch {
    return 'site';
  }
};
const cleanName = (url) => {
  const base = (fileName(url) || 'style.css').split('?')[0] || 'style.css';
  return /\.css$/i.test(base) ? base : `${base}.css`;
};

function Steps({ platform, mode }) {
  if (mode === 'critical') {
    const common = 'Test the page on mobile and desktop after the change, then press Retest in SpeedLab.';
    if (platform === 'wordpress') {
      return (
        <ol className="list-decimal space-y-1 pl-5 text-sm text-slate-600 dark:text-slate-300">
          <li>Easiest: in WP Rocket (File Optimization → “Optimize CSS delivery”), LiteSpeed Cache (Page Optimization → “Load CSS Asynchronously”) or Autoptimize (“Inline and Defer CSS”), paste the critical CSS into the plugin’s critical-CSS box.</li>
          <li>Without a plugin: add the <code>&lt;style id="critical-css"&gt;</code> part to the theme header (WPCode → Header) and load the theme stylesheets with the <code>preload</code> lines instead of normal <code>&lt;link rel="stylesheet"&gt;</code>.</li>
          <li>Clear every cache. {common}</li>
        </ol>
      );
    }
    if (platform === 'shopify') {
      return (
        <ol className="list-decimal space-y-1 pl-5 text-sm text-slate-600 dark:text-slate-300">
          <li>Online Store → Themes → ⋯ → Edit code → <code>layout/theme.liquid</code>. Duplicate the theme first as a backup.</li>
          <li>Paste the <code>&lt;style id="critical-css"&gt;</code> part high in <code>&lt;head&gt;</code>.</li>
          <li>Change each <code>{'{{ \'….css\' | asset_url | stylesheet_tag }}'}</code> that is listed below to the <code>preload</code> + <code>noscript</code> form shown in the code.</li>
          <li>{common}</li>
        </ol>
      );
    }
    return (
      <ol className="list-decimal space-y-1 pl-5 text-sm text-slate-600 dark:text-slate-300">
        <li>Put the <code>&lt;style id="critical-css"&gt;</code> block in <code>&lt;head&gt;</code>, before any other CSS.</li>
        <li>Replace the normal <code>&lt;link rel="stylesheet"&gt;</code> tags of the listed files with the <code>preload</code> + <code>noscript</code> lines.</li>
        <li>{common}</li>
      </ol>
    );
  }
  return (
    <ol className="list-decimal space-y-1 pl-5 text-sm text-slate-600 dark:text-slate-300">
      <li>Keep a backup of the original files.</li>
      <li>
        {platform === 'wordpress'
          ? 'Theme/plugin files are overwritten by updates – put the cleaned CSS in a child theme or use “Remove unused CSS” in WP Rocket / Perfmatters / LiteSpeed for automatic per-page cleaning.'
          : platform === 'shopify'
            ? 'Upload the cleaned file in Edit code → assets (same file name) on a duplicated theme first.'
            : 'Replace the original file on your server or in your build output with the cleaned copy (same name and location).'}
      </li>
      <li>Click through menus, sliders, pop-ups, forms, the cart and other pages. If something looks wrong, add its class name to “Always keep” and generate again.</li>
      <li>Retest in SpeedLab to see the saving.</li>
    </ol>
  );
}

export default function CssOptimizer({ report }) {
  const [tab, setTab] = useState('critical');
  const [url, setUrl] = useState(report.finalUrl || report.url || '');
  const [foldSize, setFoldSize] = useState('normal');
  const [extra, setExtra] = useState('');
  const [safelist, setSafelist] = useState('');
  const [result, setResult] = useState(() => cache.get(report.finalUrl) || null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const platform = report.platform?.name;

  const run = async () => {
    setBusy(true);
    setError(null);
    try {
      const extraUrls = extra.split(/\s+/).map((s) => s.trim()).filter(Boolean).slice(0, 4);
      const r = await api('/css/optimize', { method: 'POST', body: { url, foldSize, safelist, extraUrls } });
      cache.set(report.finalUrl, r);
      setResult(r);
    } catch (e) {
      setError(e.status === 401 ? 'Please sign in to use the CSS tools.' : e.message);
    } finally {
      setBusy(false);
    }
  };

  const files = (result?.files || []).filter((f) => !f.error);
  const failed = (result?.files || []).filter((f) => f.error);
  const downloadAll = async () => {
    const zip = new JSZip();
    const used = new Set();
    for (const f of files) {
      let name = cleanName(f.url);
      for (let i = 2; used.has(name); i += 1) name = cleanName(f.url).replace(/\.css$/i, `-${i}.css`);
      used.add(name);
      zip.file(name, f.css);
    }
    zip.file('README.txt', `Cleaned stylesheets for ${result.page}\nGenerated by SpeedLab Pro on ${new Date().toLocaleString()}.\nUnused rules were removed for the scanned page${result.extraPages ? ` and ${result.extraPages} other page(s)` : ''}.\nReplace the original files with these copies (same name), keep a backup and test every page type.\n\n${files.map((f) => `${cleanName(f.url)}  <-  ${f.url}`).join('\n')}\n`);
    downloadBlob(await zip.generateAsync({ type: 'blob' }), `cleaned-css-${host(result.page)}.zip`);
  };

  return (
    <Card id="css-tools" className="scroll-mt-20">
      <CardHeader
        icon={Wand2}
        title="Fix it: CSS tools"
        subtitle="Generate critical CSS or download stylesheets with the unused rules removed"
        actions={<Tabs tabs={[{ key: 'critical', label: 'Critical CSS' }, { key: 'purge', label: 'Remove unused CSS' }]} value={tab} onChange={setTab} />}
      />
      <div className="space-y-4 p-5">
        <p className="text-sm text-slate-600 dark:text-slate-300">
          {tab === 'critical'
            ? 'Critical CSS is the small part of your CSS needed for the first screen. Inline it in <head> and load the full stylesheets without blocking – the page paints sooner (better FCP and LCP).'
            : 'Every CSS rule is checked against the page HTML. Rules that match nothing are removed and the file is minified. States like :hover and classes that JavaScript adds (open, active, sticky, swiper…) are kept.'}
        </p>
        <div className="grid gap-3 md:grid-cols-[minmax(0,1fr)_auto_auto]">
          <input className="input" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://example.com/" aria-label="Page URL" />
          {tab === 'critical' ? (
            <Select
              value={foldSize}
              onChange={setFoldSize}
              aria-label="Above-the-fold size"
              options={[{ value: 'small', label: 'First screen: small' }, { value: 'normal', label: 'First screen: normal' }, { value: 'large', label: 'First screen: large' }]}
            />
          ) : <span />}
          <Button icon={tab === 'critical' ? Zap : Scissors} loading={busy} onClick={run} disabled={!url.trim()}>
            {busy ? 'Working…' : tab === 'critical' ? 'Generate critical CSS' : 'Clean stylesheets'}
          </Button>
        </div>
        <details className="rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm dark:border-white/10">
          <summary className="cursor-pointer font-medium text-slate-700 dark:text-slate-200">More options</summary>
          <div className="mt-3 grid gap-3 md:grid-cols-2">
            <label className="block">
              <span className="label">Always keep (class or id words, comma separated)</span>
              <input className="input" value={safelist} onChange={(e) => setSafelist(e.target.value)} placeholder="e.g. mega-menu, product-gallery" />
            </label>
            <label className="block">
              <span className="label">Other pages that use the same CSS (up to 4, one per line)</span>
              <textarea className="input min-h-[70px]" value={extra} onChange={(e) => setExtra(e.target.value)} placeholder={'https://example.com/product/…\nhttps://example.com/blog/…'} />
            </label>
          </div>
          <p className="mt-2 text-xs text-slate-500">Adding other page types (product, blog, contact…) makes the cleaned files safe for those pages too.</p>
        </details>
        {error && <Notice tone="warn">{error}</Notice>}
        {busy && <p className="text-sm text-slate-500">Downloading the page and its stylesheets… this usually takes 5–20 seconds.</p>}

        {result && !busy && (
          <div className="space-y-4">
            {result.warnings?.map((w) => <Notice key={w} tone="warn">{w}</Notice>)}
            {tab === 'critical' ? (
              <>
                <div className="flex flex-wrap items-center gap-2 text-sm">
                  <Badge tone={result.critical.bytes > 50_000 ? 'amber' : 'green'}>Critical CSS {formatBytes(result.critical.bytes)}</Badge>
                  <Badge tone="slate">{result.critical.deferred.length} stylesheet{result.critical.deferred.length === 1 ? '' : 's'} loaded without blocking</Badge>
                  <span className="text-xs text-slate-500">{shortUrl(result.page, 60)}</span>
                </div>
                <CodeBlock code={result.critical.snippet} language="html" title="Paste in <head> (critical CSS + non-blocking stylesheets)" filename={`critical-${host(result.page)}.html`} maxHeight={320} />
                <div className="flex flex-wrap gap-2">
                  <Button size="sm" variant="secondary" icon={Download} onClick={() => downloadText(result.critical.css, `critical-${host(result.page)}.css`, 'text/css')}>Download critical.css</Button>
                </div>
                <div>
                  <p className="label">How to add it</p>
                  <Steps platform={platform} mode="critical" />
                </div>
                <p className="text-xs text-slate-500">Built from the page HTML without a browser, so “first screen” is estimated from the order of elements (header, menu, hero first). If something above the fold looks unstyled for a moment, choose “First screen: large”.</p>
              </>
            ) : (
              <>
                <div className="flex flex-wrap items-center gap-2 text-sm">
                  <Badge tone="green">Saves {formatBytes(result.totals.removedBytes)}</Badge>
                  <span className="text-slate-500">{formatBytes(result.totals.originalBytes)} → {formatBytes(result.totals.purgedBytes)} (minified)</span>
                  {files.length > 0 && <Button size="sm" icon={FileDown} onClick={downloadAll}>Download all (ZIP)</Button>}
                </div>
                <div className="overflow-x-auto">
                  <table className="table">
                    <thead><tr><th>Stylesheet</th><th className="text-right">Original</th><th className="text-right">Cleaned</th><th className="text-right">Removed</th><th /></tr></thead>
                    <tbody>
                      {files.map((f) => (
                        <tr key={f.url}>
                          <td>
                            <p className="max-w-[320px] truncate font-medium" title={f.url}>{fileName(f.url)}</p>
                            <p className="max-w-[320px] truncate text-xs text-slate-400">{shortUrl(f.url, 60)}</p>
                          </td>
                          <td className="text-right tabular-nums">{formatBytes(f.originalBytes)}</td>
                          <td className="text-right tabular-nums">{formatBytes(f.purgedBytes)}</td>
                          <td className="text-right tabular-nums">
                            <Badge tone={f.removedPercent >= 50 ? 'green' : f.removedPercent >= 15 ? 'amber' : 'slate'}>{f.removedPercent}%</Badge>
                            <p className="text-xs text-slate-400">{f.removedRules} rules</p>
                          </td>
                          <td className="text-right">
                            <Button size="sm" variant="secondary" icon={Download} onClick={() => downloadText(f.css, cleanName(f.url), 'text/css')}>Download</Button>
                          </td>
                        </tr>
                      ))}
                      {failed.map((f) => (
                        <tr key={f.url}>
                          <td colSpan={5} className="text-xs text-amber-600 dark:text-amber-400">{fileName(f.url)} – {f.error}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <div>
                  <p className="label">How to use the cleaned files</p>
                  <Steps platform={platform} mode="purge" />
                </div>
              </>
            )}
          </div>
        )}
      </div>
    </Card>
  );
}
