-- Ejecuta esto UNA vez en Supabase > SQL Editor > New query > Run
create extension if not exists pgcrypto;

create table if not exists public.records (
  id               uuid primary key default gen_random_uuid(),
  collection       text not null,
  value            jsonb not null,
  idempotency_key  text unique,
  version          integer not null default 1,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now()
);

create index if not exists records_collection_idx on public.records (collection, created_at);

create or replace function public.records_touch() returns trigger language plpgsql as $$
begin
  new.updated_at := now();
  new.version := old.version + 1;
  return new;
end $$;

drop trigger if exists records_touch on public.records;
create trigger records_touch before update on public.records
  for each row execute function public.records_touch();

-- El programa hace el login en el navegador, así que la página necesita
-- leer/escribir con la llave pública (anon). Ver advertencia en README.md.
alter table public.records enable row level security;

drop policy if exists "tvs_anon_all" on public.records;
create policy "tvs_anon_all" on public.records
  for all to anon using (true) with check (true);

grant select, insert, update, delete on public.records to anon;
