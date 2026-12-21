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
--  Sí se puede REGRESAR a una fase anterior desde Modo Taller, con
--  motivo. Al volver a Cotización o antes se borra la autorización del
--  cliente, y al volver a reparación o antes, el control de calidad.
--  Una orden Entregada solo la reabre un Administrador.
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
  fases   text[] := array['Recepción','Diagnóstico','Cotización','Esperando Refacción','En Reparación','Listo','Entregado'];
  ult     jsonb;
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

  -- Regresar a una fase anterior.
  if array_position(fases, a) < array_position(fases, de) then
    if de = 'Entregado' then
      raise exception 'Solo un Administrador puede reabrir una orden entregada.' using errcode = 'check_violation';
    end if;
    ult := t -> 'bitacora' -> -1;
    if coalesce(ult ->> 'regreso', '') <> 'true' or coalesce(ult ->> 'a', '') <> a
       or trim(coalesce(ult ->> 'nota', '')) = '' then
      raise exception 'Para regresar la orden usa «Regresar de fase» en Modo Taller y escribe el motivo.' using errcode = 'check_violation';
    end if;
    if a in ('Recepción', 'Diagnóstico', 'Cotización') then
      if coalesce(t -> 'autorizacion' ->> 'respuesta', '') <> '' then
        raise exception 'Al regresar a % el cliente debe autorizar de nuevo.', a using errcode = 'check_violation';
      end if;
    elsif coalesce(t -> 'autorizacion' ->> 'respuesta', '') <> 'autorizó' then
      raise exception 'El cliente no ha autorizado la reparación.' using errcode = 'check_violation';
    end if;
    if t -> 'terminado' is not null or t -> 'calidad' is not null then
      raise exception 'Al regresar a % hay que repetir el control de calidad.', a using errcode = 'check_violation';
    end if;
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
