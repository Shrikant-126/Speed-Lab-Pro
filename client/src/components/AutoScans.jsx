// Automatic scans per project (weekly/daily) with email alerts, plus the recent alerts list.
// Server: /api/schedules, /api/alerts – runs from a daily Vercel Cron job.
import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { CalendarClock, Play, Mail, Save, Trash2, BellRing, CheckCheck, AlertTriangle, TrendingDown, TrendingUp, Info, XCircle } from 'lucide-react';
import { api } from '../lib/api.js';
import { Card, CardHeader, Button, Badge, Notice, ErrorState, Skeleton, Select, cx } from './ui.jsx';

const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const DEFAULTS = { enabled: true, frequency: 'weekly', weekday: 1, strategy: 'mobile', email_alerts: true, alert_email: '', alert_mode: 'problems', drop_threshold: 5 };
const STATUS = { ok: ['green', 'All good'], problems: ['amber', 'Problems found'], error: ['red', 'Failed'] };

export const alertsChanged = () => window.dispatchEvent(new Event('speedlab:alerts-changed'));

function when(iso) {
  if (!iso) return '–';
  return new Date(iso).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
}

function describe(s) {
  if (!s?.enabled) return 'Off';
  const day = s.frequency === 'daily' ? 'Every day' : `Every ${DAYS[s.weekday]}`;
  const dev = s.strategy === 'both' ? 'mobile + desktop' : s.strategy;
  return `${day} · ${dev}${s.email_alerts ? ' · email alerts' : ''}`;
}

function Step({ n, title, children }) {
  return (
    <div className="flex min-w-0 flex-col gap-2 rounded-xl border border-slate-200 bg-white p-4 text-sm text-slate-600 dark:border-white/[0.08] dark:bg-white/[0.02] dark:text-slate-300">
      <p className="flex items-center gap-2 font-semibold text-slate-900 dark:text-white">
        <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-brand-500 text-xs font-bold text-slate-900">{n}</span>
        {title}
      </p>
      <div className="flex flex-1 flex-col items-start justify-between gap-3">{children}</div>
    </div>
  );
}

/** Same rule as the server: 00:00 UTC of the next matching day after today. */
function previewNext(f) {
  const now = new Date();
  const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()) + 86_400_000);
  if (f.frequency === 'weekly') while (d.getUTCDay() !== Number(f.weekday)) d.setTime(d.getTime() + 86_400_000);
  return d.toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' });
}

const EMAIL_RE = /^[^\s@<>,;]{1,64}@[^\s@<>,;]{1,190}\.[a-z]{2,}$/i;

