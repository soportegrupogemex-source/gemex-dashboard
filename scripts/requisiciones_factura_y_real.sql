-- Requisiciones de pago:
--  1) La factura se puede subir como archivo (además del número) en cualquier momento, incluso ya pagada.
--  2) Al PAGAR una requisición, lo pagado de cada partida se suma al REAL (prog_ejecucion) de Programa,
--     en la semana del día de pago, convertido a unidades al precio de la partida.
--     Lo que Construcción ya capturó a mano se conserva y los pagos se suman encima.
--     Si no se puede cargar al Real (etapa sin abrir o cerrada, tope rebasado, sin semanas) el pago SE REGISTRA IGUAL
--     y la requisición guarda en real_nota el motivo.

alter table public.obra_requisiciones
  add column if not exists factura_path text,
  add column if not exists factura_por text,
  add column if not exists factura_en timestamptz,
  add column if not exists real_cargado_en timestamptz,
  add column if not exists real_nota text;

-- Subir / cambiar la factura: quien hizo la requisición, Compras o quien paga. En cualquier estatus.
create or replace function public.req_guardar_factura(p_id uuid, p_path text)
 returns obra_requisiciones language plpgsql security definer set search_path to 'public'
as $function$
declare r public.obra_requisiciones;
begin
  if coalesce(trim(p_path), '') = '' then raise exception 'Falta el archivo de la factura'; end if;
  select * into r from obra_requisiciones where id = p_id for update;
  if r.id is null then raise exception 'La requisición no existe'; end if;
  if not (lower(coalesce(r.solicitante, '')) = lower(coalesce(auth.email(), ''))
          or obra_puede('construccion.solicitar_requisiciones') or obra_puede('construccion.registrar_pagos_obra')) then
    raise exception 'Solo quien hizo la requisición, Compras o Tesorería pueden subir la factura';
  end if;
  update obra_requisiciones set factura_path = trim(p_path), factura_por = auth.email(), factura_en = now() where id = p_id returning * into r;
  return r;
end $function$;

-- Pagar: además de lo de siempre, suma lo pagado al Real de Programa
create or replace function public.obra_pagar_requisicion(p_id uuid, p_fecha date, p_comprobante text)
 returns obra_requisiciones language plpgsql security definer set search_path to 'public'
as $function$
declare
  r public.obra_requisiciones; c record; v_gid uuid; v_pid uuid; v_txt text;
  v_fecha date; v_frente uuid; v_sem uuid; v_precio numeric; v_notas text[] := array[]::text[]; v_cargado int := 0;
  v_ej public.prog_ejecucion;
begin
  if not obra_puede('construccion.registrar_pagos_obra') then raise exception 'No tienes permiso para registrar pagos'; end if;
  if coalesce(trim(p_comprobante), '') = '' then raise exception 'Sube el comprobante de pago'; end if;
  select * into r from obra_requisiciones where id = p_id for update;
  if r.id is null then raise exception 'La requisición no existe'; end if;
  if r.estatus <> 'autorizada' then raise exception 'Solo se paga una requisición autorizada (estatus actual: %)', r.estatus; end if;
  v_fecha := coalesce(p_fecha, current_date);
  v_txt := 'Requisición ' || coalesce(r.numero, '#' || r.folio) || ' · ' || r.razon_social;
  for c in select * from obra_requisicion_cargos where requisicion_id = p_id loop
    if c.prog_partida_id is not null then
      -- Real de Programa: semana del día de pago (la última que ya había empezado; si no hay, la primera)
      select e.frente_id, coalesce(p.precio, 0) into v_frente, v_precio
        from prog_partidas p join prog_etapas e on e.id = p.etapa_id where p.id = c.prog_partida_id;
      select s.id into v_sem from prog_semanas s where s.frente_id = v_frente and s.fecha is not null and s.fecha <= v_fecha order by s.fecha desc limit 1;
      if v_sem is null then select s.id into v_sem from prog_semanas s where s.frente_id = v_frente order by s.orden limit 1; end if;
      if v_sem is null then
        v_notas := v_notas || 'El frente no tiene semanas: no se cargó al Real';
      else
        begin
          select * into v_ej from prog_ejecucion where partida_id = c.prog_partida_id and semana_id = v_sem;
          if v_ej.id is null then
            if v_precio <= 0 then raise exception 'la partida no tiene precio'; end if;
            insert into prog_ejecucion (partida_id, semana_id, unidades, precio, actualizado_por)
              values (c.prog_partida_id, v_sem, round(c.monto / v_precio, 8), null, auth.email());
          else
            if coalesce(v_ej.precio, v_precio) <= 0 then raise exception 'la partida no tiene precio'; end if;
            update prog_ejecucion set unidades = unidades + round(c.monto / coalesce(v_ej.precio, v_precio), 8), actualizado_por = auth.email(), updated_at = now() where id = v_ej.id;
          end if;
          v_cargado := v_cargado + 1;
        exception when others then
          v_notas := v_notas || sqlerrm;
        end;
      end if;
    elsif c.concepto_id is not null then
      insert into obra_gastos (concepto_id, fecha, monto, descripcion, origen, requisicion_id, registrado_por)
        values (c.concepto_id, v_fecha, c.monto, v_txt, 'requisicion', p_id, auth.email()) returning id into v_gid;
      update obra_requisicion_cargos set gasto_id = v_gid where id = c.id;
    else
      insert into obra_pagos (contrato_id, fecha, monto, concepto, comprobante_path, registrado_por)
        values (c.contrato_id, v_fecha, c.monto, v_txt, p_comprobante, auth.email()) returning id into v_pid;
      update obra_requisicion_cargos set pago_id = v_pid where id = c.id;
    end if;
  end loop;
  update obra_requisiciones set estatus = 'pagada', pagada_por = auth.email(), pagada_en = now(), fecha_pago = v_fecha, comprobante_path = trim(p_comprobante),
    real_cargado_en = case when v_cargado > 0 then now() end,
    real_nota = case when cardinality(v_notas) > 0 then array_to_string(array(select distinct x from unnest(v_notas) x), ' · ') end
    where id = p_id returning * into r;
  return r;
end $function$;
