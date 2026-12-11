// Performance budgets: limits per website (score, metrics, page weight, requests) stored in
// this browser. evaluateBudget() compares a scan with the limits; the Overview card and the
// Website Analyzer alert use it.

import { useCallback, useSyncExternalStore } from 'react';
import { formatBytes, formatMetric } from '@speedlab/shared/format';

const KEY = 'speedlab:budgets';
const KB = 1024;

// value: canonical unit (ms, bytes, count…); input: the unit shown in the edit form.
export const BUDGET_ITEMS = [
  { key: 'performance', label: 'Performance score', dir: 'min', get: (r) => r.scores?.performance, fmt: (v) => String(Math.round(v)), unit: '', toInput: (v) => v, fromInput: (v) => v },
  { key: 'fcp', label: 'FCP', dir: 'max', get: (r) => r.lab?.fcp?.value, fmt: (v) => formatMetric('fcp', v), unit: 's', toInput: (v) => v / 1000, fromInput: (v) => v * 1000 },
  { key: 'lcp', label: 'LCP', dir: 'max', get: (r) => r.lab?.lcp?.value, fmt: (v) => formatMetric('lcp', v), unit: 's', toInput: (v) => v / 1000, fromInput: (v) => v * 1000 },
  { key: 'tbt', label: 'TBT', dir: 'max', get: (r) => r.lab?.tbt?.value, fmt: (v) => formatMetric('tbt', v), unit: 'ms', toInput: (v) => v, fromInput: (v) => v },
  { key: 'cls', label: 'CLS', dir: 'max', get: (r) => r.lab?.cls?.value, fmt: (v) => formatMetric('cls', v), unit: '', toInput: (v) => v, fromInput: (v) => v },
  { key: 'si', label: 'Speed Index', dir: 'max', get: (r) => r.lab?.si?.value, fmt: (v) => formatMetric('si', v), unit: 's', toInput: (v) => v / 1000, fromInput: (v) => v * 1000 },
  { key: 'weight', label: 'Page weight', dir: 'max', get: (r) => r.resources?.summary?.bytes, fmt: formatBytes, unit: 'MB', toInput: (v) => v / (KB * KB), fromInput: (v) => v * KB * KB },
  { key: 'js', label: 'JavaScript size', dir: 'max', get: (r) => r.resources?.summary?.byType?.js?.bytes ?? 0, fmt: formatBytes, unit: 'KB', toInput: (v) => v / KB, fromInput: (v) => v * KB },
  { key: 'css', label: 'CSS size', dir: 'max', get: (r) => r.resources?.summary?.byType?.css?.bytes ?? 0, fmt: formatBytes, unit: 'KB', toInput: (v) => v / KB, fromInput: (v) => v * KB },
  { key: 'image', label: 'Image size', dir: 'max', get: (r) => r.resources?.summary?.byType?.image?.bytes ?? 0, fmt: formatBytes, unit: 'KB', toInput: (v) => v / KB, fromInput: (v) => v * KB },
  { key: 'font', label: 'Font size', dir: 'max', get: (r) => r.resources?.summary?.byType?.font?.bytes ?? 0, fmt: formatBytes, unit: 'KB', toInput: (v) => v / KB, fromInput: (v) => v * KB },
  { key: 'thirdParty', label: 'Third-party size', dir: 'max', get: (r) => r.resources?.summary?.thirdPartyBytes, fmt: formatBytes, unit: 'KB', toInput: (v) => v / KB, fromInput: (v) => v * KB },
  { key: 'requests', label: 'Requests', dir: 'max', get: (r) => r.resources?.summary?.requests, fmt: (v) => String(v), unit: '', toInput: (v) => v, fromInput: (v) => v },
];

export const BUDGET_PRESETS = {
  good: {
    label: 'Google “Good”',
    values: { performance: 90, fcp: 1800, lcp: 2500, tbt: 200, cls: 0.1, si: 3400, weight: 1.6 * KB * KB, js: 400 * KB, css: 100 * KB, image: 800 * KB, font: 150 * KB, thirdParty: 300 * KB, requests: 80 },
    enabled: ['performance', 'lcp', 'tbt', 'cls', 'weight', 'js'],
  },
  strict: {
    label: 'Strict',
    values: { performance: 95, fcp: 1200, lcp: 2000, tbt: 100, cls: 0.05, si: 2500, weight: 1 * KB * KB, js: 250 * KB, css: 60 * KB, image: 500 * KB, font: 100 * KB, thirdParty: 150 * KB, requests: 50 },
    enabled: ['performance', 'fcp', 'lcp', 'tbt', 'cls', 'weight', 'js', 'css', 'image', 'requests'],
  },
  relaxed: {
    label: 'Relaxed',
    values: { performance: 70, fcp: 3000, lcp: 4000, tbt: 600, cls: 0.25, si: 5800, weight: 3 * KB * KB, js: 800 * KB, css: 200 * KB, image: 1.5 * KB * KB, font: 300 * KB, thirdParty: 600 * KB, requests: 120 },
    enabled: ['performance', 'lcp', 'tbt', 'cls', 'weight'],
  },
};

const listeners = new Set();
let snapshot = read();
function read() {
  try {
    return JSON.parse(localStorage.getItem(KEY) || '{}') || {};
  } catch {
    return {};
  }
}
function write(next) {
  snapshot = next;
  try {
    localStorage.setItem(KEY, JSON.stringify(next));
  } catch {
    /* ignore */
  }
  listeners.forEach((l) => l());
}
const subscribe = (l) => {
  listeners.add(l);
  return () => listeners.delete(l);
};

export function siteKeyOf(report) {
  try {
    return new URL(report.finalUrl || report.url).host.replace(/^www\./, '');
  } catch {
    return null;
  }
}

/** Budget of a site: { values, enabled: string[], custom: boolean } (defaults to the “Good” preset). */
export function budgetFor(all, site) {
  const b = (site && all[site]) || null;
  if (!b) return { values: { ...BUDGET_PRESETS.good.values }, enabled: [...BUDGET_PRESETS.good.enabled], custom: false };
  return { values: { ...BUDGET_PRESETS.good.values, ...b.values }, enabled: b.enabled || [], custom: true };
}

/** Compare a scan with a budget. */
export function evaluateBudget(report, budget) {
  const rows = BUDGET_ITEMS.filter((i) => budget.enabled.includes(i.key)).map((i) => {
    const value = i.get(report);
    const limit = budget.values[i.key];
    const known = typeof value === 'number' && typeof limit === 'number';
    const ok = !known ? null : i.dir === 'min' ? value >= limit : value <= limit;
    const ratio = known && limit ? value / limit : null;
    return { ...i, value, limit, ok, ratio };
  });
  return { rows, over: rows.filter((r) => r.ok === false), checked: rows.filter((r) => r.ok !== null).length };
}

export function useBudget(report) {
  const all = useSyncExternalStore(subscribe, () => snapshot, () => snapshot);
  const site = report ? siteKeyOf(report) : null;
  const budget = budgetFor(all, site);
  const save = useCallback((values, enabled) => site && write({ ...snapshot, [site]: { values, enabled } }), [site]);
  const reset = useCallback(() => {
    if (!site) return;
    const next = { ...snapshot };
    delete next[site];
    write(next);
  }, [site]);
  return { site, budget, save, reset, result: report ? evaluateBudget(report, budget) : null };
}
