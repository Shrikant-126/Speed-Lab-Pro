// Automatic scans (schedules), alerts and performance budgets.

import { Router } from 'express';
import { timingSafeEqual } from 'node:crypto';
import { getStore } from '@speedlab/shared/store';
import { BUDGET_ITEMS } from '@speedlab/shared/budget';
import { requireUser } from '../middleware/auth.js';
import { scanLimiter } from '../middleware/limits.js';
import { nextRunAt, runSchedule, runDueSchedules } from '../lib/autoScan.js';
import { emailConfigured, emailProvider, parseEmails } from '../lib/email.js';

const router = Router();
const UUID = /^[0-9a-f-]{36}$/i;
const SITE = /^[a-z0-9.-]{1,253}(:\d{1,5})?$/i;
const BUDGET_KEYS = new Set(BUDGET_ITEMS.map((i) => i.key));

const bad = (res, error) => res.status(400).json({ error });

// ---------------------------------------------------------------- cron
// Vercel Cron calls this daily with "Authorization: Bearer <CRON_SECRET>".
function cronAuthorized(req) {
  const secret = process.env.CRON_SECRET;
  if (!secret) return !process.env.VERCEL && !!req.user?.local; // local development only
  const got = Buffer.from(req.get('authorization') || '');
  const want = Buffer.from(`Bearer ${secret}`);
  return got.length === want.length && timingSafeEqual(got, want);
}

export async function cronHandler(req, res, next) {
  try {
    if (!cronAuthorized(req)) return res.status(401).json({ error: 'Unauthorized' });
    const out = await runDueSchedules();
    console.log('[auto-scan]', JSON.stringify(out));
    return res.json(out);
  } catch (err) {
    return next(err);
  }
}

// ---------------------------------------------------------------- schedules
router.get('/schedules', requireUser, async (req, res, next) => {
  try {
    res.json({ schedules: await getStore().listSchedules({ userId: req.user.id }), email: { configured: emailConfigured(), provider: emailProvider(), account: req.user.email || null } });
  } catch (err) {
    next(err);
  }
});

async function ownProject(req, res) {
  if (!UUID.test(req.params.projectId)) {
    bad(res, 'Invalid project id');
    return null;
  }
  const project = await getStore().getProjectById(req.params.projectId);
  if (!project || project.user_id !== req.user.id) {
    res.status(404).json({ error: 'Project not found' });
    return null;
  }
  return project;
}

router.put('/schedules/:projectId', requireUser, async (req, res, next) => {
  try {
    if (!(await ownProject(req, res))) return undefined;
    const b = req.body || {};
    const fields = {
      enabled: b.enabled !== false,
      frequency: b.frequency === 'daily' ? 'daily' : 'weekly',
      weekday: Number.isInteger(b.weekday) && b.weekday >= 0 && b.weekday <= 6 ? b.weekday : 1,
      strategy: ['mobile', 'desktop', 'both'].includes(b.strategy) ? b.strategy : 'mobile',
      email_alerts: !!b.email_alerts,
      alert_mode: b.alert_mode === 'always' ? 'always' : 'problems',
      drop_threshold: Math.min(Math.max(Math.round(Number(b.drop_threshold) || 5), 1), 50),
    };
    const extra = parseEmails(typeof b.alert_email === 'string' ? b.alert_email : '');
    if (extra.invalid.length) return bad(res, `Invalid email address: ${extra.invalid.slice(0, 3).join(', ')}`);
    if (extra.tooMany) return bad(res, 'Up to 5 extra email addresses');
    fields.alert_email = extra.valid.join(', ') || null;
    fields.next_run_at = fields.enabled ? nextRunAt(fields) : null;
    const row = await getStore().upsertSchedule({ userId: req.user.id, projectId: req.params.projectId, ...fields });
    return res.json(row);
  } catch (err) {
    return next(err);
  }
});

router.delete('/schedules/:projectId', requireUser, async (req, res, next) => {
  try {
    if (!UUID.test(req.params.projectId)) return bad(res, 'Invalid project id');
    await getStore().deleteSchedule(req.params.projectId, { userId: req.user.id });
    return res.status(204).end();
  } catch (err) {
    return next(err);
  }
});

// Run the automatic scan of a project right now (same checks and email as the scheduled run).
router.post('/schedules/:projectId/run', requireUser, scanLimiter, async (req, res, next) => {
  try {
    if (!(await ownProject(req, res))) return undefined;
    const store = getStore();
    const schedule = await store.getSchedule(req.params.projectId, { userId: req.user.id });
    if (!schedule) return bad(res, 'Save the automatic scan settings first');
    const out = await runSchedule(schedule);
    await store.updateSchedule(schedule.id, { last_run_at: new Date().toISOString(), last_status: out.status, last_error: out.error });
    return res.json(out);
  } catch (err) {
    return next(err);
  }
});

// ---------------------------------------------------------------- alerts
router.get('/alerts', requireUser, async (req, res, next) => {
  try {
    const alerts = await getStore().listAlerts({ userId: req.user.id, limit: Math.min(Number(req.query.limit) || 30, 100) });
    res.json({ alerts, unread: alerts.filter((a) => !a.read).length });
  } catch (err) {
    next(err);
  }
});

router.post('/alerts/read', requireUser, async (req, res, next) => {
  try {
    const ids = Array.isArray(req.body?.ids) ? req.body.ids.filter((id) => UUID.test(String(id))).slice(0, 200) : null;
    await getStore().markAlertsRead({ userId: req.user.id, ids });
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

// ---------------------------------------------------------------- budgets
router.get('/budgets', requireUser, async (req, res, next) => {
  try {
    res.json({ budgets: await getStore().listBudgets({ userId: req.user.id }) });
  } catch (err) {
    next(err);
  }
});

router.put('/budgets/:site', requireUser, async (req, res, next) => {
  try {
    const site = String(req.params.site || '').toLowerCase();
    if (!SITE.test(site)) return bad(res, 'Invalid site');
    const values = {};
    for (const [k, v] of Object.entries(req.body?.values || {})) {
      if (BUDGET_KEYS.has(k) && Number.isFinite(Number(v))) values[k] = Number(v);
    }
    const enabled = Array.isArray(req.body?.enabled) ? [...new Set(req.body.enabled.filter((k) => BUDGET_KEYS.has(k)))] : [];
    return res.json(await getStore().saveBudget({ userId: req.user.id, site, values, enabled }));
  } catch (err) {
    return next(err);
  }
});

router.delete('/budgets/:site', requireUser, async (req, res, next) => {
  try {
    const site = String(req.params.site || '').toLowerCase();
    if (!SITE.test(site)) return bad(res, 'Invalid site');
    await getStore().deleteBudget({ userId: req.user.id, site });
    return res.status(204).end();
  } catch (err) {
    return next(err);
  }
});

export default router;
