// The previous saved scan of the same page (final URL) and device, older than `report`.
// Used by "Since your last scan" (Overview) and the automatic fix detection in the Fix checklist.

import { useEffect, useState } from 'react';
import { api } from './api.js';

const cache = new Map(); // report.id → Promise<previous report | null>

const hostOf = (u) => {
  try {
    return new URL(u).host;
  } catch {
    return u || '';
  }
};

function fetchPrevious(report) {
  if (!report?.id) return Promise.resolve(null);
  if (!cache.has(report.id)) {
    const p = api(`/scans?url=${encodeURIComponent(hostOf(report.finalUrl))}&strategy=${report.strategy}&limit=40`)
      .then((r) => {
        const mine = Date.parse(report.createdAt);
        const older = (r.rows || [])
          .filter((x) => x.id !== report.id && (x.final_url || x.url) === report.finalUrl && Date.parse(x.created_at) < mine)
          .sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at))[0];
        return older ? api(`/scans/${older.id}`) : null;
      })
      .catch(() => {
        cache.delete(report.id);
        return null;
      });
    cache.set(report.id, p);
  }
  return cache.get(report.id);
}

export function usePreviousScan(report) {
  const [prev, setPrev] = useState(null);
  useEffect(() => {
    let cancel = false;
    setPrev(null);
    fetchPrevious(report).then((full) => !cancel && setPrev(full || null));
    return () => {
      cancel = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [report?.id]);
  return prev;
}
