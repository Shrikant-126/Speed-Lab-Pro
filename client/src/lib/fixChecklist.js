// "Mark as done" checklist for optimization suggestions, stored in this browser per page + device.
// Fixes are also detected automatically: an issue found by the previous scan of the same page and
// device that is gone from this scan is listed as fixed, without ticking anything.
// After a Retest the checklist verifies itself: an issue marked done that no longer appears in
// the new scan is "Verified fixed"; one that still appears is "Still detected".

import { useCallback, useSyncExternalStore } from 'react';

const KEY = 'speedlab:fix-checklist';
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
    /* storage full or blocked */
  }
  listeners.forEach((l) => l());
}
const subscribe = (l) => {
  listeners.add(l);
  const onStorage = (e) => {
    if (e.key === KEY) {
      snapshot = read();
      l();
    }
  };
  window.addEventListener('storage', onStorage);
  return () => {
    listeners.delete(l);
    window.removeEventListener('storage', onStorage);
  };
};

/** Checklist key: host + path + device, so mobile and desktop are tracked separately. */
export function checklistKey(report) {
  if (!report) return null;
  try {
    const u = new URL(report.finalUrl || report.url);
    return `${u.host.replace(/^www\./, '')}${u.pathname.replace(/\/$/, '') || '/'}|${report.strategy}`;
  } catch {
    return `${report.finalUrl || report.url}|${report.strategy}`;
  }
}

/**
 * Stable identity of an issue across scans (ids change on every scan). The issue type is unique
 * in almost every report; when a type appears more than once the affected resource is added.
 */
function keyer(issues = []) {
  const count = new Map();
  for (const i of issues) count.set(i.type, (count.get(i.type) || 0) + 1);
  return (issue) => (count.get(issue.type) > 1 ? `${issue.type}|${issue.resource || issue.title}` : issue.type);
}

export function useFixChecklist(report, prev = null) {
  const all = useSyncExternalStore(subscribe, () => snapshot, () => snapshot);
  const key = checklistKey(report);
  const entries = (key && all[key]) || {};
  const issueKey = keyer(report?.issues);
  const current = new Set((report?.issues || []).map(issueKey));

  const toggle = useCallback(
    (issue) => {
      if (!key) return;
      const k = issueKey(issue);
      const list = { ...(snapshot[key] || {}) };
      if (list[k]) delete list[k];
      else list[k] = { title: issue.title, at: new Date().toISOString(), scanId: report?.id || null };
      write({ ...snapshot, [key]: list });
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [key, report?.id, report?.issues],
  );
  const clearVerified = useCallback(() => {
    if (!key) return;
    const list = { ...(snapshot[key] || {}) };
    for (const k of Object.keys(list)) if (!current.has(k)) delete list[k];
    write({ ...snapshot, [key]: list });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, report?.id]);

  /** 'open' | 'done' (marked, not retested yet) | 'still' (marked, retested, still found) */
  const statusOf = (issue) => {
    const e = entries[issueKey(issue)];
    if (!e) return 'open';
    return e.scanId && report?.id && e.scanId !== report.id ? 'still' : 'done';
  };
  // Marked done and gone from the latest scan.
  const verified = Object.entries(entries)
    .filter(([k, e]) => !current.has(k) && e.scanId !== report?.id)
    .map(([k, e]) => ({ key: k, ...e }));
  const doneCount = (report?.issues || []).filter((i) => entries[issueKey(i)]).length;
  // Gone since the previous scan (detected automatically, nothing to tick).
  const prevKey = keyer(prev?.issues);
  const marked = new Set(verified.map((v) => v.key));
  const autoFixed = prev && prev.id !== report?.id
    ? (prev.issues || []).filter((i) => !current.has(prevKey(i)) && !marked.has(prevKey(i))).map((i) => ({ key: prevKey(i), title: i.title, auto: true }))
    : [];
  const fixed = [...verified, ...autoFixed];
  return { statusOf, toggle, verified, fixed, autoFixed, doneCount, clearVerified };
}
