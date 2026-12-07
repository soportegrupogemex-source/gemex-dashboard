-- Testigo de la última actualización del Programa: quién (nombre, no correo) y cuándo, por frente y por etapa.
-- Lo llena la base con triggers, así cuenta cualquier cambio: partidas, cantidades, precios, avance semanal,
-- semanas, etapas, proveedores asignados y ampliaciones.

alter table public.prog_frentes add column if not exists ult_act_por text, add column if not exists ult_act_en timestamptz;
alter table public.prog_etapas add column if not exists ult_act_por text, add column if not exists ult_act_en timestamptz;

-- Nombre de quien hace el cambio, según su registro en agentes.
create or replace function public.prog_quien() returns text
language sql stable security definer set search_path to 'public'
as $$
  select coalesce(
    (select nullif(trim(coalesce(a.nombre, '') || ' ' || coalesce(a.apellidos, '')), '')
       from agentes a where lower(a.correo) = lower(auth.jwt() ->> 'email') limit 1),
    split_part(auth.jwt() ->> 'email', '@', 1),
    'Sistema')
$$;

create or replace function public.prog_marcar_actualizacion() returns trigger
language plpgsql security definer set search_path to 'public'
as $function$
declare v_row record; v_etapa uuid; v_frente uuid; v_quien text;
begin
  -- Solo cambios hechos directamente por alguien, no los que provoca otro trigger.
  if pg_trigger_depth() > 1 then return null; end if;
  if tg_op = 'DELETE' then v_row := old; else v_row := new; end if;
  if tg_table_name = 'prog_partidas' then v_etapa := v_row.etapa_id;
  elsif tg_table_name = 'prog_ampliaciones' then v_etapa := v_row.etapa_id;
  elsif tg_table_name = 'prog_ejecucion' then select etapa_id into v_etapa from prog_partidas where id = v_row.partida_id;
  elsif tg_table_name = 'prog_etapas' then v_etapa := v_row.id; v_frente := v_row.frente_id;
  elsif tg_table_name = 'prog_semanas' then v_frente := v_row.frente_id;
  end if;
  if v_etapa is not null and v_frente is null then select frente_id into v_frente from prog_etapas where id = v_etapa; end if;
  v_quien := prog_quien();
  -- now() es el mismo en toda la transacción: una carga masiva actualiza cada fila una sola vez.
  if v_etapa is not null then
    update prog_etapas set ult_act_por = v_quien, ult_act_en = now()
     where id = v_etapa and (ult_act_en is distinct from now() or ult_act_por is distinct from v_quien);
  end if;
  if v_frente is not null then
    update prog_frentes set ult_act_por = v_quien, ult_act_en = now()
     where id = v_frente and (ult_act_en is distinct from now() or ult_act_por is distinct from v_quien);
  end if;
  return null;
end $function$;

-- Punto de partida: el último avance semanal capturado de cada etapa y frente.
update public.prog_etapas e set ult_act_en = x.en, ult_act_por = x.por
from (
  select distinct on (p.etapa_id) p.etapa_id, j.updated_at en,
    coalesce((select nullif(trim(coalesce(a.nombre, '') || ' ' || coalesce(a.apellidos, '')), '') from agentes a where lower(a.correo) = lower(j.actualizado_por) limit 1),
             split_part(j.actualizado_por, '@', 1)) por
  from prog_ejecucion j join prog_partidas p on p.id = j.partida_id
  where j.updated_at is not null
  order by p.etapa_id, j.updated_at desc
) x
where e.id = x.etapa_id and e.ult_act_en is null;
-- Etapas sin avance capturado: la última partida que se dio de alta.
update public.prog_etapas e set ult_act_en = x.en, ult_act_por = x.por
from (
  select distinct on (p.etapa_id) p.etapa_id, p.created_at en,
    coalesce((select nullif(trim(coalesce(a.nombre, '') || ' ' || coalesce(a.apellidos, '')), '') from agentes a where lower(a.correo) = lower(p.creado_por) limit 1),
             split_part(p.creado_por, '@', 1)) por
  from prog_partidas p
  where p.created_at is not null and p.creado_por is not null
  order by p.etapa_id, p.created_at desc
) x
where e.id = x.etapa_id and e.ult_act_en is null;
update public.prog_frentes f set ult_act_en = x.ult_act_en, ult_act_por = x.ult_act_por
from (select distinct on (frente_id) frente_id, ult_act_en, ult_act_por from prog_etapas where ult_act_en is not null order by frente_id, ult_act_en desc) x
where f.id = x.frente_id and f.ult_act_en is null;

-- Los triggers van al final para que el punto de partida no se registre como cambio de hoy.
do $$
declare t text;
begin
  foreach t in array array['prog_partidas', 'prog_ejecucion', 'prog_etapas', 'prog_semanas', 'prog_ampliaciones'] loop
    execute format('drop trigger if exists %I on public.%I', t || '_ult_act', t);
    execute format('create trigger %I after insert or update or delete on public.%I for each row execute function public.prog_marcar_actualizacion()', t || '_ult_act', t);
  end loop;
end $$;
