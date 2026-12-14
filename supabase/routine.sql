-- Routine-App: einmal im Supabase SQL-Editor ausführen (gleiches Projekt wie die Stempeluhr).
create table if not exists public.routine_state (
  user_id uuid primary key references auth.users on delete cascade,
  data jsonb not null,
  updated_at timestamptz default now()
);
create table if not exists public.routine_push_subs (
  endpoint text primary key,
  user_id uuid not null references auth.users on delete cascade,
  p256dh text not null,
  auth text not null,
  created_at timestamptz default now()
);
alter table public.routine_state enable row level security;
alter table public.routine_push_subs enable row level security;

drop policy if exists "routine lesen" on public.routine_state;
drop policy if exists "routine anlegen" on public.routine_state;
drop policy if exists "routine aendern" on public.routine_state;
drop policy if exists "routine loeschen" on public.routine_state;
create policy "routine lesen" on public.routine_state for select using (user_id = auth.uid());
create policy "routine anlegen" on public.routine_state for insert with check (user_id = auth.uid());
create policy "routine aendern" on public.routine_state for update using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy "routine loeschen" on public.routine_state for delete using (user_id = auth.uid());

drop policy if exists "routine push lesen" on public.routine_push_subs;
drop policy if exists "routine push anlegen" on public.routine_push_subs;
drop policy if exists "routine push aendern" on public.routine_push_subs;
drop policy if exists "routine push loeschen" on public.routine_push_subs;
create policy "routine push lesen" on public.routine_push_subs for select using (user_id = auth.uid());
create policy "routine push anlegen" on public.routine_push_subs for insert with check (user_id = auth.uid());
create policy "routine push aendern" on public.routine_push_subs for update using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy "routine push loeschen" on public.routine_push_subs for delete using (user_id = auth.uid());

-- Zeitplan: alle 5 Minuten prüfen. DEIN_CRON_SECRET durch dasselbe Secret wie bei der Stempeluhr ersetzen.
select cron.unschedule('routine-notify') where exists (select 1 from cron.job where jobname = 'routine-notify');
select cron.schedule('routine-notify', '*/5 * * * *', $$
  select net.http_post(
    url := 'https://hjqlldlrcehavdcrsxdu.supabase.co/functions/v1/routine-notify',
    headers := '{"Content-Type": "application/json", "x-cron-secret": "DEIN_CRON_SECRET"}'::jsonb,
    body := '{}'::jsonb
  )
$$);
