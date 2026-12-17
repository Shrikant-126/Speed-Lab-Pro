// Supabase (PostgreSQL) store. Uses the service-role key on the server only and always
// filters by user_id explicitly (RLS policies in supabase/schema.sql also enforce this
// for any client-side access).

import { createClient } from '@supabase/supabase-js';
import { summarize } from './index.js';

export function createSupabaseStore(url, serviceKey) {
  const db = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
  const check = ({ data, error }) => {
    if (error) {
      // Tables added later (automatic scans, budgets, alerts) need a one-time SQL migration.
      if (/does not exist|schema cache|Could not find the table/i.test(error.message)) {
        const err = new Error('The database needs an update: run supabase/migrations/2026-12-11_auto_scan_alerts.sql in the Supabase SQL editor.');
        err.status = 503;
        err.code = 'DB_MIGRATION_NEEDED';
        err.expose = true;
        throw err;
      }
      const err = new Error(`Database error: ${error.message}`);
      err.status = 500;
      throw err;
    }
    return data;
  };

  return {
    kind: 'supabase',
    client: db,

    async saveScan(report, { userId, projectId = null }) {
      const row = check(
        await db
          .from('scans')
          .insert({ user_id: userId, project_id: projectId, ...summarize(report), report })
          .select('id')
          .single(),
      );
      return row.id;
    },

    async listScans({ userId, url, strategy, projectId, limit = 50, offset = 0 }) {
      let q = db
        .from('scans')
        .select('id,user_id,project_id,created_at,url,final_url,strategy,performance,accessibility,best_practices,seo,lcp_ms,fcp_ms,cls,tbt_ms,ttfb_ms,total_bytes,issue_count,platform', { count: 'exact' })
        .eq('user_id', userId)
        .order('created_at', { ascending: false })
        .range(offset, offset + limit - 1);
      if (url) q = q.ilike('final_url', `%${url.replace(/[%_]/g, '')}%`);
      if (strategy) q = q.eq('strategy', strategy);
      if (projectId) q = q.eq('project_id', projectId);
      const { data, error, count } = await q;
      if (error) throw Object.assign(new Error(error.message), { status: 500 });
      return { rows: data, total: count ?? data.length };
    },

    /**
     * Auto-cleanup: keep only the newest `keep` scans of one page + device for a user. Scans used by a
     * saved PDF report are never deleted (that would delete the report too). Returns the number removed.
     */
    async pruneScans({ userId, finalUrl, strategy, keep = 50 }) {
      if (!finalUrl || !(keep > 0)) return 0;
      const old = check(
        await db
          .from('scans')
          .select('id')
          .eq('user_id', userId)
          .eq('final_url', finalUrl)
          .eq('strategy', strategy)
          .order('created_at', { ascending: false })
          .range(keep, keep + 199), // at most 200 per run; every new scan runs this again
      ).map((r) => r.id);
      if (!old.length) return 0;
      const used = new Set();
      for (let i = 0; i < old.length; i += 100) {
        const part = old.slice(i, i + 100);
        for (const col of ['scan_id', 'compare_scan_id']) {
          check(await db.from('reports').select(col).eq('user_id', userId).in(col, part)).forEach((r) => used.add(r[col]));
        }
      }
      const ids = old.filter((id) => !used.has(id));
      for (let i = 0; i < ids.length; i += 100) {
        check(await db.from('scans').delete().eq('user_id', userId).in('id', ids.slice(i, i + 100)));
      }
      return ids.length;
    },

    async getScan(id, { userId }) {
      const { data, error } = await db.from('scans').select('id,report').eq('id', id).eq('user_id', userId).maybeSingle();
      if (error) throw Object.assign(new Error(error.message), { status: 500 });
      return data ? { ...data.report, id: data.id } : null;
    },

    async deleteScan(id, { userId }) {
      const data = check(await db.from('scans').delete().eq('id', id).eq('user_id', userId).select('id'));
      return data.length > 0;
    },

    async listProjects({ userId }) {
      return check(await db.from('projects').select('*').eq('user_id', userId).order('created_at', { ascending: false }));
    },
    async createProject({ userId, name, url }) {
      return check(await db.from('projects').insert({ user_id: userId, name, url }).select('*').single());
    },
    async deleteProject(id, { userId }) {
      const data = check(await db.from('projects').delete().eq('id', id).eq('user_id', userId).select('id'));
      return data.length > 0;
    },

    async saveReportMeta({ userId, scanId, compareScanId, title }) {
      return check(await db.from('reports').insert({ user_id: userId, scan_id: scanId, compare_scan_id: compareScanId || null, title }).select('*').single());
    },
    async listReports({ userId }) {
      return check(await db.from('reports').select('*').eq('user_id', userId).order('created_at', { ascending: false }).limit(200));
    },
    async deleteReport(id, { userId }) {
      const data = check(await db.from('reports').delete().eq('id', id).eq('user_id', userId).select('id'));
      return data.length > 0;
    },

    async saveRecommendation({ userId, scanId, issue }) {
      return check(
        await db
          .from('saved_recommendations')
          .insert({ user_id: userId, scan_id: scanId || null, issue_type: issue.type, title: issue.title, priority: issue.priority, issue, status: 'open' })
          .select('*')
          .single(),
      );
    },
    async listRecommendations({ userId }) {
      return check(await db.from('saved_recommendations').select('*').eq('user_id', userId).order('created_at', { ascending: false }));
    },
    async updateRecommendation(id, { userId, status }) {
      return check(await db.from('saved_recommendations').update({ status }).eq('id', id).eq('user_id', userId).select('*').maybeSingle());
    },
    async deleteRecommendation(id, { userId }) {
      const data = check(await db.from('saved_recommendations').delete().eq('id', id).eq('user_id', userId).select('id'));
      return data.length > 0;
    },

    // ---- Automatic scans
    async getProjectById(id) {
      return check(await db.from('projects').select('*').eq('id', id).maybeSingle());
    },
    async listSchedules({ userId }) {
      return check(await db.from('scan_schedules').select('*').eq('user_id', userId));
    },
    async getSchedule(projectId, { userId }) {
      return check(await db.from('scan_schedules').select('*').eq('project_id', projectId).eq('user_id', userId).maybeSingle());
    },
    async upsertSchedule({ userId, projectId, ...fields }) {
      return check(await db.from('scan_schedules').upsert({ user_id: userId, project_id: projectId, ...fields }, { onConflict: 'project_id' }).select('*').single());
    },
    async deleteSchedule(projectId, { userId }) {
      const data = check(await db.from('scan_schedules').delete().eq('project_id', projectId).eq('user_id', userId).select('id'));
      return data.length > 0;
    },
    async dueSchedules({ now, limit = 10 }) {
      return check(await db.from('scan_schedules').select('*').eq('enabled', true).lte('next_run_at', now).order('next_run_at', { ascending: true }).limit(limit));
    },
    async updateSchedule(id, fields) {
      return check(await db.from('scan_schedules').update(fields).eq('id', id).select('*').maybeSingle());
    },

    // ---- Budgets
    async listBudgets({ userId }) {
      return check(await db.from('budgets').select('site,values,enabled,updated_at').eq('user_id', userId));
    },
    async saveBudget({ userId, site, values, enabled }) {
      return check(await db.from('budgets').upsert({ user_id: userId, site, values, enabled, updated_at: new Date().toISOString() }, { onConflict: 'user_id,site' }).select('site,values,enabled,updated_at').single());
    },
    async deleteBudget({ userId, site }) {
      check(await db.from('budgets').delete().eq('user_id', userId).eq('site', site));
      return true;
    },

    // ---- Alerts
    async createAlert(row) {
      return check(await db.from('alerts').insert(row).select('*').single());
    },
    async updateAlert(id, fields) {
      return check(await db.from('alerts').update(fields).eq('id', id).select('*').maybeSingle());
    },
    async listAlerts({ userId, limit = 50 }) {
      return check(await db.from('alerts').select('*').eq('user_id', userId).order('created_at', { ascending: false }).limit(limit));
    },
    async markAlertsRead({ userId, ids }) {
      let q = db.from('alerts').update({ read: true }).eq('user_id', userId).eq('read', false);
      if (ids?.length) q = q.in('id', ids);
      check(await q.select('id'));
      return true;
    },

    async getUserEmail(userId) {
      try {
        const { data } = await db.auth.admin.getUserById(userId);
        return data?.user?.email || null;
      } catch {
        return null;
      }
    },
  };
}
