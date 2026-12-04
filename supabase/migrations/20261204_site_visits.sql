-- SpeedLab Pro: app usage counters (users / visitors / visits shown in the header).
-- Run once in Supabase → SQL Editor → New query → paste → Run. Safe to run again.

create table if not exists public.site_visits (
  id bigint generated always as identity primary key,
  visitor_id text not null,          -- random id generated in the browser (no personal data)
  user_id text,                      -- signed-in user id, if any
  path text,
  created_at timestamptz not null default now()
);
create index if not exists site_visits_created_idx on public.site_visits (created_at desc);
create index if not exists site_visits_visitor_idx on public.site_visits (visitor_id);

-- Only the API (service role) reads/writes this table.
alter table public.site_visits enable row level security;

create or replace function public.speedlab_site_stats()
returns json
language sql
stable
security definer
set search_path = public
as $$
  select json_build_object(
    'hits',           (select count(*) from public.site_visits),
    'visitors',       (select count(distinct visitor_id) from public.site_visits),
    'hits_today',     (select count(*) from public.site_visits where created_at >= date_trunc('day', now())),
    'visitors_today', (select count(distinct visitor_id) from public.site_visits where created_at >= date_trunc('day', now()))
  );
$$;

revoke all on function public.speedlab_site_stats() from public, anon, authenticated;
grant execute on function public.speedlab_site_stats() to service_role;
