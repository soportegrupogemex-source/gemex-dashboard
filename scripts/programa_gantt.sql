-- Diagrama de Gantt del Programa: fechas planeadas de inicio y fin por etapa.
-- Lo real sale de las semanas con ejecución capturada. Las etapas no se editan directo desde la app
-- (estatus y tope solo cambian por funciones), así que las fechas también se guardan con una función.

alter table public.prog_etapas
  add column if not exists plan_inicio date,
  add column if not exists plan_fin date;
alter table public.prog_etapas drop constraint if exists prog_etapas_plan_chk;
alter table public.prog_etapas add constraint prog_etapas_plan_chk
  check (plan_inicio is null or plan_fin is null or plan_fin >= plan_inicio);

create or replace function public.prog_planear_etapa(p_etapa uuid, p_inicio date, p_fin date)
returns void
language plpgsql
security definer
set search_path to 'public'
as $function$
begin
  if not obra_puede('construccion.programa_cargar') then
    raise exception 'No tienes permiso para planear las etapas' using errcode = '42501';
  end if;
  if p_inicio is not null and p_fin is not null and p_fin < p_inicio then
    raise exception 'La fecha de fin no puede ser antes del inicio';
  end if;
  update prog_etapas set plan_inicio = p_inicio, plan_fin = p_fin where id = p_etapa;
  if not found then raise exception 'La etapa no existe'; end if;
end $function$;

revoke execute on function public.prog_planear_etapa(uuid, date, date) from public, anon;
grant execute on function public.prog_planear_etapa(uuid, date, date) to authenticated;