export function ScheduleForm({ project, schedule, email, onSaved, onClose }) {
  const [f, setF] = useState(() => ({ ...DEFAULTS, ...(schedule || {}), alert_email: schedule?.alert_email || '' }));
  const [busy, setBusy] = useState(null);
  const [msg, setMsg] = useState(null);
  const set = (k) => (v) => setF((x) => ({ ...x, [k]: v }));
  const recipients = [...new Set([email?.account, ...String(f.alert_email || '').split(/[,;\s]+/).filter((e) => EMAIL_RE.test(e))].filter(Boolean).map((e) => e.toLowerCase()))];

  const save = async () => {
    setBusy('save');
    setMsg(null);
    try {
      const row = await api(`/schedules/${project.id}`, { method: 'PUT', body: { ...f, weekday: Number(f.weekday), drop_threshold: Number(f.drop_threshold) } });
      onSaved(row);
      setMsg({ tone: 'info', text: row.enabled ? `Saved. Next automatic scan: ${when(row.next_run_at)} (runs during that day, UTC).` : 'Saved – automatic scans are off.' });
    } catch (e) {
      setMsg({ tone: 'warn', text: e.message });
    } finally {
      setBusy(null);
    }
  };
  const runNow = async () => {
    setBusy('run');
    setMsg(null);
    try {
      await api(`/schedules/${project.id}`, { method: 'PUT', body: { ...f, weekday: Number(f.weekday), drop_threshold: Number(f.drop_threshold) } }).then(onSaved);
      const out = await api(`/schedules/${project.id}/run`, { method: 'POST' });
      alertsChanged();
      onSaved();
      const scores = out.results.map((r) => `${r.strategy}: ${r.error ? 'failed' : r.score ?? '–'}${r.delta ? ` (${r.delta > 0 ? '+' : ''}${r.delta})` : ''}`).join(', ');
      const sent = out.emailedTo?.length ? ` Email sent to ${out.emailedTo.join(', ')}.` : '';
      const notSent = out.emailError ? ` Email not sent – ${out.emailError}` : '';
      setMsg({ tone: out.status === 'ok' && !out.emailError ? 'info' : 'warn', text: `Scan finished – ${scores}.${sent}${notSent}` });
    } catch (e) {
      setMsg({ tone: 'warn', text: e.message });
    } finally {
      setBusy(null);
    }
  };
  const remove = async () => {
    if (!window.confirm('Remove the automatic scan for this project?')) return;
    setBusy('del');
    try {
      await api(`/schedules/${project.id}`, { method: 'DELETE' });
      onSaved(null);
      onClose();
    } catch (e) {
      setMsg({ tone: 'warn', text: e.message });
      setBusy(null);
    }
  };

  const label = 'mb-1 block text-xs font-medium text-slate-500 dark:text-slate-400';
  return (
    <div className="mt-3 space-y-4 rounded-xl border border-slate-200 bg-slate-50/60 p-4 dark:border-white/[0.08] dark:bg-white/[0.02]">
      <label className="flex items-center gap-2 text-sm font-medium">
        <input type="checkbox" checked={f.enabled} onChange={(e) => set('enabled')(e.target.checked)} /> Scan this website automatically
      </label>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <div>
          <span className={label}>How often</span>
          <Select className="w-full" value={f.frequency} onChange={set('frequency')} options={[{ value: 'weekly', label: 'Weekly' }, { value: 'daily', label: 'Daily' }]} />
        </div>
        {f.frequency === 'weekly' && (
          <div>
            <span className={label}>Day</span>
            <Select className="w-full" value={String(f.weekday)} onChange={set('weekday')} options={DAYS.map((d, i) => ({ value: String(i), label: d }))} />
          </div>
        )}
        <div>
          <span className={label}>Device</span>
          <Select className="w-full" value={f.strategy} onChange={set('strategy')} options={[{ value: 'mobile', label: 'Mobile' }, { value: 'desktop', label: 'Desktop' }, { value: 'both', label: 'Mobile + Desktop' }]} />
        </div>
        <div>
          <span className={label}>Alert when the score drops by</span>
          <Select className="w-full" value={String(f.drop_threshold)} onChange={set('drop_threshold')} options={[3, 5, 10, 15, 20].map((n) => ({ value: String(n), label: `${n}+ points` }))} />
        </div>
      </div>

      <div className="space-y-3 border-t border-slate-200 pt-4 dark:border-white/[0.08]">
        <label className="flex items-center gap-2 text-sm font-medium">
          <input type="checkbox" checked={f.email_alerts} onChange={(e) => set('email_alerts')(e.target.checked)} /> <Mail size={14} /> Send email alerts
        </label>
        {f.email_alerts && (
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="min-w-0">
              <span className={label}>Also send to (optional)</span>
              <input className="input w-full" type="text" inputMode="email" placeholder="team@example.com, client@example.com" value={f.alert_email} onChange={(e) => set('alert_email')(e.target.value)} maxLength={600} />
              <p className="mt-1 break-words text-xs text-slate-500">
                Alerts always go to your login email{email?.account ? ` (${email.account})` : ''}. Add up to 5 more addresses, separated by commas.
              </p>
            </div>
            <div>
              <span className={label}>When</span>
              <Select className="w-full" value={f.alert_mode} onChange={set('alert_mode')} options={[{ value: 'problems', label: 'Only when there is a problem' }, { value: 'always', label: 'After every scan (summary)' }]} />
              <p className="mt-1 text-xs text-slate-500">Problem = score drop, budget exceeded or failed scan.</p>
            </div>
          </div>
        )}
        {f.email_alerts && email && !email.configured && (
          <Notice tone="warn">Email sending is not set up on the server yet (Gmail SMTP or RESEND_API_KEY). Alerts still appear under the bell icon.</Notice>
        )}
        {f.email_alerts && email?.provider === 'resend' && (
          <Notice>Emails are sent with Resend without a verified domain, so only the Resend account’s own address receives them. Set up Gmail SMTP (see Documentation → Configuration) to email any address.</Notice>
        )}
      </div>

      <div className="grid gap-3 border-t border-slate-200 pt-4 md:grid-cols-2 dark:border-white/[0.08]">
        <Step n={1} title="Save the schedule">
          <p>
            {f.enabled ? (
              <>
                SpeedLab will scan <b>{project.name}</b> automatically – <b>{f.frequency === 'daily' ? 'every day' : `every ${DAYS[f.weekday]}`}</b> (next: {previewNext(f)})
                {f.email_alerts ? <> and email {f.alert_mode === 'always' ? 'a summary after every scan' : 'you only when there is a problem'}.</> : '.'}
              </>
            ) : (
              'Automatic scans are switched off for this project.'
            )}
          </p>
          <Button icon={Save} loading={busy === 'save'} disabled={!!busy} onClick={save}>Save settings</Button>
        </Step>
        <Step n={2} title="Test it now (optional)">
          <p>
            Runs one scan right away with these settings
            {f.email_alerts && f.alert_mode === 'always' && recipients.length > 0 && <> and sends the email to <b className="break-all">{recipients.join(', ')}</b></>}
            {f.email_alerts && f.alert_mode === 'problems' && <> – the email is sent only if a problem is found</>}. Takes about 1–2 minutes.
          </p>
          <Button variant="secondary" icon={Play} loading={busy === 'run'} disabled={!!busy} onClick={runNow}>
            {busy === 'run' ? 'Scanning… (1–2 min)' : f.email_alerts ? 'Scan now & send email' : 'Scan now'}
          </Button>
        </Step>
      </div>
      {msg && <Notice tone={msg.tone}>{msg.text}</Notice>}
      <div className="flex flex-wrap gap-2">
        {schedule && <Button size="sm" variant="ghost" icon={Trash2} disabled={!!busy} onClick={remove}>Remove automatic scan</Button>}
        <Button size="sm" variant="ghost" disabled={!!busy} onClick={onClose}>Close</Button>
      </div>
    </div>
  );
}

