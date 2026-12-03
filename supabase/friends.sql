-- Freunde-Modus: Profil mit Freundescode und geteiltem Status, Freundschaften in beide Richtungen
create table if not exists public.profiles (
  user_id uuid primary key references auth.users on delete cascade,
  name text not null default '',
  code text unique not null,
  status jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);
create table if not exists public.friends (
  a uuid not null references auth.users on delete cascade,
  b uuid not null references auth.users on delete cascade,
  created_at timestamptz not null default now(),
  primary key (a, b)
);
alter table public.profiles enable row level security;
alter table public.friends enable row level security;

drop policy if exists "profil lesen" on public.profiles;
drop policy if exists "eigenes profil anlegen" on public.profiles;
drop policy if exists "eigenes profil aendern" on public.profiles;
drop policy if exists "eigenes profil loeschen" on public.profiles;
drop policy if exists "freunde lesen" on public.friends;

-- sehen darf man nur sich selbst und die eigenen Freunde
create policy "profil lesen" on public.profiles for select
  using (user_id = auth.uid() or exists (select 1 from public.friends f where f.a = auth.uid() and f.b = profiles.user_id));
create policy "eigenes profil anlegen" on public.profiles for insert with check (user_id = auth.uid());
create policy "eigenes profil aendern" on public.profiles for update using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy "eigenes profil loeschen" on public.profiles for delete using (user_id = auth.uid());
create policy "freunde lesen" on public.friends for select using (a = auth.uid());

-- Freund per Code hinzufügen (legt beide Richtungen an)
create or replace function public.add_friend(c text) returns json
language plpgsql security definer set search_path = public as $$
declare other uuid; nm text;
begin
  if auth.uid() is null then raise exception 'Bitte anmelden'; end if;
  select user_id, name into other, nm from profiles where code = upper(trim(c));
  if other is null then raise exception 'Code nicht gefunden'; end if;
  if other = auth.uid() then raise exception 'Das ist dein eigener Code'; end if;
  insert into friends (a, b) values (auth.uid(), other), (other, auth.uid()) on conflict do nothing;
  return json_build_object('id', other, 'name', nm);
end $$;

-- Freund entfernen (beide Richtungen)
create or replace function public.remove_friend(other uuid) returns void
language sql security definer set search_path = public as $$
  delete from friends where (a = auth.uid() and b = other) or (a = other and b = auth.uid());
$$;

revoke all on function public.add_friend(text) from public, anon;
revoke all on function public.remove_friend(uuid) from public, anon;
grant execute on function public.add_friend(text) to authenticated;
grant execute on function public.remove_friend(uuid) to authenticated;
