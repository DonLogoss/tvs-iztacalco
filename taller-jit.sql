-- ============================================================
--  Modo Taller (JIT) — candados en la base de datos
--
--  Ejecutar UNA vez en Supabase > SQL Editor > New query > Run
--  (se puede volver a ejecutar sin problema).
--
--  Con esto nadie, salvo un Administrador, puede saltarse pasos de
--  una orden de servicio, aunque lo intente desde otra pantalla:
--    Recepción → Diagnóstico → Cotización → (Esperando Refacción)
--    → En Reparación → Listo → Entregado
--  y cada paso exige lo mínimo (técnico, firma, diagnóstico,
--  autorización, control de calidad por otra persona, pago y firma).
--
--  Para quitarlo:  drop trigger if exists tvs_taller_candados on public.records;
-- ============================================================

create or replace function public.tvs_taller_candados() returns trigger
language plpgsql
set search_path = ''
as $$
declare
  jwt     jsonb := coalesce((select auth.jwt()), '{}'::jsonb);
  rol     text  := coalesce(jwt -> 'app_metadata' ->> 'rol', '');
  usuario text  := split_part(coalesce(jwt ->> 'email', ''), '@', 1);
  de      text;
  a       text;
  t       jsonb;
begin
  if new.collection <> 'servicios_postventa' then
    return new;
  end if;
  -- El Administrador puede corregir cualquier orden.
  if rol = 'Administrador' then
    return new;
  end if;

  a := coalesce(new.value ->> 'estado', '');
  t := coalesce(new.value -> 'taller', '{}'::jsonb);

  if tg_op = 'INSERT' then
    if a <> 'Recepción' then
      raise exception 'Una orden nueva empieza en Recepción. Avánzala desde Modo Taller.'
        using errcode = 'check_violation';
    end if;
    return new;
  end if;

  de := coalesce(old.value ->> 'estado', '');
  if de = a then
    return new;
  end if;

  if not (
       (de = 'Recepción'           and a = 'Diagnóstico')
    or (de = 'Diagnóstico'         and a = 'Cotización')
    or (de = 'Cotización'          and a in ('Esperando Refacción', 'En Reparación', 'Listo'))
    or (de = 'Esperando Refacción' and a = 'En Reparación')
    or (de = 'En Reparación'       and a = 'Listo')
    or (de = 'Listo'               and a = 'Entregado')
  ) then
    raise exception 'No se puede pasar de % a % sin seguir los pasos. Usa Modo Taller.', de, a
      using errcode = 'check_violation';
  end if;

  if a = 'Diagnóstico' then
    if coalesce(t -> 'tecnico' ->> 'username', '') = '' then
      raise exception 'Falta asignar técnico.' using errcode = 'check_violation';
    end if;
    if coalesce(new.value -> 'deslinde' ->> 'firmaCliente', '') = '' then
      raise exception 'Falta la firma del cliente en la hoja de deslinde.' using errcode = 'check_violation';
    end if;
  end if;

  if a = 'Cotización' and length(trim(coalesce(t ->> 'diagnostico', ''))) < 10 then
    raise exception 'Falta el diagnóstico del técnico.' using errcode = 'check_violation';
  end if;

  if de = 'Cotización' then
    if a = 'Listo' and coalesce(t -> 'autorizacion' ->> 'respuesta', '') <> 'rechazó' then
      raise exception 'Solo pasa directo a Listo si el cliente rechazó la cotización.' using errcode = 'check_violation';
    end if;
    if a <> 'Listo' and coalesce(t -> 'autorizacion' ->> 'respuesta', '') <> 'autorizó' then
      raise exception 'Falta la autorización del cliente.' using errcode = 'check_violation';
    end if;
  end if;

  if de = 'En Reparación' and a = 'Listo' then
    if t -> 'calidad' is null or t -> 'terminado' is null then
      raise exception 'Falta que el técnico termine y el control de calidad.' using errcode = 'check_violation';
    end if;
    if usuario <> '' and usuario = coalesce(t -> 'tecnico' ->> 'username', '') then
      raise exception 'El control de calidad lo hace alguien distinto al técnico.' using errcode = 'check_violation';
    end if;
  end if;

  if a = 'Entregado' then
    if coalesce(t -> 'entrega' ->> 'metodo', '') = '' or coalesce(t -> 'entrega' ->> 'firma', '') = '' then
      raise exception 'Faltan la forma de pago y la firma de quien recoge.' using errcode = 'check_violation';
    end if;
  end if;

  return new;
end $$;

drop trigger if exists tvs_taller_candados on public.records;
create trigger tvs_taller_candados
  before insert or update on public.records
  for each row execute function public.tvs_taller_candados();
