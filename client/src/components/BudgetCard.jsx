// Performance budget card (Overview): pass/fail per limit for the selected scan, with an editor.
// BudgetAlert: compact "over budget" notice used after a scan in the Website Analyzer.

import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Target, Pencil, Check, X, AlertTriangle, CheckCircle2 } from 'lucide-react';
import { BUDGET_ITEMS, BUDGET_PRESETS, useBudget } from '../lib/budgets.js';
import { Card, CardHeader, Button, Badge, Notice, cx } from './ui.jsx';

const round = (v) => Math.round(v * 1000) / 1000;

function Editor({ budget, onSave, onCancel, onReset }) {
  const [values, setValues] = useState(() => Object.fromEntries(BUDGET_ITEMS.map((i) => [i.key, round(i.toInput(budget.values[i.key]))])));
  const [enabled, setEnabled] = useState(() => new Set(budget.enabled));
  const applyPreset = (p) => {
    setValues(Object.fromEntries(BUDGET_ITEMS.map((i) => [i.key, round(i.toInput(p.values[i.key]))])));
    setEnabled(new Set(p.enabled));
  };
  const save = () => {
    const out = {};
    for (const i of BUDGET_ITEMS) {
      const n = Number(values[i.key]);
      out[i.key] = Number.isFinite(n) && n >= 0 ? i.fromInput(n) : budget.values[i.key];
    }
    onSave(out, BUDGET_ITEMS.filter((i) => enabled.has(i.key)).map((i) => i.key));
  };
  return (
    <div className="space-y-4 p-5">
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <span className="text-slate-500">Presets:</span>
        {Object.entries(BUDGET_PRESETS).map(([k, p]) => (
          <Button key={k} size="sm" variant="secondary" onClick={() => applyPreset(p)}>{p.label}</Button>
        ))}
      </div>
      <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
        {BUDGET_ITEMS.map((i) => (
          <label key={i.key} className={cx('flex items-center gap-2 rounded-xl border px-3 py-2', enabled.has(i.key) ? 'border-brand-400/50' : 'border-slate-200 opacity-60 dark:border-white/10')}>
            <input
              type="checkbox"
              checked={enabled.has(i.key)}
              onChange={(e) => {
                const next = new Set(enabled);
                if (e.target.checked) next.add(i.key);
                else next.delete(i.key);
                setEnabled(next);
              }}
            />
            <span className="min-w-0 flex-1 text-sm">{i.label}<span className="ml-1 text-xs text-slate-400">{i.dir === 'min' ? 'at least' : 'at most'}</span></span>
            <input
              type="number"
              min="0"
              step="any"
              className="input w-24 py-1 text-right"
              value={values[i.key]}
              onChange={(e) => setValues({ ...values, [i.key]: e.target.value })}
              aria-label={`${i.label} limit`}
            />
            <span className="w-7 text-xs text-slate-500">{i.unit}</span>
          </label>
        ))}
      </div>
      <div className="flex flex-wrap gap-2">
        <Button size="sm" icon={Check} onClick={save}>Save budget</Button>
        <Button size="sm" variant="secondary" icon={X} onClick={onCancel}>Cancel</Button>
        {budget.custom && <Button size="sm" variant="ghost" onClick={onReset}>Reset to default</Button>}
      </div>
    </div>
  );
}

export default function BudgetCard({ report }) {
  const { site, budget, save, reset, result } = useBudget(report);
  const [editing, setEditing] = useState(false);
  if (!result) return null;
  const { rows, over } = result;
  return (
    <Card id="budget" className="scroll-mt-20">
      <CardHeader
        icon={Target}
        title="Performance budget"
        subtitle={`${site} · ${report.strategy} · ${budget.custom ? 'your limits' : 'default limits (Google “Good”) – click Edit to set your own'}`}
        actions={
          <>
            {over.length ? <Badge tone="red">{over.length} over budget</Badge> : <Badge tone="green">All within budget</Badge>}
            {!editing && <Button size="sm" variant="secondary" icon={Pencil} onClick={() => setEditing(true)}>Edit budget</Button>}
          </>
        }
      />
      {editing ? (
        <Editor
          budget={budget}
          onSave={(v, e) => {
            save(v, e);
            setEditing(false);
          }}
          onCancel={() => setEditing(false)}
          onReset={() => {
            reset();
            setEditing(false);
          }}
        />
      ) : (
        <div className="grid gap-2 p-5 sm:grid-cols-2 xl:grid-cols-3">
          {rows.map((r) => {
            const pct = r.ratio == null ? 0 : r.dir === 'min' ? Math.min(100, (r.value / r.limit) * 100) : Math.min(100, r.ratio * 100);
            return (
              <div key={r.key} className="rounded-xl border border-slate-200 px-3.5 py-3 dark:border-white/10">
                <div className="flex items-center justify-between gap-2 text-sm">
                  <span className="font-medium text-slate-700 dark:text-slate-200">{r.label}</span>
                  {r.ok === null ? <Badge>No data</Badge> : r.ok ? <CheckCircle2 size={16} className="text-emerald-500" /> : <AlertTriangle size={16} className="text-red-500" />}
                </div>
                <p className="mt-1 text-sm tabular-nums">
                  <span className={cx('font-semibold', r.ok === false ? 'text-red-600 dark:text-red-400' : 'text-slate-900 dark:text-white')}>{r.value == null ? '—' : r.fmt(r.value)}</span>
                  <span className="text-slate-400"> / {r.dir === 'min' ? '≥ ' : '≤ '}{r.fmt(r.limit)}</span>
                </p>
                <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800">
                  <div className={cx('h-full rounded-full', r.ok === false ? 'bg-red-500' : 'bg-emerald-500')} style={{ width: `${pct}%` }} />
                </div>
              </div>
            );
          })}
          {!rows.length && <p className="text-sm text-slate-500">No limits switched on – click Edit budget.</p>}
        </div>
      )}
    </Card>
  );
}

/** One-line alert for the Website Analyzer result: which limits this scan broke. */
export function BudgetAlert({ report }) {
  const { result } = useBudget(report);
  if (!result?.over.length) return null;
  return (
    <Notice tone="warn" className="mx-5 mb-5">
      <span>
        <b>Over budget ({result.over.length}):</b>{' '}
        {result.over.map((r) => `${r.label} ${r.fmt(r.value)} (limit ${r.fmt(r.limit)})`).join(' · ')}{' '}
        <Link to="/projects#budget" className="font-semibold underline">Open budget</Link>
      </span>
    </Notice>
  );
}
