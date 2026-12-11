// Header bell: unread alerts from automatic scans (score drops, budgets, failed scans).
import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { Bell, CheckCheck, Settings2 } from 'lucide-react';
import { api } from '../lib/api.js';
import { useApp } from '../context/AppContext.jsx';
import { AlertItem, alertsChanged } from './AutoScans.jsx';

export default function AlertsBell() {
  const { supabaseEnabled, user } = useApp();
  const signedIn = !supabaseEnabled || !!user;
  const [data, setData] = useState({ alerts: [], unread: 0 });
  const [open, setOpen] = useState(false);
  const box = useRef(null);

  const load = useCallback(() => {
    if (!signedIn) return;
    api('/alerts?limit=15').then(setData).catch(() => {});
  }, [signedIn]);

  useEffect(() => {
    load();
    const t = setInterval(load, 5 * 60_000);
    window.addEventListener('speedlab:alerts-changed', load);
    return () => {
      clearInterval(t);
      window.removeEventListener('speedlab:alerts-changed', load);
    };
  }, [load]);

  useEffect(() => {
    if (!open) return undefined;
    const close = (e) => {
      if (box.current && !box.current.contains(e.target)) setOpen(false);
    };
    const esc = (e) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('mousedown', close);
    document.addEventListener('keydown', esc);
    return () => {
      document.removeEventListener('mousedown', close);
      document.removeEventListener('keydown', esc);
    };
  }, [open]);

  if (!signedIn) return null;
  const markAll = async () => {
    await api('/alerts/read', { method: 'POST', body: {} }).catch(() => {});
    alertsChanged();
  };

  return (
    <div className="relative" ref={box}>
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className="relative rounded-lg p-1.5 text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
        aria-label={data.unread ? `${data.unread} unread alerts` : 'Alerts'}
        title="Alerts from automatic scans"
      >
        <Bell size={18} />
        {data.unread > 0 && (
          <span className="absolute -right-0.5 -top-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-rose-500 px-1 text-[10px] font-bold leading-none text-white">
            {data.unread > 9 ? '9+' : data.unread}
          </span>
        )}
      </button>
      {open && (
        <div className="fixed inset-x-3 top-16 z-50 max-h-[70vh] overflow-y-auto rounded-xl border border-slate-200 bg-white p-2 shadow-xl sm:absolute sm:inset-x-auto sm:right-0 sm:top-10 sm:w-96 dark:border-white/[0.08] dark:bg-slate-900">
          <div className="flex items-center justify-between gap-2 px-2 pb-2 pt-1">
            <span className="text-sm font-semibold text-slate-900 dark:text-white">Alerts</span>
            <span className="flex items-center gap-1">
              {data.unread > 0 && (
                <button type="button" onClick={markAll} className="flex items-center gap-1 rounded-md px-2 py-1 text-xs text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800">
                  <CheckCheck size={13} /> Mark all read
                </button>
              )}
              <Link to="/projects" onClick={() => setOpen(false)} className="flex items-center gap-1 rounded-md px-2 py-1 text-xs text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800">
                <Settings2 size={13} /> Automatic scans
              </Link>
            </span>
          </div>
          {data.alerts.length ? (
            data.alerts.map((a) => <AlertItem key={a.id} a={a} onOpen={() => setOpen(false)} />)
          ) : (
            <p className="px-2 pb-3 text-sm text-slate-500">
              No alerts yet. Turn on automatic scans in <Link className="text-brand-600 underline" to="/projects" onClick={() => setOpen(false)}>Projects</Link> to get alerts when a site gets slower.
            </p>
          )}
        </div>
      )}
    </div>
  );
}
