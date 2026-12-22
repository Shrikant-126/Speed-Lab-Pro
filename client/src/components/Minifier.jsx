// "Minify CSS" / "Minify JS" tool: paste a file URL (or pick one from the scan) or paste code,
// the server minifies it (csso / terser) and returns the code to copy or download.

import { useState } from 'react';
import { Minimize2, Copy, Check, Download, Link2, ClipboardPaste } from 'lucide-react';
import { formatBytes, fileName, shortUrl } from '@speedlab/shared/format';
import { api, downloadText } from '../lib/api.js';
import { Card, CardHeader, Button, Tabs, Notice, Stat, cx } from './ui.jsx';

const PREVIEW_CHARS = 60_000;
const INPUT = 'w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 outline-none focus:border-brand-400 dark:border-white/10 dark:bg-white/5 dark:text-white';

async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const ta = document.createElement('textarea');
    ta.value = text;
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    ta.remove();
    return ok;
  }
}

function Check2({ checked, onChange, children, hint }) {
  return (
    <label className="flex cursor-pointer items-start gap-2 text-sm text-slate-700 dark:text-slate-300">
      <input type="checkbox" className="mt-0.5" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      <span>
        {children}
        {hint && <span className="block text-xs text-slate-400">{hint}</span>}
      </span>
    </label>
  );
}

/** @param {{ type: 'css'|'js', files?: {url:string}[], id?: string }} props */
export default function Minifier({ type, files = [], id }) {
  const label = type === 'css' ? 'CSS' : 'JavaScript';
  const [mode, setMode] = useState('url');
  const [url, setUrl] = useState('');
  const [code, setCode] = useState('');
  const [level, setLevel] = useState('safe');
  const [dropConsole, setDropConsole] = useState(false);
  const [keepNames, setKeepNames] = useState(false);
  const [comments, setComments] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [result, setResult] = useState(null);
  const [copied, setCopied] = useState(false);

  const picks = [...new Set(files.map((f) => f.url).filter((u) => /^https?:/i.test(u || '')))].slice(0, 60);
  const options = { type, level, dropConsole, keepNames, comments };

  const run = async () => {
    setBusy(true);
    setError(null);
    setResult(null);
    try {
      if (mode === 'url') {
        setResult(await api('/minify', { method: 'POST', body: { ...options, url: url.trim() } }));
      } else {
        const q = new URLSearchParams(Object.entries(options).map(([k, v]) => [k, String(v)]));
        // Sent as text/plain so large files are not limited by the JSON body size.
        setResult(await api(`/minify?${q}`, { method: 'POST', form: new Blob([code], { type: 'text/plain' }) }));
      }
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };

  const onCopy = async () => {
    if (await copyText(result.code)) {
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    }
  };

  const canRun = mode === 'url' ? /^https?:\/\/\S+$/i.test(url.trim()) : code.trim().length > 0;
  const s = result?.stats;

  return (
    <Card id={id} className="scroll-mt-20">
      <CardHeader
        icon={Minimize2}
        title={`Minify ${label}`}
        subtitle={`Paste a .${type} file URL or the code – get the minified file to copy or download (up to 5 MB).`}
        actions={<Tabs tabs={[{ key: 'url', label: 'From URL' }, { key: 'paste', label: 'Paste code' }]} value={mode} onChange={setMode} />}
      />
      <div className="space-y-4 p-5">
        {mode === 'url' ? (
          <div className="space-y-2">
            <input className={INPUT} placeholder={`https://example.com/assets/${type === 'css' ? 'style.css' : 'app.js'}`} value={url} onChange={(e) => setUrl(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && canRun && !busy && run()} />
            {picks.length > 0 && (
              <select className={INPUT} value="" onChange={(e) => e.target.value && setUrl(e.target.value)}>
                <option value="">…or pick a {label} file from this scan ({picks.length})</option>
                {picks.map((u) => <option key={u} value={u}>{fileName(u)} – {shortUrl(u, 70)}</option>)}
              </select>
            )}
          </div>
        ) : (
          <textarea className={cx(INPUT, 'h-48 font-mono text-xs')} placeholder={`Paste your ${label} code here…`} value={code} onChange={(e) => setCode(e.target.value)} spellCheck={false} />
        )}

        <div className="flex flex-wrap gap-x-6 gap-y-2">
          {type === 'css' ? (
            <Check2 checked={level === 'max'} onChange={(v) => setLevel(v ? 'max' : 'safe')} hint="Also merges duplicate rules and reorders them – smaller, but test the page afterwards.">Maximum compression</Check2>
          ) : (
            <>
              <Check2 checked={dropConsole} onChange={setDropConsole} hint="Deletes console.log / console.warn calls.">Remove console.log</Check2>
              <Check2 checked={keepNames} onChange={setKeepNames} hint="Turn on if code looks up functions or classes by name.">Keep function & class names</Check2>
            </>
          )}
          <Check2 checked={comments} onChange={setComments} hint="/*! … */ and @license comments.">Keep license comments</Check2>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <Button icon={mode === 'url' ? Link2 : ClipboardPaste} onClick={run} loading={busy} disabled={!canRun || busy}>
            Minify {label}
          </Button>
          {busy && <span className="text-sm text-slate-500">Minifying…</span>}
        </div>

        {error && <Notice tone="warn">{error}</Notice>}

        {result && (
          <div className="space-y-3">
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <Stat label="Original" value={formatBytes(s.before)} hint={`${formatBytes(s.gzipBefore)} gzipped`} accent="amber" />
              <Stat label="Minified" value={formatBytes(s.after)} hint={`${formatBytes(s.gzipAfter)} gzipped`} accent="green" />
              <Stat label="Saved" value={`${s.savedPct}%`} hint={formatBytes(s.savedBytes)} accent="blue" />
              <Stat label="Saved after gzip" value={formatBytes(Math.max(0, s.gzipBefore - s.gzipAfter))} hint="What visitors really download" accent="pink" />
            </div>
            {result.warnings?.map((w) => <Notice key={w}>{w}</Notice>)}
            <div className="flex flex-wrap gap-2">
              <Button icon={copied ? Check : Copy} variant="secondary" onClick={onCopy}>{copied ? 'Copied' : 'Copy minified code'}</Button>
              <Button icon={Download} onClick={() => downloadText(result.code, result.filename, type === 'css' ? 'text/css' : 'text/javascript')}>Download {result.filename}</Button>
            </div>
            <pre className="code-scroll max-h-72 overflow-auto whitespace-pre-wrap break-all rounded-xl border border-slate-700/60 bg-slate-950 p-3.5 font-mono text-[12px] text-slate-100">
              {result.code.length > PREVIEW_CHARS ? `${result.code.slice(0, PREVIEW_CHARS)}\n\n… preview cut – use Copy or Download for the full file` : result.code}
            </pre>
            <p className="text-xs text-slate-500">
              Upload the minified file in place of the original (or as {result.filename} and update the link), then clear your cache and test the page. Plugins such as
              WP Rocket / Autoptimize / LiteSpeed Cache can minify automatically on WordPress.
            </p>
          </div>
        )}
      </div>
    </Card>
  );
}
