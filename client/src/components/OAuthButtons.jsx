// "Continue with Google / GitHub / Microsoft" (Supabase OAuth). The section stays hidden until a
// provider is enabled in the Supabase project, and then shows only the enabled providers.
import { useEffect, useState } from 'react';
import { Github, Loader2 } from 'lucide-react';
import { getSupabase, supabaseSettings } from '../lib/supabase.js';
import { Notice, cx } from './ui.jsx';

function GoogleIcon() {
  return (
    <svg width="17" height="17" viewBox="0 0 48 48" aria-hidden="true">
      <path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.9 1.2 8 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z" />
      <path fill="#FF3D00" d="M6.3 14.7l6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.9 1.2 8 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z" />
      <path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-7.9l-6.5 5C9.5 39.6 16.2 44 24 44z" />
      <path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z" />
    </svg>
  );
}

function MicrosoftIcon() {
  return (
    <svg width="15" height="15" viewBox="0 0 23 23" aria-hidden="true">
      <path fill="#f25022" d="M1 1h10v10H1z" />
      <path fill="#7fba00" d="M12 1h10v10H12z" />
      <path fill="#00a4ef" d="M1 12h10v10H1z" />
      <path fill="#ffb900" d="M12 12h10v10H12z" />
    </svg>
  );
}

const PROVIDERS = [
  { key: 'google', label: 'Google', Icon: GoogleIcon },
  { key: 'github', label: 'GitHub', Icon: () => <Github size={17} /> },
  { key: 'azure', label: 'Microsoft', Icon: MicrosoftIcon, scopes: 'email' },
];

export default function OAuthButtons() {
  const [enabled, setEnabled] = useState(null); // null = unknown (settings not loaded)
  const [busy, setBusy] = useState(null);
  const [note, setNote] = useState(null);

  useEffect(() => {
    let alive = true;
    supabaseSettings().then((s) => alive && setEnabled(s?.external || null));
    return () => {
      alive = false;
    };
  }, []);

  const go = async (p) => {
    setNote(null);
    if (enabled && !enabled[p.key]) {
      setNote(`${p.label} sign-in is not set up yet. Use email and password for now (the admin can enable ${p.label} in Supabase → Authentication → Sign In / Providers).`);
      return;
    }
    setBusy(p.key);
    try {
      const sb = await getSupabase();
      const { error } = await sb.auth.signInWithOAuth({
        provider: p.key,
        options: { redirectTo: window.location.href, ...(p.scopes ? { scopes: p.scopes } : {}) },
      });
      if (error) throw error;
      // The browser now navigates to the provider; keep the spinner until it does.
    } catch (e) {
      setBusy(null);
      setNote(/not enabled|unsupported provider/i.test(e.message) ? `${p.label} sign-in is not set up yet. Use email and password for now.` : e.message);
    }
  };

  // Hidden until at least one provider is enabled in Supabase; then only enabled ones are shown.
  const active = enabled ? PROVIDERS.filter((p) => enabled[p.key]) : [];
  if (!active.length) return null;

  return (
    <div className="space-y-3">
      <div className={cx('grid gap-2', active.length === 2 && 'sm:grid-cols-2', active.length >= 3 && 'sm:grid-cols-3')}>
        {active.map((p) => {
          const off = enabled && !enabled[p.key];
          return (
            <button
              key={p.key}
              type="button"
              onClick={() => go(p)}
              disabled={!!busy}
              title={off ? `${p.label} sign-in is not set up yet` : `Continue with ${p.label}`}
              className={cx(
                'inline-flex items-center justify-center gap-2 rounded-xl border px-3 py-2 text-sm font-medium transition',
                'border-slate-200 bg-white text-slate-800 hover:bg-slate-50 dark:border-white/10 dark:bg-white/[0.04] dark:text-slate-100 dark:hover:bg-white/[0.08]',
                off && 'opacity-60',
              )}
            >
              {busy === p.key ? <Loader2 size={16} className="animate-spin" /> : <p.Icon />}
              {p.label}
            </button>
          );
        })}
      </div>
      {note && <Notice tone="warn">{note}</Notice>}
      <div className="flex items-center gap-3 text-xs uppercase tracking-wider text-slate-400">
        <span className="h-px flex-1 bg-slate-200 dark:bg-white/10" /> or use email <span className="h-px flex-1 bg-slate-200 dark:bg-white/10" />
      </div>
    </div>
  );
}
