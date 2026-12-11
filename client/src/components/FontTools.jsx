// Font tools (CSS Analyzer): convert/subset fonts to WOFF2, self-host Google Fonts, and
// ready font-loading code (preload, font-display, preconnect, fallback) built from the scan.

import { useMemo, useState } from 'react';
import JSZip from 'jszip';
import { Type, Upload, Download, FileDown, Globe2 } from 'lucide-react';
import { formatBytes, fileName } from '@speedlab/shared/format';
import { api, downloadBlob } from '../lib/api.js';
import CodeBlock from './CodeBlock.jsx';
import { Card, CardHeader, Tabs, Button, Select, Notice, Badge } from './ui.jsx';

const b64ToBlob = (b64, type = 'font/woff2') => {
  const bin = atob(b64);
  const arr = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) arr[i] = bin.charCodeAt(i);
  return new Blob([arr], { type });
};
const errText = (e) => (e.status === 401 ? 'Please sign in to use the font tools.' : e.message);

const SUBSET_OPTIONS = [
  { value: 'latin', label: 'Latin (English & Western Europe) – smallest' },
  { value: 'latin-ext', label: 'Latin + Latin Extended (Eastern Europe, Vietnamese)' },
  { value: 'latin-devanagari', label: 'Latin + Devanagari (Hindi, Marathi…)' },
  { value: 'all', label: 'Keep all characters (only convert)' },
  { value: 'custom', label: 'Only the characters I type' },
];

