// App usage counters shown in the header: registered users, unique visitors and visits.
// A visit = one browser session opening the app. Only a random visitor id (generated in the
// browser) and the signed-in user id are stored – no IP address, no personal data.
import { Router } from 'express';
import { getStore } from '@speedlab/shared/store';
import { requireUser } from '../middleware/auth.js';

const router = Router();
const VISITOR = /^[a-z0-9-]{8,64}$/i;
let cached = null; // { at, body }

router.post('/stats/hit', async (req, res) => {
  const visitorId = String(req.body?.visitorId || '');
  if (!VISITOR.test(visitorId)) return res.status(400).json({ ok: false });
  const db = getStore().client;
  if (!db) return res.json({ ok: false, tracking: false });
  const { error } = await db.from('site_visits').insert({
    visitor_id: visitorId,
    user_id: req.user && !req.user.local ? req.user.id : null,
    path: String(req.body?.path || '/').slice(0, 200),
  });
  if (!error) cached = null;
  return res.json({ ok: !error, tracking: !error });
});

router.get('/stats', requireUser, async (_req, res, next) => {
  try {
    if (cached && Date.now() - cached.at < 60_000) return res.json(cached.body);
    const db = getStore().client;
    const body = { users: null, visitors: null, visits: null, visitorsToday: null, visitsToday: null, tracking: false };
    if (!db) {
      body.users = 1; // local single-user mode
      return res.json(body);
    }
    const [usersRes, statsRes] = await Promise.all([
      db.auth.admin.listUsers({ page: 1, perPage: 1 }).catch((e) => ({ error: e })),
      db.rpc('speedlab_site_stats').then((r) => r, (e) => ({ error: e })),
    ]);
    if (!usersRes.error) body.users = usersRes.data?.total ?? usersRes.data?.users?.length ?? null;
    if (!statsRes.error && statsRes.data) {
      const st = statsRes.data;
      Object.assign(body, { visitors: st.visitors, visits: st.hits, visitorsToday: st.visitors_today, visitsToday: st.hits_today, tracking: true });
    }
    cached = { at: Date.now(), body };
    return res.json(body);
  } catch (err) {
    return next(err);
  }
});

export default router;
