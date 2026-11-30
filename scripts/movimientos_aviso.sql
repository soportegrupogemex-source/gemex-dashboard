-- Aviso (mensaje dentro del CRM y notificación push) a los Super Admin por cada movimiento:
-- Apartado, Vendida, Cancelación y Cambio de Unidad. Avisa al registrar el movimiento y cuando
-- se le cambia el tipo en Historial (así se registran muchas ventas: el Apartado se edita a Vendida).
-- Editar otros datos o borrar no avisa. Requiere la tabla avisos_crm (titulacion_aviso.sql).

create or replace function public.movimientos_avisar_trg()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  v_titulo text; v_mensaje text; v_correos jsonb; v_quien text;
  anon_key text := 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InV4ZXp0cnlsdXBkZW56Z3l0aGd3Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODc4NjA0NzYsImV4cCI6MjEwMzQzNjQ3Nn0.Q_Ct0KAUSXfogIFlQ4aUAEWsd1IJgmf628981CoZB5c';
begin
  if new.tipo is null or new.tipo not in ('Apartado', 'Vendida', 'Cancelación', 'Cambio de Unidad') then return null; end if;
  if tg_op = 'UPDATE' then
    if old.tipo is not distinct from new.tipo then return null; end if;
  end if;

  select coalesce(jsonb_agg(distinct lower(correo)), '[]'::jsonb) into v_correos
    from agentes where coalesce(activo, true) and rol = 'Super Admin' and coalesce(correo, '') <> '';
  if jsonb_array_length(v_correos) = 0 then return null; end if;

  v_titulo := case new.tipo when 'Apartado' then 'Nuevo apartado' when 'Vendida' then 'Nueva venta'
    when 'Cancelación' then 'Cancelación' else 'Cambio de unidad' end;
  select nullif(trim(coalesce(nombre, '') || ' ' || coalesce(apellidos, '')), '') into v_quien from agentes
    where lower(correo) = lower(case when tg_op = 'UPDATE' then new.editado_por else new.registrado_por end) limit 1;
  v_mensaje := concat_ws(' · ',
    nullif(concat_ws(' — ', nullif(trim(new.unidad_numero), ''), nullif(trim(new.desarrollo_nombre), '')), ''),
    nullif(trim(new.contacto_nombre), ''),
    case when coalesce(new.monto, 0) > 0 and new.tipo <> 'Cancelación' then '$' || to_char(new.monto, 'FM999,999,999,990') end,
    'Asesor: ' || nullif(trim(new.vendedor), ''),
    case when new.tipo = 'Cancelación' then 'Motivo: ' || nullif(trim(new.motivo_cancelacion), '') end,
    'Registró: ' || v_quien);

  insert into avisos_crm (correo, titulo, cuerpo, hoja)
    select c, v_titulo, v_mensaje, 'historial' from jsonb_array_elements_text(v_correos) c;

  begin
    perform net.http_post(
      url := 'https://uxeztrylupdenzgythgw.supabase.co/functions/v1/enviar-push',
      headers := jsonb_build_object('Content-Type', 'application/json', 'Authorization', 'Bearer ' || anon_key, 'apikey', anon_key,
        'x-push-secret', (select valor from configuracion where clave = 'push_secreto' limit 1)),
      body := jsonb_build_object('correos', v_correos, 'title', v_titulo, 'body', v_mensaje, 'url', '/')
    );
  exception when others then
    raise warning 'movimientos_avisar (push): %', sqlerrm;
  end;
  return null;
exception when others then
  -- Un fallo del aviso nunca debe impedir guardar el movimiento.
  raise warning 'movimientos_avisar: %', sqlerrm;
  return null;
end $function$;

drop trigger if exists movimientos_avisar on public.movimientos;
create trigger movimientos_avisar after insert or update of tipo on public.movimientos
  for each row execute function public.movimientos_avisar_trg();
