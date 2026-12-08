// In-browser video compressor (ffmpeg.wasm). Files never leave the user's computer, so there
// is no upload or size limit. The file is mounted read-only (WORKERFS) instead of being copied into
// wasm memory, so even multi-GB videos can be read – only the device's speed/RAM is the limit.
import { useEffect, useRef, useState } from 'react';
import { createToolStore, useResetOnSiteChange, useStoreValue } from '../lib/toolStore.js';
import { Film, Upload, Wand2, Download, XCircle, Image as ImageIcon, Trash2, Info, Loader2, AlertTriangle, ChevronDown } from 'lucide-react';
import { formatBytes } from '@speedlab/shared/format';
import { Card, CardHeader, Button, Notice, ErrorState, Badge, ProgressBar, cx } from './ui.jsx';
import CodeBlock from './CodeBlock.jsx';
import { downloadBlob } from '../lib/api.js';

const CORE = 'https://cdn.jsdelivr.net/npm/@ffmpeg/core@0.12.10/dist/esm';
const BIG_BYTES = 2 * 1024 * 1024 * 1024;
const RES = [
  { v: '', label: 'Keep original size' },
  { v: '1920', label: '1080p (1920 px)' },
  { v: '1280', label: '720p (1280 px) – recommended for web' },
  { v: '854', label: '480p (854 px) – mobile / background' },
];

let ffmpegPromise = null;
async function getFFmpeg(onLog) {
  if (!ffmpegPromise) {
    ffmpegPromise = (async () => {
      const [{ FFmpeg }, { toBlobURL }] = await Promise.all([import('@ffmpeg/ffmpeg'), import('@ffmpeg/util')]);
      const ff = new FFmpeg();
      onLog?.('Downloading the compressor (~31 MB, first time only)…');
      await ff.load({
        coreURL: await toBlobURL(`${CORE}/ffmpeg-core.js`, 'text/javascript'),
        wasmURL: await toBlobURL(`${CORE}/ffmpeg-core.wasm`, 'application/wasm'),
      });
      return ff;
    })().catch((e) => {
      ffmpegPromise = null;
      throw e;
    });
  }
  return ffmpegPromise;
}

async function posterFromVideo(blob) {
  const url = URL.createObjectURL(blob);
  try {
    const v = document.createElement('video');
    v.muted = true;
    v.playsInline = true;
    v.src = url;
    await new Promise((res, rej) => {
      v.onloadeddata = res;
      v.onerror = () => rej(new Error('Cannot read video for poster'));
    });
    v.currentTime = Math.min(1, (v.duration || 2) / 3);
    await new Promise((res) => (v.onseeked = res));
    const c = document.createElement('canvas');
    c.width = v.videoWidth;
    c.height = v.videoHeight;
    c.getContext('2d').drawImage(v, 0, 0);
    const poster = await new Promise((res) => c.toBlob(res, 'image/webp', 0.78));
    return { blob: poster, width: v.videoWidth, height: v.videoHeight, duration: v.duration };
  } finally {
    URL.revokeObjectURL(url);
  }
}

// Videos, results and settings survive page changes (cleared by Remove / Clear all or a scan of another site).
// item: { id, file, state: ready|queued|encoding|done|error, progress, msg, result, error, convertedWith }
const STORE = createToolStore({ items: [], busy: false, format: 'mp4', width: '1280', crf: 28, fps: '', noAudio: false, preset: 'veryfast' });
let vid = 0;
let cancelled = false;
let ffCurrent = null;

const revokeResult = (r) => r?.url && URL.revokeObjectURL(r.url);