export function AutoScans({ projects }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [openId, setOpenId] = useState(null);
  const load = useCallback(() => api('/schedules').then((d) => { setData(d); setError(null); }).catch((e) => setError(e.message)), []);
  useEffect(() => {
    load();
  }, [load]);

  const byProject = Object.fromEntries((data?.schedules || []).map((s) => [s.project_id, s]));
  return (
    <Card>
      <CardHeader icon={CalendarClock} title="Automatic scans & email alerts" subtitle="Scan each project weekly or daily and get an email when the score drops, a budget is exceeded or a scan fails" />
      <div className="space-y-3 p-5">
        {error && <ErrorState message={error} onRetry={load} />}
        {projects === null || (!data && !error) ? (
          <Skeleton className="h-10" />
        ) : !projects.length ? (
          <p className="text-sm text-slate-500">Add a project above first – automatic scans run per project.</p>
        ) : (
          <ul className="divide-y divide-slate-100 dark:divide-slate-800">
            {projects.map((p) => {
              const s = byProject[p.id];
              const st = s?.last_status && STATUS[s.last_status];
              return (
                <li key={p.id} className="py-3">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="min-w-0">
                      <p className="truncate font-medium text-slate-900 dark:text-white">{p.name}</p>
                      <p className="text-xs text-slate-500">
                        {describe(s)}
                        {s?.enabled && s.next_run_at && <> · next: {when(s.next_run_at)}</>}
                      </p>
                      {s?.last_run_at && (
                        <p className="mt-1 flex flex-wrap items-center gap-2 text-xs text-slate-500">
                          Last run {when(s.last_run_at)} {st && <Badge tone={st[0]}>{st[1]}</Badge>}
                          {/(^|· )email:/.test(s.last_error || '') && <Badge tone="red">Email failed</Badge>}
                          {s.last_error && <span className="break-all text-rose-600 dark:text-rose-400">{s.last_error}</span>}
                        </p>
                      )}
                    </div>
                    <Button size="sm" variant={s?.enabled ? 'secondary' : 'primary'} icon={CalendarClock} onClick={() => setOpenId(openId === p.id ? null : p.id)}>
                      {s ? 'Edit' : 'Set up'}
                    </Button>
                  </div>
                  {openId === p.id && (
                    <ScheduleForm
                      key={p.id}
                      project={p}
                      schedule={s}
                      email={data?.email}
                      onSaved={() => load()}
                      onClose={() => setOpenId(null)}
                    />
                  )}
                </li>
              );
            })}
          </ul>
        )}
        <p className="text-xs text-slate-500">Automatic scans run once a day on the server (around 03:00 UTC) for every project that is due. Results are saved to Scan History.</p>
      </div>
    </Card>
  );
}

