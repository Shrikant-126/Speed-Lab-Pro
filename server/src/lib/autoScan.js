// Automatic (scheduled) scans: run due schedules, compare with the previous scan,
// check the site's performance budget, store alerts and send an email summary.

import { getStore } from '@speedlab/shared/store';
import { normalizeUrl, validatePublicUrl } from '@speedlab/shared/net';
import { budgetFor, evaluateBudget, siteKeyOf } from '@speedlab/shared/budget';
import { formatMetric } from '@speedlab/shared/format';
import { rateMetric, rateScore } from '@speedlab/shared/thresholds';
import { createJob, getJob } from '../workerClient.js';
import { sendEmail, emailConfigured, parseEmails } from './email.js';

const DAY = 86_400_000;

/** Next run: 00:00 UTC of the next matching day strictly after `from` (the cron picks it up that day). */
export function nextRunAt({ frequency = 'weekly', weekday = 1 } = {}, from = new Date()) {
  const d = new Date(Date.UTC(from.getUTCFullYear(), from.getUTCMonth(), from.getUTCDate()) + DAY);
  if (frequency === 'weekly') {
    while (d.getUTCDay() !== Number(weekday)) d.setTime(d.getTime() + DAY);
  }
  return d.toISOString();
}

export function appUrl() {
  if (process.env.APP_URL) return process.env.APP_URL.replace(/\/+$/, '');
  if (process.env.VERCEL_PROJECT_PRODUCTION_URL) return `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`;
  return 'http://localhost:5173';
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function runOne({ url, strategy, userId, projectId, deadline }) {
  let job = await createJob({ url, strategy, userId, projectId });
  while (job && !['done', 'error', 'cancelled'].includes(job.status)) {
    if (Date.now() > deadline) throw Object.assign(new Error('Scan took too long'), { code: 'TIMEOUT' });
    await sleep(3000);
    job = await getJob(job.id);
  }
  if (!job) throw new Error('Scan job was lost');
  if (job.status !== 'done') throw new Error(job.error?.message || job.message || 'Scan failed');
  const report = job.report || (job.scanId ? await getStore().getScan(job.scanId, { userId }) : null);
  if (!report) throw new Error('Scan finished but the report could not be loaded');
  return { report, scanId: job.scanId };
}

/**
 * Turn one scan result into alert rows (without user/project ids).
 * prev: summary row of the previous scan (performance, lcp_ms…) or null.
 */
export function evaluateResult({ report, prev, budget, threshold = 5 }) {
  const alerts = [];
  const score = report.scores?.performance;
  const device = report.strategy === 'desktop' ? 'Desktop' : 'Mobile';
  const before = prev?.performance;
  const delta = typeof score === 'number' && typeof before === 'number' ? score - before : null;
  if (delta !== null && delta <= -threshold) {
    alerts.push({
      kind: 'score-drop',
      severity: delta <= -2 * threshold ? 'critical' : 'warn',
      title: `${device} score dropped ${before} → ${score}`,
      details: { before, after: score, delta },
    });
  }
  let over = [];
  if (budget?.custom) {
    over = evaluateBudget(report, budget).over;
    if (over.length) {
      alerts.push({
        kind: 'budget',
        severity: 'warn',
        title: `${device}: ${over.length} budget limit${over.length > 1 ? 's' : ''} exceeded`,
        details: { over: over.map((o) => ({ key: o.key, label: o.label, value: o.value, limit: o.limit, shown: o.fmt(o.value), limitShown: o.fmt(o.limit) })) },
      });
    }
  }
  if (delta !== null && delta >= threshold) {
    alerts.push({ kind: 'improved', severity: 'info', title: `${device} score improved ${before} → ${score}`, details: { before, after: score, delta } });
  }
  return { alerts, delta, over };
}

function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
}

