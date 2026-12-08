-- Candado de precios en la base de datos (inventario).
-- Quien no es Super Admin solo puede cambiar el precio de lista de unidades de Los Arrayanes Etapa 1,
-- y solo si su rol tiene el permiso "Cambiar precios" (inventario.cambiar_precio).
-- Lo que el sistema hace solo al registrar movimientos sigue permitido para todos:
--   * Apartado / Vendido: el precio pasa a 0 y se guarda en precio_lista_respaldo.
--   * Cancelación / Cambio de unidad: el precio se restaura desde precio_lista_respaldo.
-- Para eso se compara el "precio efectivo" (precio_lista, o el respaldo si está en 0): si no cambia
-- (o queda en 0), no es un cambio de precio.
-- Tampoco puede sacar ni meter unidades de Arrayanes Etapa 1 (cambiando etapa o desarrollo), para que no
-- se pueda mover una unidad a Etapa 1, cambiarle el precio y regresarla.
-- Service role / SQL directo (sin usuario autenticado) no se bloquea, igual que obra_puede.

create or replace function public.inventario_precio_zona_libre(p_desarrollo uuid, p_estructura text)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from desarrollos d where d.id = p_desarrollo and d.nombre = 'Los Arrayanes')
     and trim(coalesce(p_estructura, '')) = 'Etapa 1'
$$;

create or replace function public.inventario_candado_precio()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_email text := lower(coalesce(auth.email(), ''));
  v_rol text;
  v_ef_old numeric;
  v_ef_new numeric;
  v_zona_old boolean;
  v_zona_new boolean;
begin
  if auth.role() is distinct from 'authenticated' or v_email = '' then return new; end if;
  select rol into v_rol from agentes where lower(correo) = v_email and coalesce(activo, true) limit 1;
  if v_rol = 'Super Admin' then return new; end if;

  v_ef_new := coalesce(nullif(new.precio_lista, 0), new.precio_lista_respaldo, 0);
  v_zona_new := inventario_precio_zona_libre(new.desarrollo_id, new.estructura);

  if tg_op = 'INSERT' then
    if v_ef_new <> 0 and not (v_zona_new and obra_puede('inventario.cambiar_precio')) then
      raise exception 'Solo un Super Admin puede poner precio a esta unidad. Cárgala sin precio.' using errcode = '42501';
    end if;
    return new;
  end if;

  v_ef_old := coalesce(nullif(old.precio_lista, 0), old.precio_lista_respaldo, 0);
  v_zona_old := inventario_precio_zona_libre(old.desarrollo_id, old.estructura);

  if v_zona_old is distinct from v_zona_new then
    raise exception 'Solo un Super Admin puede mover unidades de Los Arrayanes Etapa 1 a otra etapa o desarrollo (ni al revés).' using errcode = '42501';
  end if;

  if v_ef_new <> v_ef_old and v_ef_new <> 0 then
    if not (v_zona_new and obra_puede('inventario.cambiar_precio')) then
      raise exception 'Este precio solo lo cambia un Super Admin.' using errcode = '42501';
    end if;
  end if;

  -- la columna "precio" (copia del precio de lista) no puede quedar distinta a lo permitido
  if new.precio is distinct from old.precio
     and coalesce(new.precio, 0) not in (0, coalesce(new.precio_lista, 0), coalesce(old.precio_lista_respaldo, 0))
     and not (v_zona_new and obra_puede('inventario.cambiar_precio')) then
    raise exception 'Este precio solo lo cambia un Super Admin.' using errcode = '42501';
  end if;

  return new;
end $$;

revoke all on function public.inventario_candado_precio() from public, anon;
revoke all on function public.inventario_precio_zona_libre(uuid, text) from public, anon;
grant execute on function public.inventario_precio_zona_libre(uuid, text) to authenticated;

drop trigger if exists inventario_candado_precio on public.inventario;
create trigger inventario_candado_precio
  before insert or update on public.inventario
  for each row execute function public.inventario_candado_precio();
