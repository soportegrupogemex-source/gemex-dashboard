-- Número de requisición de pago consecutivo por desarrollo, con prefijo: ARR-0001, AGA-0001...
-- El folio interno (obra_requisiciones.folio) se queda igual; "numero" es el que se muestra y se imprime.

alter table public.desarrollos add column if not exists prefijo_req text;
update public.desarrollos set prefijo_req = case nombre
    when 'Los Arrayanes' then 'ARR' when 'Agatha Capital' then 'AGA' when 'Amoara' then 'AMO'
    when 'La Puerta' then 'LPU' when 'The Ascent' then 'ASC' when 'Yaná Bucerías' then 'YAN' end
  where prefijo_req is null;

alter table public.obra_requisiciones
  add column if not exists folio_desarrollo integer,
  add column if not exists numero text;
create unique index if not exists obra_requisiciones_folio_des_uk on public.obra_requisiciones (desarrollo_id, folio_desarrollo);

create or replace function public.obra_requisiciones_numero_trg()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $function$
declare v_pref text;
begin
  -- Un consecutivo por desarrollo; el candado evita que dos requisiciones simultáneas tomen el mismo número.
  perform pg_advisory_xact_lock(hashtext('obra_req_numero:' || coalesce(new.desarrollo_id::text, '-')));
  select coalesce(max(folio_desarrollo), 0) + 1 into new.folio_desarrollo
    from obra_requisiciones where desarrollo_id is not distinct from new.desarrollo_id;
  select coalesce(nullif(trim(prefijo_req), ''),
                  upper(left(regexp_replace(translate(nombre, 'áéíóúÁÉÍÓÚñÑ', 'aeiouAEIOUnN'), '[^A-Za-z]', '', 'g'), 3)))
    into v_pref from desarrollos where id = new.desarrollo_id;
  new.numero := coalesce(nullif(v_pref, ''), 'REQ') || '-' || lpad(new.folio_desarrollo::text, 4, '0');
  return new;
end $function$;

drop trigger if exists obra_requisiciones_numero on public.obra_requisiciones;
create trigger obra_requisiciones_numero before insert on public.obra_requisiciones
  for each row execute function public.obra_requisiciones_numero_trg();

-- Las que ya existieran reciben su número en orden de folio.
do $$
declare r record;
begin
  for r in select id, desarrollo_id from obra_requisiciones where numero is null order by folio loop
    update obra_requisiciones q set
      folio_desarrollo = (select coalesce(max(folio_desarrollo), 0) + 1 from obra_requisiciones where desarrollo_id is not distinct from r.desarrollo_id),
      numero = coalesce((select nullif(trim(prefijo_req), '') from desarrollos where id = r.desarrollo_id), 'REQ') || '-' ||
               lpad(((select coalesce(max(folio_desarrollo), 0) + 1 from obra_requisiciones where desarrollo_id is not distinct from r.desarrollo_id))::text, 4, '0')
    where q.id = r.id;
  end loop;
end $$;

-- Textos del servidor (ampliación automática y gasto al pagar) con el número nuevo.
do $$
declare f text; d text;
begin
  foreach f in array array['public.obra_pagar_requisicion(uuid,date,text)', 'public.req_autorizar_rebasa(uuid,boolean,text)'] loop
    d := pg_get_functiondef(f::regprocedure);
    d := replace(d, '''Requisición #'' || r.folio', '''Requisición '' || coalesce(r.numero, ''#'' || r.folio)');
    d := replace(d, '''Requisición #'' || q.folio', '''Requisición '' || coalesce(q.numero, ''#'' || q.folio)');
    execute d;
  end loop;
end $$;
