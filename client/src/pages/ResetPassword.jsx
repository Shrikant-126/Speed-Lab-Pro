// Landing page for the password-reset email link: Supabase signs the user in with a recovery
// session, and here they choose a new password.
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { KeyRound, CheckCircle2, Loader2 } from 'lucide-react';
import { useApp } from '../context/AppContext.jsx';
import { getSupabase, supabaseEnabled } from '../lib/supabase.js';
import { Card, CardHeader, Button, ErrorState, Notice } from '../components/ui.jsx';
import SignInForm from '../components/SignInForm.jsx';
import PasswordInput from '../components/PasswordInput.jsx';

export default function ResetPassword() {
  const { user, authReady } = useApp();
  const navigate = useNavigate();
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState(null);
  const [done, setDone] = useState(false);

  const submit = async (e) => {
    e.preventDefault();
    setErr(null);
    if (password.length < 8) return setErr('Use at least 8 characters.');
    if (password !== confirm) return setErr('The two passwords do not match.');
    setBusy(true);
    try {
      const sb = await getSupabase();
      const { error } = await sb.auth.updateUser({ password });
      if (error) throw error;
      setDone(true);
      setTimeout(() => navigate('/analyzer'), 2500);
    } catch (e2) {
      setErr(e2.message);
    } finally {
      setBusy(false);
    }
  };

  let body;
  if (!supabaseEnabled) body = <Notice tone="warn">Accounts are not enabled on this installation.</Notice>;
  else if (!authReady) body = <p className="flex items-center gap-2 text-sm text-slate-500"><Loader2 size={15} className="animate-spin" /> Checking your reset link…</p>;
  else if (done) {
    body = (
      <p className="flex items-center gap-2 text-sm font-medium text-emerald-700 dark:text-emerald-300">
        <CheckCircle2 size={16} /> Password updated. You are signed in — taking you to the Website Analyzer…
      </p>
    );
  } else if (!user) {
    body = (
      <div className="space-y-4">
        <Notice tone="warn">This reset link is invalid or has expired (links work once and for a limited time). Request a new one below.</Notice>
        <SignInForm initialMode="reset" />
      </div>
    );
  } else {
    body = (
      <form onSubmit={submit} className="space-y-3">
        <p className="text-sm text-slate-500 dark:text-slate-400">Choose a new password for <b className="text-slate-800 dark:text-slate-100">{user.email}</b>.</p>
        {/* eslint-disable-next-line jsx-a11y/no-autofocus */}
        <PasswordInput required minLength={8} autoFocus placeholder="New password (min. 8 characters)" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="new-password" />
        <PasswordInput required minLength={8} placeholder="Repeat new password" value={confirm} onChange={(e) => setConfirm(e.target.value)} autoComplete="new-password" />
        <Button type="submit" icon={KeyRound} loading={busy}>Save new password</Button>
        {err && <ErrorState title="Could not update password" message={err} />}
      </form>
    );
  }

  return (
    <div className="mx-auto max-w-lg py-6">
      <Card>
        <CardHeader icon={KeyRound} title="Set a new password" />
        <div className="p-5">{body}</div>
      </Card>
    </div>
  );
}
