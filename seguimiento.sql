-- ============================================================
--  Seguimiento para el cliente — TVS Iztacalco
--
--  Ejecutar UNA vez en Supabase > SQL Editor > New query > Run
--  (se puede volver a ejecutar sin problema).
--
--  Permite que la página pública seguimiento.html muestre cómo va
--  UNA orden de servicio, sin iniciar sesión, a quien tenga su
--  enlace o su código QR. El enlace lleva el identificador interno
--  de la orden (un código aleatorio de 36 caracteres que no se
--  puede adivinar), no el folio.
--
--  Solo devuelve datos de seguimiento: folio, primer nombre del
--  cliente, moto, placas, tipo de servicio, estado, fechas y el
--  historial de estados. NUNCA teléfono, correo, dirección, VIN,
--  precios, fotos, firmas ni notas internas.
--  La tabla «records» sigue cerrada para quien no tiene sesión.
-- ============================================================

create or replace function public.tvs_seguimiento(p_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'folio',        r.value ->> 'folio',
    'cliente',      split_part(btrim(coalesce(r.value ->> 'clienteNombre', '')), ' ', 1),
    'moto',         r.value ->> 'motoModelo',
    'placas',       r.value ->> 'motoPlacas',
    'tipo',         r.value ->> 'tipoServicio',
    'estado',       r.value ->> 'estado',
    'ingreso',      coalesce(r.value ->> 'fechaIngreso', to_char(r.created_at, 'YYYY-MM-DD')),
    'promesa',      r.value ->> 'fechaPromesa',
    'entrega',      r.value ->> 'fechaEntrega',
    'llegadaPieza', r.value -> 'taller' ->> 'fechaLlegada',
    'actualizado',  r.updated_at,
    'historial',    coalesce((
      select jsonb_agg(jsonb_build_object('de', e ->> 'de', 'estado', e ->> 'a', 'fecha', e ->> 'fecha') order by n)
      from jsonb_array_elements(
             case when jsonb_typeof(r.value -> 'taller' -> 'bitacora') = 'array'
                  then r.value -> 'taller' -> 'bitacora' else '[]'::jsonb end
           ) with ordinality as b(e, n)
      where e ->> 't' = 'estado'
    ), '[]'::jsonb)
  )
  from public.records r
  where r.id = p_id
    and r.collection = 'servicios_postventa';
$$;

revoke all on function public.tvs_seguimiento(uuid) from public;
grant execute on function public.tvs_seguimiento(uuid) to anon, authenticated;
