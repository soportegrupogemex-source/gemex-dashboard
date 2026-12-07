-- Un pedido y una requisición de pago son de UNA sola categoría de partidas (mano de obra, materiales,
-- subcontratos, maquinaria o indirectos): nunca se mezclan. La categoría la fija la primera línea y queda
-- en el encabezado para mostrarla en las listas.

alter table public.req_materiales add column if not exists categoria text;
alter table public.obra_requisiciones add column if not exists categoria_partidas text;

create or replace function public.prog_nombre_categoria(p text) returns text language sql immutable as $$
  select case p when 'mano_obra' then 'mano de obra' when 'materiales' then 'materiales' when 'subcontratos' then 'subcontratos'
    when 'maquinaria' then 'maquinaria' when 'indirectos' then 'indirectos' else coalesce(p, '') end
$$;

create or replace function public.req_materiales_lineas_categoria_trg()
returns trigger language plpgsql security definer set search_path to 'public'
as $function$
declare v_cat text; v_actual text; v_desc text;
begin
  select categoria, descripcion into v_cat, v_desc from prog_partidas where id = new.partida_id;
  select categoria into v_actual from req_materiales where id = new.pedido_id for update;
  if v_actual is null then
    update req_materiales set categoria = v_cat where id = new.pedido_id;
  elsif v_cat is distinct from v_actual then
    raise exception 'Un pedido es de una sola categoría: este es de %, y "%" es de %. Haz otro pedido para esa partida.',
      prog_nombre_categoria(v_actual), v_desc, prog_nombre_categoria(v_cat) using errcode = '23514';
  end if;
  return new;
end $function$;
drop trigger if exists req_materiales_lineas_categoria on public.req_materiales_lineas;
create trigger req_materiales_lineas_categoria before insert or update of partida_id on public.req_materiales_lineas
  for each row execute function public.req_materiales_lineas_categoria_trg();

create or replace function public.obra_requisicion_lineas_categoria_trg()
returns trigger language plpgsql security definer set search_path to 'public'
as $function$
declare v_cat text; v_actual text; v_desc text;
begin
  if new.prog_partida_id is null then return new; end if;
  select categoria, descripcion into v_cat, v_desc from prog_partidas where id = new.prog_partida_id;
  select categoria_partidas into v_actual from obra_requisiciones where id = new.requisicion_id for update;
  if v_actual is null then
    update obra_requisiciones set categoria_partidas = v_cat where id = new.requisicion_id;
  elsif v_cat is distinct from v_actual then
    raise exception 'Una requisición es de una sola categoría: esta es de %, y "%" es de %. Haz otra requisición para esa partida.',
      prog_nombre_categoria(v_actual), v_desc, prog_nombre_categoria(v_cat) using errcode = '23514';
  end if;
  return new;
end $function$;
drop trigger if exists obra_requisicion_lineas_categoria on public.obra_requisicion_lineas;
create trigger obra_requisicion_lineas_categoria before insert or update of prog_partida_id on public.obra_requisicion_lineas
  for each row execute function public.obra_requisicion_lineas_categoria_trg();

-- Los pedidos que ya existen (ninguno mezcla categorías) reciben la suya.
update public.req_materiales m set categoria = (
  select min(p.categoria) from req_materiales_lineas l join prog_partidas p on p.id = l.partida_id where l.pedido_id = m.id)
where m.categoria is null;
update public.obra_requisiciones q set categoria_partidas = (
  select min(p.categoria) from obra_requisicion_lineas l join prog_partidas p on p.id = l.prog_partida_id where l.requisicion_id = q.id)
where q.categoria_partidas is null;
