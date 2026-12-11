-- SpeedLab Pro – automatic scans, performance budgets and alerts.
-- Run once in the Supabase SQL editor (safe to run again).

-- Automatic (scheduled) scans: one schedule per project.
create table if not exists public.scan_schedules (
  id uuid primary key default gen_random_uuid(),
  user_id text not null,
  project_id uuid not null unique references public.projects (id) on delete cascade,
  enabled boolean not null default true,
  frequency text not null default 'weekly' check (frequency in ('daily', 'weekly')),
  weekday smallint not null default 1 check (weekday between 0 and 6), -- 0 = Sunday
  strategy text not null default 'both' check (strategy in ('mobile', 'desktop', 'both')),
  email_alerts boolean not null default true,
  alert_email text,
  alert_mode text not null default 'problems' check (alert_mode in ('problems', 'always')),
  drop_threshold smallint not null default 5 check (drop_threshold between 1 and 50),
  next_run_at timestamptz,
  last_run_at timestamptz,
  last_status text,
  last_error text,
  created_at timestamptz not null default now()
);
create index if not exists scan_schedules_due_idx on public.scan_schedules (enabled, next_run_at);
create index if not exists scan_schedules_user_idx on public.scan_schedules (user_id);

-- Performance budgets per website (host without www).
create table if not exists public.budgets (
  user_id text not null,
  site text not null,
  "values" jsonb not null,
  enabled jsonb not null,
  updated_at timestamptz not null default now(),
  primary key (user_id, site)
);

-- Alerts created by automatic scans (score drops, broken budgets, failed scans, summaries).
create table if not exists public.alerts (
  id uuid primary key default gen_random_uuid(),
  user_id text not null,
  project_id uuid references public.projects (id) on delete cascade,
  scan_id uuid references public.scans (id) on delete set null,
  kind text not null check (kind in ('score-drop', 'budget', 'error', 'summary', 'improved')),
  severity text not null default 'warn' check (severity in ('info', 'warn', 'critical')),
  title text not null,
  details jsonb,
  read boolean not null default false,
  emailed boolean not null default false,
  created_at timestamptz not null default now()
);
create index if not exists alerts_user_idx on public.alerts (user_id, created_at desc);

alter table public.scan_schedules enable row level security;
alter table public.budgets enable row level security;
alter table public.alerts enable row level security;

drop policy if exists "own schedules" on public.scan_schedules;
create policy "own schedules" on public.scan_schedules for all using (auth.uid()::text = user_id) with check (auth.uid()::text = user_id);
drop policy if exists "own budgets" on public.budgets;
create policy "own budgets" on public.budgets for all using (auth.uid()::text = user_id) with check (auth.uid()::text = user_id);
drop policy if exists "own alerts" on public.alerts;
create policy "own alerts" on public.alerts for all using (auth.uid()::text = user_id) with check (auth.uid()::text = user_id);
