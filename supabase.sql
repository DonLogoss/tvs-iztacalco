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

-- Seguridad: solo usuarios con sesión (Supabase Auth) y con rol asignado
-- pueden leer o escribir. La llave pública sola ya no da acceso.
-- (Mismo contenido que seguridad.sql.)
alter table public.records enable row level security;

drop policy if exists "tvs_anon_all" on public.records;
revoke all on public.records from anon;

drop policy if exists "tvs_usuarios_con_rol" on public.records;
create policy "tvs_usuarios_con_rol" on public.records
  for all to authenticated
  using (((select auth.jwt()) -> 'app_metadata' ->> 'rol') is not null)
  with check (((select auth.jwt()) -> 'app_metadata' ->> 'rol') is not null);
grant select, insert, update, delete on public.records to authenticated;

drop policy if exists "tvs_auditoria_sin_editar" on public.records;
create policy "tvs_auditoria_sin_editar" on public.records
  as restrictive for update to authenticated
  using (collection <> 'auditoria') with check (collection <> 'auditoria');

drop policy if exists "tvs_auditoria_sin_borrar" on public.records;
create policy "tvs_auditoria_sin_borrar" on public.records
  as restrictive for delete to authenticated
  using (collection <> 'auditoria');

drop policy if exists "tvs_sin_usuarios_viejos" on public.records;
create policy "tvs_sin_usuarios_viejos" on public.records
  as restrictive for all to authenticated
  using (collection <> 'usuarios') with check (collection <> 'usuarios');

-- Lista de usuarios y roles (solo lectura) para la sección "Usuarios y Roles".
-- Devuelve nombre, correo, rol y último acceso; nunca contraseñas.
-- Solo responde a usuarios con sesión y rol asignado.
create or replace function public.tvs_usuarios()
returns table (id uuid, email text, nombre text, rol text, estado text,
               ultimo_acceso timestamptz, creado timestamptz)
language sql
stable
security definer
set search_path = ''
as $$
  select u.id,
         u.email::text,
         coalesce(u.raw_app_meta_data ->> 'nombre', split_part(u.email::text, '@', 1)),
         u.raw_app_meta_data ->> 'rol',
         case when u.banned_until is not null and u.banned_until > now() then 'Inactivo' else 'Activo' end,
         u.last_sign_in_at,
         u.created_at
  from auth.users u
  where u.deleted_at is null
    and u.raw_app_meta_data ->> 'rol' is not null
    and ((select auth.jwt()) -> 'app_metadata' ->> 'rol') is not null
  order by u.created_at;
$$;
revoke all on function public.tvs_usuarios() from public, anon;
grant execute on function public.tvs_usuarios() to authenticated;