// Rating colours (same thresholds as the dashboard): text colour + light background.
const TONE = {
  good: { fg: '#0a7f48', bg: '#e7f7ee', border: '#b7e6cb', label: 'Good' },
  'needs-improvement': { fg: '#b25e00', bg: '#fff4e0', border: '#ffd89c', label: 'Needs work' },
  poor: { fg: '#c5221f', bg: '#fdecea', border: '#f6c1bd', label: 'Poor' },
  unavailable: { fg: '#5f6b7a', bg: '#f1f3f6', border: '#dde2e8', label: '–' },
};
const PRIORITY_COLOR = { critical: '#c5221f', high: '#e8710a', medium: '#d69e00', low: '#5f6b7a' };
const FONT = "-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif";

function deltaPill(delta) {
  if (delta === null || delta === undefined) return '<span style="font-size:12px;color:#8a94a3">first automatic scan</span>';
  if (delta === 0) return '<span style="display:inline-block;padding:2px 8px;border-radius:999px;background:#f1f3f6;color:#5f6b7a;font-size:12px;font-weight:600">no change</span>';
  const up = delta > 0;
  return `<span style="display:inline-block;padding:2px 8px;border-radius:999px;background:${up ? '#e7f7ee' : '#fdecea'};color:${up ? '#0a7f48' : '#c5221f'};font-size:12px;font-weight:600">${up ? '▲ +' : '▼ '}${delta} vs last scan</span>`;
}

function metricTile(key, value) {
  const t = TONE[rateMetric(key, value)];
  return `<td width="25%" style="padding:4px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:separate;background:${t.bg};border:1px solid ${t.border};border-radius:10px">
<tr><td style="padding:10px 10px 9px;font-family:${FONT}">
<div style="font-size:11px;font-weight:700;letter-spacing:.04em;color:#5f6b7a">${key.toUpperCase()}</div>
<div style="font-size:18px;font-weight:700;color:${t.fg};margin-top:2px">${esc(typeof value === 'number' ? formatMetric(key, value) : '–')}</div>
<div style="font-size:11px;color:${t.fg};margin-top:1px">${t.label}</div>
</td></tr></table></td>`;
}

function deviceCard(r, base) {
  const device = r.strategy === 'desktop' ? 'Desktop' : 'Mobile';
  if (r.error) {
    return `<tr><td style="padding:8px 24px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border:1px solid #f6c1bd;border-radius:12px;background:#fdecea">
<tr><td style="padding:16px;font-family:${FONT};color:#c5221f"><b>${device}: scan failed</b><br><span style="font-size:13px">${esc(r.error)}</span></td></tr></table></td></tr>`;
  }
  const score = r.report.scores?.performance;
  const t = TONE[rateScore(score)];
  const lab = r.report.lab || {};
  const metrics = ['fcp', 'lcp', 'tbt', 'cls'].map((k) => metricTile(k, lab[k]?.value)).join('');
  const over = r.over?.length
    ? `<tr><td style="padding:12px 16px 0;font-family:${FONT}">
<div style="font-size:13px;font-weight:700;color:#b25e00;margin-bottom:4px">Over budget</div>
${r.over.map((o) => `<div style="font-size:13px;color:#3c4654;padding:2px 0">• ${esc(o.label)}: <b style="color:#c5221f">${esc(o.fmt(o.value))}</b> <span style="color:#8a94a3">(limit ${esc(o.fmt(o.limit))})</span></div>`).join('')}
</td></tr>`
    : '';
  const issues = (r.report.issues || []).slice(0, 3);
  const top = issues.length
    ? `<tr><td style="padding:12px 16px 0;font-family:${FONT}">
<div style="font-size:13px;font-weight:700;color:#1f2733;margin-bottom:4px">Top issues</div>
${issues.map((i) => `<div style="font-size:13px;color:#3c4654;padding:3px 0"><span style="display:inline-block;width:8px;height:8px;border-radius:50%;background:${PRIORITY_COLOR[i.priority] || '#8a94a3'};margin-right:6px"></span>${esc(i.title)}</div>`).join('')}
</td></tr>`
    : '';
  const link = r.scanId
    ? `<tr><td style="padding:14px 16px 16px"><a href="${base}/history?open=${encodeURIComponent(r.scanId)}" style="display:inline-block;background:#4f46e5;color:#ffffff;text-decoration:none;font-family:${FONT};font-size:13px;font-weight:600;padding:9px 16px;border-radius:8px">Open the full ${device.toLowerCase()} report →</a></td></tr>`
    : '<tr><td style="padding:8px"></td></tr>';
  return `<tr><td style="padding:8px 24px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border:1px solid #e3e7ee;border-radius:12px;background:#ffffff">
<tr><td style="padding:16px 16px 8px">
<table role="presentation" cellpadding="0" cellspacing="0"><tr>
<td width="64" height="64" align="center" valign="middle" style="width:64px;height:64px;border-radius:50%;border:4px solid ${t.fg};background:${t.bg};font-family:${FONT};font-size:24px;font-weight:800;color:${t.fg}">${score ?? '–'}</td>
<td style="padding-left:14px;font-family:${FONT}">
<div style="font-size:12px;font-weight:700;letter-spacing:.05em;color:#8a94a3;text-transform:uppercase">${device}</div>
<div style="font-size:17px;font-weight:700;color:#1f2733;margin:2px 0 4px">Performance <span style="color:${t.fg}">${t.label === '–' ? '' : t.label}</span></div>
${deltaPill(r.delta)}
</td></tr></table>
</td></tr>
<tr><td style="padding:4px 12px 0"><table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>${metrics}</tr></table></td></tr>
${over}${top}${link}
</table></td></tr>`;
}

