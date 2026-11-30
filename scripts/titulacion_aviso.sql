-- Aviso (mensaje dentro del CRM y notificación push) a Mesa de Control y Titulación cuando una unidad pasa de "Contrato y Expediente" a "Titulación".
-- Una unidad está en Titulación cuando su expediente se envió a Titulación (movimientos.enviar_titulacion)
-- y tiene DTU y "Lista para avalúo" (titulacion_seguimiento). Cualquiera de las dos cosas puede ser la última.

-- Mensajes dentro del CRM: cada quien ve los suyos y solo puede marcarlos como leídos.
-- Los crean únicamente funciones del servidor.
create table if not exists public.avisos_crm (
  id uuid primary key default gen_random_uuid(),
  correo text not null,
  titulo text not null,
  cuerpo text not null default '',
  hoja text,
  leido_en timestamptz,
  creado_en timestamptz not null default now()
);
create index if not exists avisos_crm_pendientes_idx on public.avisos_crm (correo, creado_en desc) where leido_en is null;
alter table public.avisos_crm enable row level security;
revoke all on public.avisos_crm from anon, authenticated;
grant select on public.avisos_crm to authenticated;
grant update (leido_en) on public.avisos_crm to authenticated;
create policy "avisos propios lectura" on public.avisos_crm
  for select to authenticated using (correo = lower(auth.email()));
create policy "avisos propios marcar leido" on public.avisos_crm
  for update to authenticated using (correo = lower(auth.email())) with check (correo = lower(auth.email()));

create or replace function public.titulacion_avisar_etapa(p_unidad uuid)
returns void
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  v_correos jsonb; v_unidad text; v_cliente text; v_mensaje text;
  anon_key text := 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InV4ZXp0cnlsdXBkZW56Z3l0aGd3Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODc4NjA0NzYsImV4cCI6MjEwMzQzNjQ3Nn0.Q_Ct0KAUSXfogIFlQ4aUAEWsd1IJgmf628981CoZB5c';
begin
  select coalesce(jsonb_agg(distinct lower(correo)), '[]'::jsonb) into v_correos
    from agentes where coalesce(activo, true) and rol in ('Mesa de Control', 'Titulación') and coalesce(correo, '') <> '';
  if jsonb_array_length(v_correos) = 0 then return; end if;

  select i.numero || ' — ' || coalesce(d.nombre, '') into v_unidad
    from inventario i left join desarrollos d on d.id = i.desarrollo_id where i.id = p_unidad;
  select contacto_nombre into v_cliente from movimientos
    where unidad_id = p_unidad and enviar_titulacion and tipo in ('Apartado', 'Vendida')
    order by created_at desc limit 1;
  v_mensaje := coalesce(v_unidad, 'Una unidad') || coalesce(' · ' || nullif(trim(v_cliente), ''), '') || ' pasó de Contrato y Expediente a Titulación';

  -- Mensaje dentro del CRM (se guarda aunque falle la notificación al celular).
  insert into avisos_crm (correo, titulo, cuerpo, hoja)
    select c, 'Unidad en Titulación', v_mensaje, 'titulacion' from jsonb_array_elements_text(v_correos) c;

  begin
  perform net.http_post(
    url := 'https://uxeztrylupdenzgythgw.supabase.co/functions/v1/enviar-push',
    headers := jsonb_build_object('Content-Type', 'application/json', 'Authorization', 'Bearer ' || anon_key, 'apikey', anon_key,
      'x-push-secret', (select valor from configuracion where clave = 'push_secreto' limit 1)),
    body := jsonb_build_object('correos', v_correos, 'title', 'Unidad en Titulación', 'body', v_mensaje, 'url', '/')
  );
  exception when others then
    raise warning 'titulacion_avisar_etapa (push): %', sqlerrm;
  end;
exception when others then
  -- Un fallo del aviso nunca debe impedir guardar el cambio.
  raise warning 'titulacion_avisar_etapa: %', sqlerrm;
end $function$;

-- Solo la usan los triggers: que nadie pueda llamarla desde la app.
revoke execute on function public.titulacion_avisar_etapa(uuid) from public, anon, authenticated;

create or replace function public.titulacion_aviso_seguimiento_trg()
returns trigger language plpgsql security definer set search_path to 'public'
as $function$
begin
  if not (coalesce(new.dtu, false) and coalesce(new.lista_avaluo, false)) then return null; end if;
  if tg_op = 'UPDATE' then
    if coalesce(old.dtu, false) and coalesce(old.lista_avaluo, false) then return null; end if;
  end if;
  if exists (select 1 from movimientos m where m.unidad_id = new.unidad_id and m.tipo in ('Apartado', 'Vendida') and m.enviar_titulacion) then
    perform titulacion_avisar_etapa(new.unidad_id);
  end if;
  return null;
end $function$;

create or replace function public.titulacion_aviso_movimiento_trg()
returns trigger language plpgsql security definer set search_path to 'public'
as $function$
begin
  if not coalesce(new.enviar_titulacion, false) or new.unidad_id is null or new.tipo not in ('Apartado', 'Vendida') then return null; end if;
  if tg_op = 'UPDATE' then
    if coalesce(old.enviar_titulacion, false) and old.unidad_id is not distinct from new.unidad_id then return null; end if;
  end if;
  -- Si otro movimiento de la unidad ya estaba enviado, la unidad ya estaba en la lista de Titulación.
  if exists (select 1 from movimientos m where m.unidad_id = new.unidad_id and m.id <> new.id and m.tipo in ('Apartado', 'Vendida') and m.enviar_titulacion) then return null; end if;
  if exists (select 1 from titulacion_seguimiento s where s.unidad_id = new.unidad_id and s.dtu and s.lista_avaluo) then
    perform titulacion_avisar_etapa(new.unidad_id);
  end if;
  return null;
end $function$;

drop trigger if exists titulacion_aviso_seguimiento on public.titulacion_seguimiento;
create trigger titulacion_aviso_seguimiento after insert or update on public.titulacion_seguimiento
  for each row execute function public.titulacion_aviso_seguimiento_trg();

drop trigger if exists titulacion_aviso_movimiento on public.movimientos;
create trigger titulacion_aviso_movimiento after insert or update of enviar_titulacion, unidad_id on public.movimientos
  for each row execute function public.titulacion_aviso_movimiento_trg();
