-- ============================================================
--  Cupo del taller — candado en la base de datos (opcional)
--
--  Ejecutar UNA vez en Supabase > SQL Editor > New query > Run
--  (se puede volver a ejecutar sin problema).
--
--  La página ya muestra el botón «Cambiar límite» solo al Administrador.
--  Con esto, además, la base de datos rechaza que alguien que no sea
--  Administrador cree, cambie o borre la configuración (colección
--  «configuracion»), aunque lo intente por fuera de la pantalla.
--  Todos pueden seguir LEYENDO el límite para ver el cupo.
--
--  Para quitarlo:
--    drop policy if exists "tvs_config_solo_admin_ins" on public.records;
--    drop policy if exists "tvs_config_solo_admin_upd" on public.records;
--    drop policy if exists "tvs_config_solo_admin_del" on public.records;
-- ============================================================

drop policy if exists "tvs_config_solo_admin_ins" on public.records;
create policy "tvs_config_solo_admin_ins" on public.records
  as restrictive for insert to authenticated
  with check (collection <> 'configuracion'
              or ((select auth.jwt()) -> 'app_metadata' ->> 'rol') = 'Administrador');

drop policy if exists "tvs_config_solo_admin_upd" on public.records;
create policy "tvs_config_solo_admin_upd" on public.records
  as restrictive for update to authenticated
  using (collection <> 'configuracion'
         or ((select auth.jwt()) -> 'app_metadata' ->> 'rol') = 'Administrador')
  with check (collection <> 'configuracion'
              or ((select auth.jwt()) -> 'app_metadata' ->> 'rol') = 'Administrador');

drop policy if exists "tvs_config_solo_admin_del" on public.records;
create policy "tvs_config_solo_admin_del" on public.records
  as restrictive for delete to authenticated
  using (collection <> 'configuracion'
         or ((select auth.jwt()) -> 'app_metadata' ->> 'rol') = 'Administrador');
