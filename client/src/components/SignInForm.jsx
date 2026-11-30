// Email/password, sign-up and magic-link form (Supabase). Used in Settings and in the sign-in popup.
import { useState } from 'react';
import { LogIn, Mail, KeyRound, ArrowLeft, UserPlus, Clock } from 'lucide-react';
import { getSupabase } from '../lib/supabase.js';
import { Button, Notice, ErrorState, Select } from './ui.jsx';
import PasswordInput from './PasswordInput.jsx';
import OAuthButtons from './OAuthButtons.jsx';

// Supabase's built-in mailer allows only a few auth emails per hour for the whole project.
// When it is used up we remember until when, so the form can offer password sign-in instead.
const LS_EMAIL_LIMIT = 'speedlab:email-limit-until';
const LIMIT_MS = 60 * 60 * 1000;
const EMAIL_MODES = ['magic', 'reset'];

const isEmailLimit = (e) => e?.status === 429 || /over_email_send_rate_limit|rate limit/i.test(`${e?.code || ''} ${e?.message || ''}`);

function readLimit() {
  try {
    const t = Number(localStorage.getItem(LS_EMAIL_LIMIT) || 0);
    return t > Date.now() ? t : 0;
  } catch {
    return 0;
  }
}
function saveLimit(t) {
  try {
    localStorage.setItem(LS_EMAIL_LIMIT, String(t));
  } catch {
    /* storage blocked – message still shows for this attempt */
  }
}
const timeOf = (t) => new Date(t).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

function EmailLimitNotice({ until, mode, onSwitch }) {
  return (
    <div className="space-y-3 rounded-xl border border-amber-200 bg-amber-50 p-3.5 text-sm text-amber-900 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-100">
      <p className="flex items-start gap-2 font-semibold">
        <Clock size={16} className="mt-0.5 shrink-0" />
        Email limit reached – {mode === 'reset' ? 'reset' : mode === 'signup' ? 'confirmation' : 'sign-in'} emails can't be sent right now.
      </p>
      <p>
        Please try again after about 1 hour{until ? <> (around <b>{timeOf(until)}</b>)</> : null}.
        {mode !== 'signup' && ' Or continue without email:'}
      </p>
      {mode === 'reset' ? (
        <p className="text-xs opacity-80">If you remember your password, go back and sign in with it. Otherwise ask the admin to set a new password for you in Supabase (Authentication → Users).</p>
      ) : null}
      <div className="flex flex-wrap gap-2">
        {mode !== 'signin' && <Button size="sm" icon={LogIn} onClick={() => onSwitch('signin')}>Sign in with password</Button>}
        {mode !== 'signup' && <Button size="sm" variant="secondary" icon={UserPlus} onClick={() => onSwitch('signup')}>Create account</Button>}
      </div>
    </div>
  );
}

export default function SignInForm({ autoFocus = false, initialMode = 'signin' }) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [mode, setMode] = useState(initialMode);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState(null);
  const [err, setErr] = useState(null);
  const [limitUntil, setLimitUntil] = useState(readLimit);
  // Show the limit notice when an email-sending action failed with the limit, or when the user
  // picks an email mode while the remembered limit is still active.
  const [limitHit, setLimitHit] = useState(() => (EMAIL_MODES.includes(initialMode) ? !!readLimit() : false));

  const submit = async (e) => {
    e.preventDefault();
    setErr(null);
    setMsg(null);
    if (EMAIL_MODES.includes(mode) && readLimit()) {
      setLimitUntil(readLimit());
      setLimitHit(true);
      return;
    }
    setLimitHit(false);
    setBusy(true);
    try {
      const sb = await getSupabase();
      if (mode === 'reset') {
        const { error } = await sb.auth.resetPasswordForEmail(email, { redirectTo: `${window.location.origin}/reset-password` });
        if (error) throw error;
        setMsg('If an account exists for this email, a password reset link has been sent. Check your inbox (and spam folder) and open the link to choose a new password.');
      } else if (mode === 'magic') {
        const { error } = await sb.auth.signInWithOtp({ email, options: { emailRedirectTo: window.location.href } });
        if (error) throw error;
        setMsg('Check your inbox for the sign-in link.');
      } else if (mode === 'signup') {
        const { error } = await sb.auth.signUp({ email, password });
        if (error) throw error;
        setMsg('Account created. Confirm your email if confirmation is enabled, then sign in.');
      } else {
        const { error } = await sb.auth.signInWithPassword({ email, password });
        if (error) throw error;
      }
    } catch (e2) {
      if (isEmailLimit(e2) && mode !== 'signin') {
        const until = Date.now() + LIMIT_MS;
        saveLimit(until);
        setLimitUntil(until);
        setLimitHit(true);
      } else setErr(e2.message);
    } finally {
      setBusy(false);
    }
  };

  const switchMode = (m) => {
    setMode(m);
    setErr(null);
    setMsg(null);
    const until = readLimit();
    setLimitUntil(until);
    setLimitHit(EMAIL_MODES.includes(m) && !!until);
  };

  const modeOptions = [
    { value: 'signin', label: 'Sign in with password' },
    { value: 'signup', label: 'Create account' },
    { value: 'magic', label: limitUntil ? `Email magic link (limit reached – after ${timeOf(limitUntil)})` : 'Email magic link' },
  ];

  return (
    <form onSubmit={submit} className="space-y-3">
      {mode !== 'reset' && <OAuthButtons />}
      {mode === 'reset' ? (
        <div>
          <p className="flex items-center gap-2 font-semibold text-slate-900 dark:text-white"><KeyRound size={16} /> Reset your password</p>
          <p className="mt-0.5 text-sm text-slate-500 dark:text-slate-400">Enter your account email and we will send you a link to set a new password.</p>
        </div>
      ) : (
        <Select value={mode} onChange={switchMode} options={modeOptions} />
      )}
      {/* eslint-disable-next-line jsx-a11y/no-autofocus */}
      <input className="input" type="email" required autoFocus={autoFocus} placeholder="you@company.com" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" />
      {!['magic', 'reset'].includes(mode) && <PasswordInput required minLength={8} placeholder="Password (min. 8 characters)" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete={mode === 'signup' ? 'new-password' : 'current-password'} />}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <Button type="submit" icon={mode === 'magic' || mode === 'reset' ? Mail : LogIn} loading={busy} className="w-full sm:w-auto">
          {mode === 'signup' ? 'Create account' : mode === 'magic' ? 'Send link' : mode === 'reset' ? 'Send reset link' : 'Sign in'}
        </Button>
        {mode === 'signin' && (
          <button type="button" onClick={() => switchMode('reset')} className="text-sm font-medium text-brand-600 hover:underline dark:text-brand-400">
            Forgot password?
          </button>
        )}
        {mode === 'reset' && (
          <button type="button" onClick={() => switchMode('signin')} className="inline-flex items-center gap-1 text-sm font-medium text-slate-500 hover:text-slate-800 hover:underline dark:hover:text-white">
            <ArrowLeft size={14} /> Back to sign in
          </button>
        )}
      </div>
      {limitHit && <EmailLimitNotice until={limitUntil} mode={mode} onSwitch={switchMode} />}
      {msg && <Notice>{msg}</Notice>}
      {err && <ErrorState title="Authentication failed" message={err} />}
    </form>
  );
}
