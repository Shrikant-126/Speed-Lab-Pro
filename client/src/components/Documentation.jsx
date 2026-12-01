// Settings → Documentation: the SpeedLab Pro project guide (what it is, how it works, stack,
// every page and inner tab with examples), searchable, with a PDF download.
import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { BookOpen, Download, Search, ArrowRight, Lightbulb, Info, ExternalLink } from 'lucide-react';
import { DOCS, DOCS_VERSION, docsOutline } from '../lib/docsContent.js';
import { Card, Button, cx } from './ui.jsx';

const textOf = (b) => [b.p, b.example, b.note, ...(b.list || []), ...(b.flow || []).flat(), ...(b.table ? [...b.table.head, ...b.table.rows.flat()] : [])].filter(Boolean).join(' ');

function Block({ b }) {
  if (b.p) return <p className="text-sm leading-relaxed text-slate-700 dark:text-slate-300">{b.p}</p>;
  if (b.list)
    return (
      <ul className="list-disc space-y-1.5 pl-5 text-sm leading-relaxed text-slate-700 dark:text-slate-300">
        {b.list.map((l) => <li key={l}>{l}</li>)}
      </ul>
    );
  if (b.example)
    return (
      <div className="flex gap-2.5 rounded-xl border border-brand-400/40 bg-brand-400/[0.07] px-3.5 py-2.5 text-sm text-slate-700 dark:text-slate-200">
        <Lightbulb size={16} className="mt-0.5 shrink-0 text-brand-600 dark:text-brand-400" />
        <span>{b.example}</span>
      </div>
    );
  if (b.note)
    return (
      <div className="flex gap-2.5 rounded-xl border border-sky-200 bg-sky-50 px-3.5 py-2.5 text-sm text-sky-900 dark:border-sky-500/30 dark:bg-sky-500/10 dark:text-sky-100">
        <Info size={16} className="mt-0.5 shrink-0" />
        <span>{b.note}</span>
      </div>
    );
  if (b.flow)
    return (
      <ol className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
        {b.flow.map(([step, desc], i) => (
          <li key={step} className="relative rounded-xl border border-slate-200 bg-white p-3.5 dark:border-white/10 dark:bg-white/[0.03]">
            <p className="flex items-center gap-2 font-semibold text-slate-900 dark:text-white">
              <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-brand-400 text-xs font-bold text-[#04090a]">{i + 1}</span>
              {step.replace(/^\d+\.\s*/, '')}
            </p>
            <p className="mt-1.5 text-xs leading-relaxed text-slate-600 dark:text-slate-400">{desc}</p>
            {i < b.flow.length - 1 && <ArrowRight size={16} className="absolute -right-2.5 top-1/2 hidden -translate-y-1/2 rounded-full bg-white text-brand-600 xl:block dark:bg-[#0b1214]" />}
          </li>
        ))}
      </ol>
    );
  if (b.table)
    return (
      <div className="overflow-x-auto rounded-xl border border-slate-200 dark:border-white/10">
        <table className="table text-sm">
          <thead>
            <tr>{b.table.head.map((h) => <th key={h}>{h}</th>)}</tr>
          </thead>
          <tbody>
            {b.table.rows.map((r, i) => (
              <tr key={i}>
                {r.map((c, j) => <td key={j} className={cx('align-top', j === 0 && 'font-medium text-slate-900 dark:text-white')}>{c}</td>)}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    );
  return null;
}

function Section({ s, level = 1 }) {
  const H = level === 1 ? 'h2' : 'h3';
  return (
    <section id={`doc-${s.id}`} className={cx('scroll-mt-24 space-y-3', level === 2 && 'rounded-2xl border border-slate-200 p-4 dark:border-white/[0.08]')}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <H className={cx('font-semibold text-slate-900 dark:text-white', level === 1 ? 'text-xl' : 'text-base')}>{s.title}</H>
        {s.path && (
          <Link to={s.path} className="inline-flex items-center gap-1 text-xs font-medium text-brand-600 hover:underline dark:text-brand-400">
            Open page <ExternalLink size={12} />
          </Link>
        )}
      </div>
      {s.summary && <p className="text-sm font-medium text-brand-700 dark:text-brand-300">{s.summary}</p>}
      {s.blocks.map((b, i) => <Block key={i} b={b} />)}
      {s.children?.length ? <div className="space-y-4 pt-1">{s.children.map((c) => <Section key={c.id} s={c} level={2} />)}</div> : null}
    </section>
  );
}

export default function Documentation() {
  const [q, setQ] = useState('');
  const [busy, setBusy] = useState(false);
  const outline = docsOutline();

  const filtered = useMemo(() => {
    const s = q.trim().toLowerCase();
    if (!s) return DOCS;
    const hit = (x) => `${x.title} ${x.blocks.map(textOf).join(' ')}`.toLowerCase().includes(s);
    return DOCS.map((sec) => {
      const kids = (sec.children || []).filter(hit);
      if (hit(sec) || kids.length) return { ...sec, children: hit(sec) ? sec.children : kids };
      return null;
    }).filter(Boolean);
  }, [q]);

  const downloadPdf = async () => {
    setBusy(true);
    try {
      const { generateDocsPdf } = await import('../lib/docsPdf.js');
      (await generateDocsPdf()).save(`speedlab-pro-documentation-v${DOCS_VERSION}.pdf`);
    } finally {
      setBusy(false);
    }
  };

  const jump = (id) => document.getElementById(`doc-${id}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' });

  return (
    <div className="grid gap-6 lg:grid-cols-[230px_1fr]">
      <aside className="hidden lg:block">
        <nav className="sticky top-24 max-h-[calc(100vh-7rem)] space-y-0.5 overflow-y-auto pr-1 text-sm" aria-label="Documentation contents">
          <p className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-slate-500">Contents</p>
          {outline.map((o) => (
            <button key={o.id} type="button" onClick={() => jump(o.id)} className={cx('block w-full truncate rounded-lg px-2 py-1 text-left transition hover:bg-slate-100 dark:hover:bg-white/5', o.level === 1 ? 'font-medium text-slate-800 dark:text-slate-100' : 'pl-5 text-slate-500 dark:text-slate-400')}>
              {o.title}
            </button>
          ))}
        </nav>
      </aside>
      <div className="min-w-0 space-y-6">
        <Card className="p-5">
          <div className="flex flex-wrap items-center gap-4">
            <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-brand-400 text-[#04090a]"><BookOpen size={20} /></span>
            <div className="min-w-0 flex-1">
              <p className="text-lg font-semibold text-slate-900 dark:text-white">SpeedLab Pro – project documentation</p>
              <p className="text-sm text-slate-500 dark:text-slate-400">What it is, how it works, the technology behind it and what every page and tab does. Version {DOCS_VERSION}.</p>
            </div>
            <Button icon={Download} loading={busy} onClick={downloadPdf}>Download PDF</Button>
          </div>
          <div className="relative mt-4">
            <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
            <input className="input pl-9" placeholder="Search the documentation (e.g. Supabase, unused CSS, GTM)…" value={q} onChange={(e) => setQ(e.target.value)} />
          </div>
        </Card>
        {filtered.length ? (
          filtered.map((s) => (
            <Card key={s.id} className="p-5 sm:p-6">
              <Section s={s} />
            </Card>
          ))
        ) : (
          <Card className="p-6 text-sm text-slate-500">Nothing found for “{q}”.</Card>
        )}
      </div>
    </div>
  );
}