const KIND_ICON = { 'score-drop': TrendingDown, budget: AlertTriangle, error: XCircle, improved: TrendingUp, summary: Info };
const SEV_COLOR = { critical: 'text-rose-500', warn: 'text-amber-500', info: 'text-sky-500' };

export function AlertItem({ a, onOpen }) {
  const Icon = KIND_ICON[a.kind] || Info;
  const over = a.details?.over;
  const body = (
    <>
      <Icon size={16} className={cx('mt-0.5 shrink-0', a.kind === 'improved' ? 'text-emerald-500' : SEV_COLOR[a.severity])} />
      <span className="min-w-0 flex-1">
        <span className={cx('block break-words text-sm', !a.read && 'font-semibold text-slate-900 dark:text-white')}>{a.title}</span>
        {over?.length > 0 && <span className="block break-words text-xs text-slate-500">{over.map((o) => `${o.label} ${o.shown} (limit ${o.limitShown})`).join(' · ')}</span>}
        {a.details?.error && <span className="block break-words text-xs text-rose-600 dark:text-rose-400">{a.details.error}</span>}
        <span className="block text-[11px] text-slate-400">
          {when(a.created_at)}
          {a.emailed && ' · emailed'}
        </span>
      </span>
    </>
  );
  const cls = 'flex w-full items-start gap-2.5 rounded-lg px-2 py-2 text-left hover:bg-slate-50 dark:hover:bg-white/[0.04]';
  const click = () => {
    if (!a.read) api('/alerts/read', { method: 'POST', body: { ids: [a.id] } }).then(alertsChanged).catch(() => {});
    onOpen?.();
  };
  return a.scan_id ? (
    <Link to={`/history?open=${a.scan_id}`} onClick={click} className={cls}>
      {body}
    </Link>
  ) : (
    <div className={cls}>{body}</div>
  );
}

export function RecentAlerts() {
  const [alerts, setAlerts] = useState(null);
  const load = useCallback(() => api('/alerts?limit=20').then((d) => setAlerts(d.alerts)).catch(() => setAlerts([])), []);
  useEffect(() => {
    load();
    window.addEventListener('speedlab:alerts-changed', load);
    return () => window.removeEventListener('speedlab:alerts-changed', load);
  }, [load]);
  const markAll = async () => {
    await api('/alerts/read', { method: 'POST', body: {} }).catch(() => {});
    alertsChanged();
  };
  return (
    <Card>
      <CardHeader
        icon={BellRing}
        title="Recent alerts"
        subtitle="Results of automatic scans – also shown under the bell icon at the top"
        actions={alerts?.some((a) => !a.read) && <Button size="sm" variant="ghost" icon={CheckCheck} onClick={markAll}>Mark all read</Button>}
      />
      <div className="p-3">
        {alerts === null ? <Skeleton className="m-2 h-10" /> : alerts.length ? alerts.map((a) => <AlertItem key={a.id} a={a} />) : <p className="p-2 text-sm text-slate-500">No alerts yet. They appear here after the first automatic scan.</p>}
      </div>
    </Card>
  );
}