export function buildEmail({ siteUrl, projectName, results }) {
  const base = appUrl();
  const problems = results.some((r) => r.error || r.alerts.some((a) => a.severity !== 'info'));
  const subject = `${problems ? '⚠️ ' : ''}SpeedLab: ${projectName || siteUrl} – ${results
    .map((r) => `${r.strategy} ${r.error ? 'failed' : r.report?.scores?.performance ?? '–'}`)
    .join(', ')}`;
  const notes = results.flatMap((r) => (r.error ? [{ severity: 'critical', title: `${r.strategy === 'desktop' ? 'Desktop' : 'Mobile'} scan failed` }] : r.alerts));
  const bad = notes.filter((a) => a.severity !== 'info');
  const banner = bad.length
    ? { bg: '#fff4e0', border: '#ffd89c', fg: '#8a4b00', icon: '⚠️', head: 'Needs your attention', items: bad.map((a) => a.title) }
    : { bg: '#e7f7ee', border: '#b7e6cb', fg: '#0a6b3d', icon: '✅', head: 'All good – no new problems', items: notes.map((a) => a.title) };
  const date = new Date().toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });

  const html = `<!DOCTYPE html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(subject)}</title></head>
<body style="margin:0;padding:0;background:#f2f4f8">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f2f4f8"><tr><td align="center" style="padding:24px 12px">
<table role="presentation" width="600" cellpadding="0" cellspacing="0" style="width:100%;max-width:600px;background:#ffffff;border-radius:16px;overflow:hidden;border:1px solid #e3e7ee">
<tr><td style="background:#0b1020;background-image:linear-gradient(135deg,#0b1020,#1e1b4b);padding:18px 24px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>
<td width="44" valign="middle"><img src="${base}/icons/icon-192.png" width="40" height="40" alt="SpeedLab Pro" style="display:block;border-radius:10px;border:0"></td>
<td valign="middle" style="padding-left:12px;font-family:${FONT}"><div style="font-size:18px;font-weight:800;color:#ffffff">SpeedLab Pro</div><div style="font-size:12px;color:#a5b4fc">Automatic scan report</div></td>
<td align="right" valign="middle" style="font-family:${FONT};font-size:12px;color:#c7d2fe">${esc(date)}</td>
</tr></table></td></tr>
<tr><td style="padding:20px 24px 8px;font-family:${FONT}">
<div style="font-size:20px;font-weight:800;color:#1f2733">${esc(projectName || siteUrl)}</div>
<a href="${esc(siteUrl)}" style="font-size:13px;color:#4f46e5;text-decoration:none">${esc(siteUrl)}</a>
</td></tr>
${banner.items.length || bad.length ? `<tr><td style="padding:8px 24px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${banner.bg};border:1px solid ${banner.border};border-radius:12px">
<tr><td style="padding:12px 16px;font-family:${FONT};color:${banner.fg}"><div style="font-size:14px;font-weight:700">${banner.icon} ${banner.head}</div>
${banner.items.map((x) => `<div style="font-size:13px;padding-top:3px">• ${esc(x)}</div>`).join('')}</td></tr></table></td></tr>` : ''}
${results.map((r) => deviceCard(r, base)).join('\n')}
<tr><td style="padding:12px 24px 4px;font-family:${FONT};font-size:12px;color:#5f6b7a">
<span style="color:#0a7f48">●</span> Good &nbsp; <span style="color:#b25e00">●</span> Needs work &nbsp; <span style="color:#c5221f">●</span> Poor – Google’s Core Web Vitals thresholds
</td></tr>
<tr><td style="padding:16px 24px 22px;font-family:${FONT};font-size:12px;color:#8a94a3;border-top:1px solid #eef1f5">
You get this email because automatic scans with email alerts are on for this project.<br>
<a href="${base}/projects" style="color:#4f46e5;text-decoration:none">Change schedule or email settings</a> · SpeedLab Pro
</td></tr>
</table></td></tr></table></body></html>`;
  const text = results
    .map((r) => (r.error ? `${r.strategy}: scan failed – ${r.error}` : `${r.strategy}: score ${r.report.scores?.performance ?? '–'}${r.delta ? ` (${r.delta > 0 ? '+' : ''}${r.delta})` : ''}`))
    .join('\n');
  return { subject, html, text: `SpeedLab Pro – automatic scan of ${siteUrl}\n\n${text}\n\n${base}/projects`, problems };
}

