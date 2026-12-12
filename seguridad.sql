-- ============================================================
--  Seguridad TVS Iztacalco: cerrar la tabla "records"
--
--  Ejecutar en Supabase > SQL Editor > New query > Run
--  SOLO DESPUÉS de subir la página nueva a GitHub y comprobar que
--  se puede entrar con correo y contraseña. Antes de eso, la página
--  vieja deja de funcionar.
-- ============================================================

alter table public.records enable row level security;

-- 1) Quitar el acceso con la llave pública (personas sin sesión)
drop policy if exists "tvs_anon_all" on public.records;
revoke all on public.records from anon;

-- 2) Solo usuarios con sesión y con rol asignado (app_metadata.rol)
drop policy if exists "tvs_usuarios_con_rol" on public.records;
create policy "tvs_usuarios_con_rol" on public.records
  for all to authenticated
  using (((select auth.jwt()) -> 'app_metadata' ->> 'rol') is not null)
  with check (((select auth.jwt()) -> 'app_metadata' ->> 'rol') is not null);
grant select, insert, update, delete on public.records to authenticated;

-- 3) La auditoría solo se puede agregar: nadie la edita ni la borra
drop policy if exists "tvs_auditoria_sin_editar" on public.records;
create policy "tvs_auditoria_sin_editar" on public.records
  as restrictive for update to authenticated
  using (collection <> 'auditoria') with check (collection <> 'auditoria');

drop policy if exists "tvs_auditoria_sin_borrar" on public.records;
create policy "tvs_auditoria_sin_borrar" on public.records
  as restrictive for delete to authenticated
  using (collection <> 'auditoria');

-- 4) La colección vieja "usuarios" (con contraseñas) ya no se usa
drop policy if exists "tvs_sin_usuarios_viejos" on public.records;
create policy "tvs_sin_usuarios_viejos" on public.records
  as restrictive for all to authenticated
  using (collection <> 'usuarios') with check (collection <> 'usuarios');

-- 5) Lista de usuarios y roles (solo lectura) para la sección "Usuarios y Roles".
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

-- 6) Borrar los usuarios viejos con sus contraseñas.
--    NO SE PUEDE DESHACER. Quita los dos guiones de la línea de abajo
--    cuando estés seguro y vuelve a ejecutar.
-- delete from public.records where collection = 'usuarios';
