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

-- 5) Borrar los usuarios viejos con sus contraseñas.
--    NO SE PUEDE DESHACER. Quita los dos guiones de la línea de abajo
--    cuando estés seguro y vuelve a ejecutar.
-- delete from public.records where collection = 'usuarios';