export default function VideoCompressor() {
  const [items, setItems] = useStoreValue(STORE, 'items');
  const [busy, setBusy] = useStoreValue(STORE, 'busy');
  const [format, setFormat] = useStoreValue(STORE, 'format');
  const [width, setWidth] = useStoreValue(STORE, 'width');
  const [crf, setCrf] = useStoreValue(STORE, 'crf');
  const [fps, setFps] = useStoreValue(STORE, 'fps');
  const [noAudio, setNoAudio] = useStoreValue(STORE, 'noAudio');
  const [preset, setPreset] = useStoreValue(STORE, 'preset');
  const [error, setError] = useState(null);
  const [drag, setDrag] = useState(false);
  const [openId, setOpenId] = useState(null);
  const [now, setNow] = useState(Date.now());
  const inputRef = useRef(null);

  useResetOnSiteChange(STORE, () => {
    STORE.items.forEach((i) => revokeResult(i.result));
    setItems([]);
  });
  useEffect(() => {
    if (!busy) return undefined;
    const t = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(t);
  }, [busy]);

  const settings = { format, width, crf, fps, noAudio, preset };
  const key = JSON.stringify(settings);
  const needsWork = (it) => it.state === 'ready' || it.state === 'error' || (it.state === 'done' && it.convertedWith !== key);
  const patch = (id, p) => setItems((list) => list.map((x) => (x.id === id ? { ...x, ...p } : x)));

  const pick = (fileList) => {
    setError(null);
    const all = [...(fileList || [])];
    if (!all.length) return;
    const images = all.filter((f) => /^image\//.test(f.type));
    const videos = all.filter((f) => /^video\//.test(f.type) || /\.(mp4|mov|m4v|webm|mkv|avi)$/i.test(f.name));
    if (images.length) setError('Images were skipped – use Image Optimizer → "Convert & optimize" for images. This tool compresses videos.');
    else if (videos.length < all.length) setError('Some files were skipped – choose video files (MP4, MOV, WebM, MKV, AVI).');
    if (videos.length) setItems((l) => [...l, ...videos.map((file) => ({ id: ++vid, file, state: 'ready', progress: 0 }))]);
  };

  const encode = async (it, s) => {
    const t0 = Date.now();
    patch(it.id, { state: 'encoding', progress: 0, error: null, started: t0, msg: 'Loading compressor…' });
    const ff = await getFFmpeg((m) => patch(it.id, { msg: m }));
    ffCurrent = ff;
    const onProgress = ({ progress: p }) => patch(it.id, { progress: Math.max(0, Math.min(1, p)) });
    ff.on('progress', onProgress);
    try {
      // Mount the File itself (no copy into memory) – this is what removes the size limit.
      await ff.createDir('/in').catch(() => {});
      await ff.unmount('/in').catch(() => {});
      await ff.mount('WORKERFS', { files: [it.file] }, '/in');
      const input = `/in/${it.file.name}`;
      const output = s.format === 'webm' ? 'output.webm' : 'output.mp4';
      patch(it.id, { msg: s.format === 'webm' ? 'Encoding VP9 WebM (slow in the browser)…' : 'Encoding H.264 MP4…' });
      const vf = s.width ? ['-vf', `scale='min(${s.width},iw)':-2`] : [];
      const rate = s.fps ? ['-r', s.fps] : [];
      const audio = s.noAudio ? ['-an'] : s.format === 'webm' ? ['-c:a', 'libopus', '-b:a', '64k'] : ['-c:a', 'aac', '-b:a', '96k'];
      const video = s.format === 'webm'
        ? ['-c:v', 'libvpx-vp9', '-crf', String(s.crf), '-b:v', '0', '-deadline', 'realtime', '-cpu-used', '8', '-row-mt', '1']
        : ['-c:v', 'libx264', '-preset', s.preset, '-crf', String(s.crf), '-pix_fmt', 'yuv420p', '-movflags', '+faststart'];
      const code = await ff.exec(['-i', input, ...vf, ...rate, ...video, ...audio, output]);
      if (code !== 0) throw new Error('The video could not be encoded (unsupported codec or corrupted file).');
      const data = await ff.readFile(output);
      await ff.unmount('/in').catch(() => {});
      await ff.deleteFile(output).catch(() => {});
      const blob = new Blob([data.buffer], { type: s.format === 'webm' ? 'video/webm' : 'video/mp4' });
      patch(it.id, { msg: 'Creating poster image…' });
      const poster = await posterFromVideo(blob).catch(() => null);
      const base = it.file.name.replace(/\.[^.]+$/, '');
      revokeResult(it.result);
      patch(it.id, {
        state: 'done',
        progress: 1,
        msg: '',
        convertedWith: JSON.stringify(s),
        result: { blob, url: URL.createObjectURL(blob), poster, name: `${base}-compressed.${s.format}`, format: s.format, noAudio: s.noAudio, seconds: (Date.now() - t0) / 1000 },
      });
    } finally {
      ff.off?.('progress', onProgress);
    }
  };

  const runQueue = async (todo) => {
    if (!todo.length || STORE.busy) return;
    cancelled = false;
    setBusy(true);
    setError(null);
    const s = { ...settings };
    const ids = new Set(todo.map((t) => t.id));
    setItems((l) => l.map((x) => (ids.has(x.id) ? { ...x, state: 'queued', error: null } : x)));
    for (const t of todo) {
      if (cancelled) break;
      const it = STORE.items.find((x) => x.id === t.id);
      if (!it) continue;
      try {
        await encode(it, s); // one at a time – ffmpeg.wasm runs a single job
      } catch (e) {
        if (cancelled) break;
        patch(it.id, { state: 'error', error: e.message || 'Compression failed', msg: '' });
      }
    }
    setItems((l) => l.map((x) => (['queued', 'encoding'].includes(x.state) ? { ...x, state: x.result ? 'done' : 'ready', msg: '' } : x)));
    setBusy(false);
  };

  const cancel = () => {
    cancelled = true;
    try {
      ffCurrent?.terminate();
    } catch {
      /* ignore */
    }
    ffmpegPromise = null;
    ffCurrent = null;
  };
  const remove = (it) => {
    revokeResult(it.result);
    setItems((l) => l.filter((x) => x.id !== it.id));
  };
  const clearAll = () => {
    STORE.items.forEach((i) => revokeResult(i.result));
    setItems([]);
  };

  const pending = items.filter(needsWork);
  const done = items.filter((i) => i.state === 'done' && i.result);
  const totalIn = done.reduce((s, i) => s + i.file.size, 0);
  const totalOut = done.reduce((s, i) => s + Math.min(i.result.blob.size, i.file.size), 0);
  const big = items.some((i) => i.file.size > BIG_BYTES);
  const sample = items[0]?.file?.name || 'input.mp4';
  const sampleBase = sample.replace(/\.[^.]+$/, '');
  const cli = `# Same settings with desktop ffmpeg (faster for long videos)\nffmpeg -i "${sample}" ${width ? `-vf "scale='min(${width},iw)':-2" ` : ''}${fps ? `-r ${fps} ` : ''}${format === 'webm' ? `-c:v libvpx-vp9 -crf ${crf} -b:v 0` : `-c:v libx264 -preset slow -crf ${crf} -pix_fmt yuv420p -movflags +faststart`} ${noAudio ? '-an' : format === 'webm' ? '-c:a libopus -b:a 64k' : '-c:a aac -b:a 96k'} "${sampleBase}-compressed.${format}"`;
  const markupFor = (it) => {
    const r = it.result;
    const base = it.file.name.replace(/\.[^.]+$/, '');
    return `<video ${r.noAudio ? 'autoplay muted loop playsinline ' : 'controls '}preload="${r.noAudio ? 'metadata' : 'none'}"\n       poster="${base}-poster.webp" width="${r.poster?.width || ''}" height="${r.poster?.height || ''}">\n  <source src="${r.name}" type="${r.format === 'webm' ? 'video/webm' : 'video/mp4'}">\n</video>`;
  };

  return (
    <div className="space-y-5">
      <Card>
        <CardHeader icon={Film} title="Compress videos" subtitle="Drag & drop one or more videos – they are compressed in your browser and never uploaded to any server." />
        <div className="space-y-5 p-5">
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setDrag(true);
            }}
            onDragLeave={() => setDrag(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDrag(false);
              pick(e.dataTransfer.files);
            }}
            onClick={() => inputRef.current?.click()}
            className={cx('flex cursor-pointer flex-col items-center justify-center rounded-3xl border-2 border-dashed px-6 py-10 text-center transition', drag ? 'border-brand-400 bg-brand-50 dark:bg-brand-400/10' : 'border-slate-300 hover:border-brand-400 dark:border-white/15')}
          >
            <Upload size={28} className="mb-2 text-brand-500" />
            <p className="font-medium text-slate-800 dark:text-slate-100">Drop videos here or click to choose</p>
            <p className="mt-1 text-xs text-slate-500">MP4, MOV, WebM, MKV · several at once · any size (processed on your device, nothing uploaded)</p>
            <input ref={inputRef} type="file" multiple accept="video/*,.mkv,.mov" className="hidden" onChange={(e) => { pick(e.target.files); e.target.value = ''; }} />
          </div>
          {big && <Notice tone="warn">A very large video is in the list. It will work, but browser encoding is single-threaded and can take a long time – keep this tab open. Lower resolution / "Fastest" speeds it up.</Notice>}

          <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
            <div>
              <span className="label">Format</span>
              <select className="input" value={format} onChange={(e) => { setFormat(e.target.value); setCrf(e.target.value === 'webm' ? 36 : 28); }} disabled={busy}>
                <option value="mp4">MP4 – H.264 (works everywhere, fast)</option>
                <option value="webm">WebM – VP9 (smaller, slow to encode)</option>
              </select>
            </div>
            <div>
              <span className="label">Resolution</span>
              <select className="input" value={width} onChange={(e) => setWidth(e.target.value)} disabled={busy}>
                {RES.map((r) => <option key={r.v} value={r.v}>{r.label}</option>)}
              </select>
            </div>
            <div>
              <span className="label">Quality (CRF {crf}) – lower = better, bigger</span>
              <input type="range" min={format === 'webm' ? 24 : 18} max={format === 'webm' ? 48 : 36} value={crf} onChange={(e) => setCrf(Number(e.target.value))} disabled={busy} className="w-full accent-brand-500" />
              <div className="flex justify-between text-[11px] text-slate-400"><span>High quality</span><span>Small file</span></div>
            </div>
            <div>
              <span className="label">Frame rate</span>
              <select className="input" value={fps} onChange={(e) => setFps(e.target.value)} disabled={busy}>
                <option value="">Keep original</option>
                <option value="30">30 fps</option>
                <option value="24">24 fps (smaller)</option>
              </select>
            </div>
            {format === 'mp4' && (
              <div>
                <span className="label">Speed</span>
                <select className="input" value={preset} onChange={(e) => setPreset(e.target.value)} disabled={busy}>
                  <option value="ultrafast">Fastest (bigger file)</option>
                  <option value="veryfast">Fast (recommended)</option>
                  <option value="medium">Slower (smaller file)</option>
                </select>
              </div>
            )}
            <label className="flex items-center gap-2 self-end pb-2 text-sm text-slate-700 dark:text-slate-300">
              <input type="checkbox" className="h-4 w-4 accent-brand-500" checked={noAudio} onChange={(e) => setNoAudio(e.target.checked)} disabled={busy} />
              Remove audio (background / hero videos)
            </label>
          </div>
          {error && <ErrorState title="Some files were skipped" message={error} />}
          <Notice><Info size={14} className="mr-1 inline" />Videos are processed locally with ffmpeg.wasm – nothing is uploaded. The compressor engine (~31 MB) is downloaded once from jsDelivr and cached by the browser. Videos stay in the list while you visit other pages.</Notice>
        </div>
      </Card>

      {items.length > 0 && (
        <Card className="overflow-hidden">
          <ul className="divide-y divide-slate-100 dark:divide-white/[0.06]">
            {items.map((it) => {
              const r = it.result;
              const saved = r ? Math.round((1 - r.blob.size / it.file.size) * 100) : 0;
              const elapsed = it.started ? Math.round(((it.state === 'encoding' ? now : Date.now()) - it.started) / 1000) : 0;
              const outdated = it.state === 'done' && it.convertedWith !== key;
              return (
                <li key={it.id}>
                  <div className="flex flex-wrap items-center gap-4 px-5 py-4">
                    <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-slate-100 text-brand-600 dark:bg-white/5 dark:text-brand-400"><Film size={20} /></div>
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-semibold text-slate-900 dark:text-white" title={it.file.name}>{r ? r.name : it.file.name}</p>
                      <p className="mt-0.5 text-sm text-slate-500 dark:text-slate-400">
                        {it.state === 'done' && r ? (
                          <>
                            {formatBytes(it.file.size)} → <b className="text-slate-900 dark:text-white">{formatBytes(r.blob.size)}</b>{' '}
                            {saved > 0 ? <span className="font-medium text-emerald-600 dark:text-emerald-400">({saved}% smaller)</span> : <span className="font-medium text-amber-600 dark:text-amber-400">(not smaller – keep the original)</span>}
                            {r.poster && <span> · {r.poster.width}×{r.poster.height}</span>}
                            <span> · {r.format.toUpperCase()} · {Math.round(r.seconds)} s</span>
                            {outdated && <span className="ml-2 text-xs font-medium text-amber-600 dark:text-amber-400">settings changed – reconvert</span>}
                          </>
                        ) : it.state === 'error' ? (
                          <span className="inline-flex items-center gap-1 text-red-500"><AlertTriangle size={13} /> {it.error}</span>
                        ) : (
                          <>
                            {formatBytes(it.file.size)}
                            <span className="ml-2 inline-flex items-center gap-1 text-xs">
                              {it.state === 'encoding' ? <><Loader2 size={12} className="animate-spin text-brand-500" /> {it.msg || 'Compressing…'} {it.progress ? `${Math.round(it.progress * 100)}%` : ''} · {elapsed}s</> : it.state === 'queued' ? 'Waiting…' : 'Ready'}
                            </span>
                          </>
                        )}
                      </p>
                      {it.state === 'encoding' && <ProgressBar value={Math.max(3, (it.progress || 0) * 100)} className="mt-2" />}
                    </div>
                    <div className="flex shrink-0 flex-wrap items-center gap-2">
                      {needsWork(it) && !busy && <Button size="sm" icon={Wand2} onClick={() => runQueue([it])}>{it.state === 'done' ? 'Reconvert' : 'Compress'}</Button>}
                      {r && (
                        <button type="button" onClick={() => setOpenId(openId === it.id ? null : it.id)} className="inline-flex items-center gap-1 rounded-lg px-2 py-1.5 text-xs font-medium text-slate-500 hover:bg-slate-100 dark:hover:bg-white/5" aria-expanded={openId === it.id}>
                          Preview & code <ChevronDown size={13} className={cx('transition', openId === it.id && 'rotate-180')} />
                        </button>
                      )}
                      <Button size="sm" variant="secondary" icon={Download} disabled={!r} onClick={() => r && downloadBlob(r.blob, r.name)}>Download</Button>
                      {r?.poster?.blob && <Button size="sm" variant="secondary" icon={ImageIcon} onClick={() => downloadBlob(r.poster.blob, `${it.file.name.replace(/\.[^.]+$/, '')}-poster.webp`)}>Poster</Button>}
                      <Button size="sm" variant="ghost" icon={Trash2} disabled={['encoding', 'queued'].includes(it.state)} onClick={() => remove(it)} aria-label="Remove video" />
                    </div>
                  </div>
                  {openId === it.id && r && (
                    <div className="grid gap-5 border-t border-slate-100 bg-slate-50/60 px-5 py-4 lg:grid-cols-2 dark:border-white/[0.06] dark:bg-white/[0.02]">
                      <video src={r.url} controls muted playsInline className="w-full rounded-2xl bg-black" />
                      <div className="space-y-3">
                        <div className="flex flex-wrap gap-2">
                          <Badge tone={saved > 0 ? 'green' : 'amber'}>{saved > 0 ? `−${saved}%` : 'no saving'}</Badge>
                          {r.poster?.duration && <Badge>{Math.round(r.poster.duration)} s</Badge>}
                          <Badge>{r.format.toUpperCase()}</Badge>
                        </div>
                        <CodeBlock code={markupFor(it)} language="html" title="Optimised <video> markup" tone="after" />
                        <p className="text-xs text-slate-500">Upload the video and the poster next to each other on your site/CDN. Below the fold? Use the lazy video loader in Code Generator → Delay / lazy scripts.</p>
                      </div>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 px-5 py-4 dark:border-white/[0.06]">
            <p className="text-sm text-slate-600 dark:text-slate-300">
              {done.length ? (
                <>
                  <b>{done.length} video{done.length === 1 ? '' : 's'}:</b> {formatBytes(totalIn)} → <b>{formatBytes(totalOut)}</b>
                  {totalIn > 0 && <span className="font-medium text-emerald-600 dark:text-emerald-400"> ({Math.round((1 - totalOut / totalIn) * 100)}% smaller)</span>}
                  {pending.length > 0 && <span className="text-slate-400"> · {pending.length} not compressed yet</span>}
                </>
              ) : (
                <><b>{items.length} video{items.length === 1 ? '' : 's'}</b> · {formatBytes(items.reduce((s, i) => s + i.file.size, 0))} total</>
              )}
            </p>
            <div className="flex flex-wrap gap-2">
              <Button variant="secondary" disabled={busy} onClick={clearAll}>Clear all</Button>
              {busy ? (
                <Button variant="danger" icon={XCircle} onClick={cancel}>Cancel</Button>
              ) : pending.length > 0 ? (
                <Button icon={Wand2} onClick={() => runQueue(pending)}>{pending.length === 1 ? 'Compress video' : `Compress all (${pending.length})`}</Button>
              ) : (
                <Button variant="secondary" icon={Wand2} onClick={() => runQueue(items)}>Compress all again</Button>
              )}
            </div>
          </div>
        </Card>
      )}
      <CodeBlock code={cli} language="bash" title="Desktop alternative (ffmpeg) – same settings" />
    </div>
  );
}
