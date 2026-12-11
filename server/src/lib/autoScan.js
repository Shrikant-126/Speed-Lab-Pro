// Automatic (scheduled) scans: run due schedules, compare with the previous scan,
// check the site's performance budget, store alerts and send an email summary.

import { getStore } from '@speedlab/shared/store';
import { normalizeUrl, validatePublicUrl } from '@speedlab/shared/net';
import { budgetFor, evaluateBudget, siteKeyOf } from '@speedlab/shared/budget';
import { formatMetric } from '@speedlab/shared/format';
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

function scoreColor(v) {
  return v >= 90 ? '#0c9d58' : v >= 50 ? '#e67700' : '#d93025';
}

export function buildEmail({ siteUrl, projectName, results }) {
  const base = appUrl();
  const problems = results.some((r) => r.error || r.alerts.some((a) => a.severity !== 'info'));
  const subject = `${problems ? '⚠️ ' : ''}SpeedLab: ${projectName || siteUrl} – ${results
    .map((r) => `${r.strategy} ${r.error ? 'failed' : r.report?.scores?.performance ?? '–'}`)
    .join(', ')}`;
  const blocks = results.map((r) => {
    const device = r.strategy === 'desktop' ? 'Desktop' : 'Mobile';
    if (r.error) return `<h3 style="margin:20px 0 6px">${device}</h3><p style="color:#d93025">Scan failed: ${esc(r.error)}</p>`;
    const s = r.report.scores?.performance;
    const lab = r.report.lab || {};
    const delta = r.delta === null || r.delta === undefined ? '' : ` <span style="font-size:13px;color:${r.delta < 0 ? '#d93025' : '#0c9d58'}">(${r.delta > 0 ? '+' : ''}${r.delta} vs last scan)</span>`;
    const metrics = ['lcp', 'fcp', 'tbt', 'cls']
      .filter((k) => typeof lab[k]?.value === 'number')
      .map((k) => `<td style="padding:4px 14px 4px 0"><div style="font-size:11px;color:#666">${k.toUpperCase()}</div><b>${esc(formatMetric(k, lab[k].value))}</b></td>`)
      .join('');
    const over = r.over?.length
      ? `<p style="margin:8px 0 2px"><b>Over budget:</b></p><ul style="margin:0;padding-left:18px">${r.over.map((o) => `<li>${esc(o.label)}: ${esc(o.fmt(o.value))} (limit ${esc(o.fmt(o.limit))})</li>`).join('')}</ul>`
      : '';
    const issues = (r.report.issues || []).slice(0, 3);
    const top = issues.length
      ? `<p style="margin:8px 0 2px"><b>Top issues:</b></p><ul style="margin:0;padding-left:18px">${issues.map((i) => `<li>${esc(i.title)}</li>`).join('')}</ul>`
      : '';
    const link = r.scanId ? `<p style="margin:10px 0 0"><a href="${base}/history?open=${encodeURIComponent(r.scanId)}">Open the full report →</a></p>` : '';
    return `<h3 style="margin:20px 0 6px">${device}</h3>
<p style="margin:0;font-size:28px;font-weight:700;color:${scoreColor(s)}">${s ?? '–'}${delta}</p>
<table style="border-collapse:collapse;margin-top:6px"><tr>${metrics}</tr></table>${over}${top}${link}`;
  });
  const html = `<div style="font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;max-width:560px;margin:auto;color:#1a1a1a">
<h2 style="margin:0 0 4px">SpeedLab Pro – automatic scan</h2>
<p style="margin:0;color:#555">${esc(projectName ? `${projectName} · ` : '')}<a href="${esc(siteUrl)}">${esc(siteUrl)}</a></p>
${blocks.join('\n')}
<hr style="margin:24px 0;border:none;border-top:1px solid #ddd">
<p style="font-size:12px;color:#777">You get this email because automatic scans with email alerts are on for this project. Change it in SpeedLab Pro → Projects: <a href="${base}/projects">${base}/projects</a></p>
</div>`;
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
