// Performance budgets in the dashboard: limits per website, cached in this browser and saved to
// the account (so automatic scans can send budget alerts). Definitions live in @speedlab/shared/budget.

import { useCallback, useEffect, useSyncExternalStore } from 'react';
import { BUDGET_ITEMS, BUDGET_PRESETS, budgetFor, evaluateBudget, siteKeyOf } from '@speedlab/shared/budget';
import { api } from './api.js';

export { BUDGET_ITEMS, BUDGET_PRESETS, budgetFor, evaluateBudget, siteKeyOf };

const KEY = 'speedlab:budgets';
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

let synced = false;
/** Load the budgets saved in the account once per page load (server wins over the browser cache). */
function syncFromServer() {
  if (synced) return;
  synced = true;
  api('/budgets')
    .then((rows) => {
      if (!Array.isArray(rows) || !rows.length) return;
      const next = { ...snapshot };
      for (const r of rows) next[r.site] = { values: r.values, enabled: r.enabled };
      write(next);
    })
    .catch(() => {
      synced = false;
    });
}

export function useBudget(report) {
  const all = useSyncExternalStore(subscribe, () => snapshot, () => snapshot);
  useEffect(syncFromServer, []);
  const site = report ? siteKeyOf(report) : null;
  const budget = budgetFor(all, site);
  const save = useCallback((values, enabled) => {
    if (!site) return;
    write({ ...snapshot, [site]: { values, enabled } });
    api(`/budgets/${encodeURIComponent(site)}`, { method: 'PUT', body: { values, enabled } }).catch(() => {});
  }, [site]);
  const reset = useCallback(() => {
    if (!site) return;
    const next = { ...snapshot };
    delete next[site];
    write(next);
    api(`/budgets/${encodeURIComponent(site)}`, { method: 'DELETE' }).catch(() => {});
  }, [site]);
  return { site, budget, save, reset, result: report ? evaluateBudget(report, budget) : null };
}