function ConvertTab() {
  const [files, setFiles] = useState([]);
  const [subset, setSubset] = useState('latin');
  const [text, setText] = useState('');
  const [results, setResults] = useState([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const run = async () => {
    setBusy(true);
    setError(null);
    const out = [];
    for (const f of files) {
      const form = new FormData();
      form.append('file', f);
      form.append('subset', subset);
      if (subset === 'custom') form.append('text', text);
      try {
        out.push(await api('/fonts/convert', { method: 'POST', form }));
      } catch (e) {
        out.push({ name: f.name, error: errText(e) });
      }
    }
    setResults(out);
    setBusy(false);
  };
  const ok = results.filter((r) => !r.error);
  const zipAll = async () => {
    const zip = new JSZip();
    for (const r of ok) zip.file(`fonts/${r.fileName}`, b64ToBlob(r.data));
    zip.file('fonts.css', ok.map((r) => r.css).join('\n\n'));
    zip.file('preload.html', ok.slice(0, 2).map((r) => r.preload).join('\n'));
    downloadBlob(await zip.generateAsync({ type: 'blob' }), 'optimized-fonts.zip');
  };
  return (
    <div className="space-y-4">
      <p className="text-sm text-slate-600 dark:text-slate-300">Upload TTF, OTF, WOFF or WOFF2 files (up to 4 MB each). They are converted to WOFF2 and, if you choose a subset, unused characters are removed – often 80–95% smaller. Only use fonts you are licensed to self-host.</p>
      <div className="grid gap-3 md:grid-cols-[minmax(0,1fr)_auto_auto]">
        <label className="input flex cursor-pointer items-center gap-2 text-sm text-slate-500">
          <Upload size={15} />
          <span className="truncate">{files.length ? files.map((f) => f.name).join(', ') : 'Choose font files…'}</span>
          <input type="file" multiple accept=".ttf,.otf,.woff,.woff2,font/*" className="hidden" onChange={(e) => setFiles([...e.target.files].slice(0, 10))} />
        </label>
        <Select value={subset} onChange={setSubset} options={SUBSET_OPTIONS} aria-label="Characters to keep" />
        <Button icon={Type} loading={busy} disabled={!files.length} onClick={run}>{busy ? 'Converting…' : 'Convert to WOFF2'}</Button>
      </div>
      {subset === 'custom' && <textarea className="input min-h-[60px]" value={text} onChange={(e) => setText(e.target.value)} placeholder="e.g. the logo text or headings: SpeedLab Pro 0123456789" />}
      {error && <Notice tone="warn">{error}</Notice>}
      {results.length > 0 && (
        <div className="space-y-3">
          <div className="overflow-x-auto">
            <table className="table">
              <thead><tr><th>Font</th><th>Weight / style</th><th className="text-right">Before</th><th className="text-right">WOFF2</th><th /></tr></thead>
              <tbody>
                {results.map((r) => (r.error ? (
                  <tr key={r.name}><td colSpan={5} className="text-sm text-amber-600 dark:text-amber-400">{r.name} – {r.error}</td></tr>
                ) : (
                  <tr key={r.fileName}>
                    <td><p className="font-medium">{r.family}</p><p className="text-xs text-slate-400">{r.name} ({r.inputFormat})</p></td>
                    <td>{r.weight} {r.style}<p className="text-xs text-slate-400">{r.subset}</p></td>
                    <td className="text-right tabular-nums">{formatBytes(r.originalBytes)}</td>
                    <td className="text-right tabular-nums">{formatBytes(r.outputBytes)} <Badge tone="green">−{Math.max(0, Math.round((1 - r.outputBytes / r.originalBytes) * 100))}%</Badge></td>
                    <td className="text-right"><Button size="sm" variant="secondary" icon={Download} onClick={() => downloadBlob(b64ToBlob(r.data), r.fileName)}>Download</Button></td>
                  </tr>
                )))}
              </tbody>
            </table>
          </div>
          {ok.length > 0 && (
            <>
              <Button size="sm" icon={FileDown} onClick={zipAll}>Download all (fonts + CSS, ZIP)</Button>
              <CodeBlock code={ok.map((r) => r.css).join('\n\n')} language="css" title="@font-face (upload the files to /fonts/ on your site)" maxHeight={260} />
              <CodeBlock code={ok.slice(0, 2).map((r) => r.preload).join('\n')} language="html" title="Preload in <head> – only the 1–2 fonts used on the first screen" />
            </>
          )}
        </div>
      )}
    </div>
  );
}

function GoogleTab({ report }) {
  const detected = useMemo(() => {
    const req = (report.resources?.requests || []).find((r) => /fonts\.googleapis\.com\/css/.test(r.url));
    return req?.url || '';
  }, [report]);
  const [input, setInput] = useState(detected);
  const [subsets, setSubsets] = useState('latin,latin-ext');
  const [result, setResult] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const run = async () => {
    setBusy(true);
    setError(null);
    try {
      setResult(await api('/fonts/google', { method: 'POST', body: { input, subsets: subsets.split(',') } }));
    } catch (e) {
      setError(errText(e));
    } finally {
      setBusy(false);
    }
  };
  const zip = async () => {
    const z = new JSZip();
    for (const f of result.files) z.file(`fonts/${f.name}`, b64ToBlob(f.data));
    z.file('fonts.css', result.css);
    z.file('preload.html', result.preload);
    z.file('README.txt', `Self-hosted Google Fonts (${result.families.join(', ')})\n1. Upload the fonts folder to your site root (so files are at /fonts/…).\n2. Add fonts.css to your main stylesheet (or a <style> in <head>).\n3. Add preload.html lines to <head>.\n4. Remove the old <link href="https://fonts.googleapis.com/…"> tags and the preconnect to fonts.gstatic.com.\nSource: ${result.source}\n`);
    downloadBlob(await z.generateAsync({ type: 'blob' }), 'google-fonts-self-hosted.zip');
  };
  const platform = report.platform?.name;
  return (
    <div className="space-y-4">
      <p className="text-sm text-slate-600 dark:text-slate-300">Serving Google Fonts from your own domain removes two extra connections (fonts.googleapis.com + fonts.gstatic.com) on the critical path and lets you preload the exact file. Paste the Google Fonts URL from your site’s &lt;link&gt; tag, or family names like <code>Inter:wght@400;700, Roboto</code>.</p>
      {detected ? <Notice>Found on this page: <code className="break-all">{detected}</code></Notice> : <p className="text-xs text-slate-400">No Google Fonts stylesheet was found in this scan – type the families you use.</p>}
      <div className="grid gap-3 md:grid-cols-[minmax(0,1fr)_auto_auto]">
        <input className="input" value={input} onChange={(e) => setInput(e.target.value)} placeholder="https://fonts.googleapis.com/css2?family=Inter:wght@400;700&display=swap" aria-label="Google Fonts URL or families" />
        <Select value={subsets} onChange={setSubsets} aria-label="Subsets" options={[{ value: 'latin', label: 'Latin only' }, { value: 'latin,latin-ext', label: 'Latin + Latin Extended' }, { value: 'latin,devanagari', label: 'Latin + Devanagari' }, { value: 'all', label: 'All subsets' }]} />
        <Button icon={Globe2} loading={busy} disabled={!input.trim()} onClick={run}>{busy ? 'Downloading…' : 'Get self-hosted files'}</Button>
      </div>
      {error && <Notice tone="warn">{error}</Notice>}
      {result && (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <Badge tone="green">{result.files.length} WOFF2 file{result.files.length === 1 ? '' : 's'} · {formatBytes(result.totalBytes)}</Badge>
            <span className="text-slate-500">{result.families.join(', ')}</span>
            <Button size="sm" icon={FileDown} onClick={zip}>Download ZIP</Button>
          </div>
          <CodeBlock code={result.css} language="css" title="fonts.css – @font-face with font-display: swap" maxHeight={260} />
          <CodeBlock code={result.preload} language="html" title="Preload in <head>" />
          <ol className="list-decimal space-y-1 pl-5 text-sm text-slate-600 dark:text-slate-300">
            {platform === 'wordpress' ? (
              <li>Easiest on WordPress: the “OMGF” plugin, Perfmatters (Local Google Fonts) or WP Rocket do this automatically. Manually: upload the fonts folder to your child theme and add the CSS to its style.css (change /fonts/ to the theme path).</li>
            ) : platform === 'shopify' ? (
              <li>Shopify: upload the .woff2 files in Edit code → assets, use <code>{"{{ 'file.woff2' | asset_url }}"}</code> in the src urls, and put the CSS in a snippet included from theme.liquid.</li>
            ) : (
              <li>Upload the fonts folder so the files are reachable at /fonts/… and add fonts.css to your stylesheet.</li>
            )}
            <li>Remove the old Google Fonts &lt;link&gt; tags (and the preconnect to fonts.gstatic.com).</li>
            <li>Check the text still uses the right font, then Retest.</li>
          </ol>
        </div>
      )}
    </div>
  );
}

function LoadingCodeTab({ report }) {
  const fonts = report.css?.fonts || [];
  const usesGoogle = fonts.some((f) => /fonts\.gstatic\.com/.test(f.url)) || (report.resources?.requests || []).some((r) => /fonts\.googleapis\.com/.test(r.url));
  const toPreload = fonts
    .filter((f) => !f.preloaded && f.format === 'woff2')
    .sort((a, b) => (a.startMs ?? 1e9) - (b.startMs ?? 1e9))
    .slice(0, 2);
  const blocking = fonts.filter((f) => f.fontDisplayIssue);
  const family = fonts.find((f) => f.family)?.family || 'YourFont';
  const blocks = [];
  if (toPreload.length) {
    blocks.push({
      title: 'Preload the fonts used first (put in <head>, before the stylesheets)',
      language: 'html',
      code: toPreload.map((f) => `<link rel="preload" href="${f.url}" as="font" type="font/woff2" crossorigin>`).join('\n'),
      why: `${toPreload.map((f) => f.family || fileName(f.url)).join(', ')} ${toPreload.length === 1 ? 'is' : 'are'} requested late in the page load. Preloading starts the download immediately, so text appears in the right font sooner.`,
    });
  }
  if (blocking.length) {
    blocks.push({
      title: 'Show text immediately: add font-display to every @font-face',
      language: 'css',
      code: `@font-face {\n  font-family: '${family}';\n  src: url('…/${fileName(blocking[0].url)}') format('woff2');\n  font-display: swap; /* or optional – no layout shift, font only if it loads fast */\n}`,
      why: `${blocking.length} font file${blocking.length === 1 ? '' : 's'} hide text while loading (FOIT).${usesGoogle ? ' For Google Fonts add &display=swap to the stylesheet URL.' : ''}`,
    });
  }
  if (usesGoogle) {
    blocks.push({
      title: 'Google Fonts: connect early (or self-host – see the other tab)',
      language: 'html',
      code: '<link rel="preconnect" href="https://fonts.googleapis.com">\n<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>',
      why: 'Opens the connections to Google’s font servers while the HTML is still loading.',
    });
  }
  blocks.push({
    title: 'Stop the layout jump when the font swaps in (size-adjusted fallback)',
    language: 'css',
    code: `@font-face {\n  font-family: '${family} Fallback';\n  src: local('Arial');\n  size-adjust: 105%;      /* tune these so the fallback matches ${family} */\n  ascent-override: 92%;\n  descent-override: 24%;\n  line-gap-override: 0%;\n}\nbody { font-family: '${family}', '${family} Fallback', sans-serif; }`,
    why: 'With font-display: swap the text first shows in a fallback font. A size-matched fallback keeps lines the same length, so nothing moves (better CLS).',
  });
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-2 text-sm">
        <Badge>{fonts.length} font file{fonts.length === 1 ? '' : 's'} in this scan</Badge>
        <Badge tone={blocking.length ? 'red' : 'green'}>{blocking.length} block text</Badge>
        <Badge tone={toPreload.length ? 'amber' : 'green'}>{fonts.filter((f) => f.preloaded).length} preloaded</Badge>
        {fonts.some((f) => f.format && f.format !== 'woff2') && <Badge tone="amber">Not all WOFF2 – convert them in “Convert & subset”</Badge>}
      </div>
      {blocks.map((b) => (
        <div key={b.title} className="space-y-1.5">
          <p className="text-sm text-slate-600 dark:text-slate-300">{b.why}</p>
          <CodeBlock code={b.code} language={b.language} title={b.title} />
        </div>
      ))}
    </div>
  );
}

export default function FontTools({ report }) {
  const [tab, setTab] = useState('code');
  return (
    <Card id="font-tools" className="scroll-mt-20">
      <CardHeader
        icon={Type}
        title="Fix it: Font tools"
        subtitle="Faster web fonts: loading code from this scan, WOFF2 conversion with subsetting, self-hosted Google Fonts"
        actions={<Tabs tabs={[{ key: 'code', label: 'Font loading code' }, { key: 'convert', label: 'Convert & subset' }, { key: 'google', label: 'Self-host Google Fonts' }]} value={tab} onChange={setTab} />}
      />
      <div className="p-5">
        {tab === 'code' ? <LoadingCodeTab report={report} /> : tab === 'convert' ? <ConvertTab /> : <GoogleTab report={report} />}
      </div>
    </Card>
  );
}
