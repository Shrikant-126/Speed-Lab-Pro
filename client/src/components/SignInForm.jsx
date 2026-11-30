// Email/password, sign-up and magic-link form (Supabase). Used in Settings and in the sign-in popup.
import { useState } from 'react';
import { LogIn, Mail, KeyRound, ArrowLeft } from 'lucide-react';
import { getSupabase } from '../lib/supabase.js';
import { Button, Notice, ErrorState, Select } from './ui.jsx';
import PasswordInput from './PasswordInput.jsx';

export default function SignInForm({ autoFocus = false, initialMode = 'signin' }) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [mode, setMode] = useState(initialMode);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState(null);
  const [err, setErr] = useState(null);

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setErr(null);
    setMsg(null);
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
      setErr(e2.message);
    } finally {
      setBusy(false);
    }
  };

  const switchMode = (m) => {
    setMode(m);
    setErr(null);
    setMsg(null);
  };

  return (
    <form onSubmit={submit} className="space-y-3">
      {mode === 'reset' ? (
        <div>
          <p className="flex items-center gap-2 font-semibold text-slate-900 dark:text-white"><KeyRound size={16} /> Reset your password</p>
          <p className="mt-0.5 text-sm text-slate-500 dark:text-slate-400">Enter your account email and we will send you a link to set a new password.</p>
        </div>
      ) : (
        <Select value={mode} onChange={switchMode} options={[{ value: 'signin', label: 'Sign in with password' }, { value: 'signup', label: 'Create account' }, { value: 'magic', label: 'Email magic link' }]} />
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
      {msg && <Notice>{msg}</Notice>}
      {err && <ErrorState title="Authentication failed" message={err} />}
    </form>
  );
}