/** Run one schedule now. Returns { status, results, alerts, emailed }. Never throws for scan errors. */
export async function runSchedule(schedule, { deadline = Date.now() + 250_000 } = {}) {
  const store = getStore();
  const userId = schedule.user_id;
  const project = await store.getProjectById(schedule.project_id);
  if (!project || project.user_id !== userId) throw Object.assign(new Error('Project not found'), { status: 404 });

  const strategies = schedule.strategy === 'both' ? ['mobile', 'desktop'] : [schedule.strategy || 'mobile'];
  const threshold = Number(schedule.drop_threshold) || 5;
  let budgets = {};
  try {
    for (const b of await store.listBudgets({ userId })) budgets[b.site] = b;
  } catch {
    budgets = {};
  }

  let safe = null;
  let urlError = null;
  try {
    safe = await validatePublicUrl(normalizeUrl(project.url));
  } catch (err) {
    urlError = err.message;
  }

  const results = await Promise.all(
    strategies.map(async (strategy) => {
      if (!safe) return { strategy, error: urlError || 'Invalid URL', alerts: [] };
      let prev = null;
      try {
        const host = new URL(safe).host.replace(/^www\./, '');
        prev = (await store.listScans({ userId, url: host, strategy, limit: 1 })).rows[0] || null;
      } catch {
        prev = null;
      }
      try {
        const { report, scanId } = await runOne({ url: safe, strategy, userId, projectId: project.id, deadline });
        const budget = budgetFor(budgets, siteKeyOf(report));
        const ev = evaluateResult({ report, prev, budget, threshold });
        return { strategy, report, scanId, ...ev };
      } catch (err) {
        return { strategy, error: err.message || 'Scan failed', alerts: [] };
      }
    }),
  );

  // Store alerts
  const created = [];
  const add = async (row, scanId = null) => {
    try {
      created.push(await store.createAlert({ user_id: userId, project_id: project.id, scan_id: scanId, ...row }));
    } catch (err) {
      console.error('[auto-scan] alert', err.message);
    }
  };
  for (const r of results) {
    if (r.error) await add({ kind: 'error', severity: 'critical', title: `${r.strategy === 'desktop' ? 'Desktop' : 'Mobile'} scan of ${project.name} failed`, details: { error: r.error } });
    for (const a of r.alerts) await add({ ...a, title: `${project.name}: ${a.title}` }, r.scanId);
  }
  const ok = results.filter((r) => !r.error);
  if (!created.length && ok.length) {
    await add(
      {
        kind: 'summary',
        severity: 'info',
        title: `${project.name}: automatic scan done – ${ok.map((r) => `${r.strategy} ${r.report.scores?.performance ?? '–'}`).join(', ')}`,
        details: { scores: Object.fromEntries(ok.map((r) => [r.strategy, r.report.scores?.performance ?? null])) },
      },
      ok[0].scanId,
    );
  }

  const email = buildEmail({ siteUrl: project.url, projectName: project.name, results });
  const status = results.every((r) => r.error) ? 'error' : email.problems ? 'problems' : 'ok';

  // Email: always the login (account) email, plus every address in "Also send to".
  let emailedTo = [];
  const failed = [];
  let emailError = null;
  if (schedule.email_alerts && (schedule.alert_mode === 'always' || email.problems)) {
    const account = await store.getUserEmail(userId);
    const recipients = [...new Set([account, ...parseEmails(schedule.alert_email).valid].filter(Boolean).map((e) => e.toLowerCase()))];
    if (!emailConfigured()) emailError = 'Email is not configured on the server (SMTP or RESEND_API_KEY).';
    else if (!recipients.length) emailError = 'No email address for this account.';
    else {
      // One email per recipient so one rejected address never blocks the others.
      for (const to of recipients) {
        try {
          await sendEmail({ to, subject: email.subject, html: email.html, text: email.text });
          emailedTo.push(to);
        } catch (err) {
          failed.push(`${to}: ${err.message}`);
        }
      }
      if (failed.length) emailError = failed.join(' · ');
      if (emailedTo.length) await Promise.all(created.map((a) => store.updateAlert(a.id, { emailed: true }).catch(() => {})));
    }
  }
  const emailed = emailedTo.length > 0;

  const errors = [...results.filter((r) => r.error).map((r) => `${r.strategy}: ${r.error}`), emailError && `email: ${emailError}`].filter(Boolean);
  return {
    status,
    emailed,
    emailedTo,
    emailError,
    error: errors.join(' · ') || null,
    alerts: created,
    results: results.map((r) => ({ strategy: r.strategy, scanId: r.scanId || null, score: r.report?.scores?.performance ?? null, delta: r.delta ?? null, error: r.error || null })),
  };
}

/** Cron entry: run every due schedule while time allows. */
export async function runDueSchedules({ budgetMs = 240_000 } = {}) {
  const store = getStore();
  const started = Date.now();
  const due = await store.dueSchedules({ now: new Date().toISOString(), limit: 20 });
  const done = [];
  for (const s of due) {
    if (Date.now() - started > budgetMs - 60_000) break; // leave room for one more scan
    // Claim first so an overlapping run never scans the same project twice.
    await store.updateSchedule(s.id, { next_run_at: nextRunAt(s) });
    try {
      const r = await runSchedule(s, { deadline: started + budgetMs });
      await store.updateSchedule(s.id, { last_run_at: new Date().toISOString(), last_status: r.status, last_error: r.error });
      done.push({ id: s.id, status: r.status, emailed: r.emailed });
    } catch (err) {
      await store.updateSchedule(s.id, { last_run_at: new Date().toISOString(), last_status: 'error', last_error: err.message }).catch(() => {});
      done.push({ id: s.id, status: 'error' });
    }
  }
  return { due: due.length, ran: done.length, results: done };
}
