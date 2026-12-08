// Keeps the image / video tools' files, results and settings while you move between pages.
// The state lives in memory for this browser tab: it survives navigation inside the app and is
// cleared when you remove the files yourself or open a scan of a different website.
import { useEffect, useSyncExternalStore } from 'react';
import { useApp } from '../context/AppContext.jsx';

export const siteOf = (u) => {
  try {
    return new URL(u).host.replace(/^www\./i, '').toLowerCase();
  } catch {
    return '';
  }
};

/** A module-level store: { site, ...state } that outlives the component (and keeps running jobs' results). */
export function createToolStore(initial) {
  const store = { site: '', listeners: new Set(), ...initial };
  store.set = (key, value) => {
    store[key] = typeof value === 'function' ? value(store[key]) : value;
    store.listeners.forEach((fn) => fn());
  };
  store.subscribe = (fn) => {
    store.listeners.add(fn);
    return () => store.listeners.delete(fn);
  };
  return store;
}

/** [value, setValue] bound to one key of a tool store – like useState, but shared and persistent. */
export function useStoreValue(store, key) {
  const value = useSyncExternalStore(store.subscribe, () => store[key]);
  return [value, (v) => store.set(key, v)];
}

/**
 * Calls onReset() when the scanned website changes (a different site than the one these files
 * were added for). Files added before any scan stay until a site is scanned and then changes.
 */
export function useResetOnSiteChange(store, onReset) {
  const { report } = useApp();
  const site = siteOf(report?.finalUrl || report?.url);
  useEffect(() => {
    if (!site) return;
    if (store.site && store.site !== site) onReset();
    store.site = site;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [site]);
}
