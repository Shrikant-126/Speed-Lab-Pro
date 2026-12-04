// App usage counters: records one visit per browser session and reads the totals for the header.
import { useEffect, useState } from 'react';
import { api } from './api.js';

const LS_VISITOR = 'speedlab:visitor-id';
const SS_VISITED = 'speedlab:visit-recorded';

function visitorId() {
  try {
    let id = localStorage.getItem(LS_VISITOR);
    if (!id) {
      id = (crypto.randomUUID?.() || `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`).toLowerCase();
      localStorage.setItem(LS_VISITOR, id);
    }
    return id;
  } catch {
    return null;
  }
}

/** Record this visit once per browser session (no IP, no personal data – just a random id). */
export function recordVisit() {
  try {
    if (sessionStorage.getItem(SS_VISITED)) return;
    sessionStorage.setItem(SS_VISITED, '1');
  } catch {
    return;
  }
  const id = visitorId();
  if (!id) return;
  api('/stats/hit', { method: 'POST', body: { visitorId: id, path: window.location.pathname } }).catch(() => {});
}

/** { users, visitors, visits, visitorsToday, visitsToday, tracking } for signed-in users. */
export function useSiteStats(enabled) {
  const [stats, setStats] = useState(null);
  useEffect(() => {
    if (!enabled) return undefined;
    let alive = true;
    const load = () => api('/stats').then((s) => alive && setStats(s)).catch(() => {});
    load();
    const t = setInterval(load, 120_000);
    return () => {
      alive = false;
      clearInterval(t);
    };
  }, [enabled]);
  return stats;
}
