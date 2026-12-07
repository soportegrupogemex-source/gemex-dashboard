-- Programa semanal: unidades programadas por partida y semana (lo planeado), contra prog_ejecucion (lo real).
-- Lo carga quien carga el Programa (construccion.programa_cargar) mientras la etapa no esté cerrada.

create table if not exists public.prog_programado (
  id uuid primary key default gen_random_uuid(),
  partida_id uuid not null references public.prog_partidas(id) on delete cascade,
  semana_id uuid not null references public.prog_semanas(id) on delete cascade,
  unidades numeric not null default 0 check (unidades >= 0),
  actualizado_por text,
  updated_at timestamptz not null default now(),
  unique (partida_id, semana_id)
);
create index if not exists prog_programado_semana_idx on public.prog_programado (semana_id);

alter table public.prog_programado enable row level security;
revoke all on public.prog_programado from anon;
grant select, insert, update, delete on public.prog_programado to authenticated;

create or replace function public.prog_etapa_editable_de_partida(p_partida uuid) returns boolean
language sql stable security definer set search_path to 'public'
as $$
  select exists (select 1 from prog_partidas p join prog_etapas e on e.id = p.etapa_id where p.id = p_partida and e.estatus <> 'cerrada')
$$;

drop policy if exists "prog_programado lectura" on public.prog_programado;
create policy "prog_programado lectura" on public.prog_programado for select to authenticated using (true);
drop policy if exists "prog_programado alta" on public.prog_programado;
create policy "prog_programado alta" on public.prog_programado for insert to authenticated
  with check (obra_puede('construccion.programa_cargar') and prog_etapa_editable_de_partida(partida_id));
drop policy if exists "prog_programado cambio" on public.prog_programado;
create policy "prog_programado cambio" on public.prog_programado for update to authenticated
  using (obra_puede('construccion.programa_cargar') and prog_etapa_editable_de_partida(partida_id))
  with check (obra_puede('construccion.programa_cargar') and prog_etapa_editable_de_partida(partida_id));
drop policy if exists "prog_programado baja" on public.prog_programado;
create policy "prog_programado baja" on public.prog_programado for delete to authenticated
  using (obra_puede('construccion.programa_cargar') and prog_etapa_editable_de_partida(partida_id));

-- El testigo de última actualización también cuenta lo programado.
create or replace function public.prog_marcar_actualizacion() returns trigger
language plpgsql security definer set search_path to 'public'
as $function$
declare v_row record; v_etapa uuid; v_frente uuid; v_quien text;
begin
  if pg_trigger_depth() > 1 then return null; end if;
  if tg_op = 'DELETE' then v_row := old; else v_row := new; end if;
  if tg_table_name = 'prog_partidas' then v_etapa := v_row.etapa_id;
  elsif tg_table_name = 'prog_ampliaciones' then v_etapa := v_row.etapa_id;
  elsif tg_table_name in ('prog_ejecucion', 'prog_programado') then select etapa_id into v_etapa from prog_partidas where id = v_row.partida_id;
  elsif tg_table_name = 'prog_etapas' then v_etapa := v_row.id; v_frente := v_row.frente_id;
  elsif tg_table_name = 'prog_semanas' then v_frente := v_row.frente_id;
  end if;
  if v_etapa is not null and v_frente is null then select frente_id into v_frente from prog_etapas where id = v_etapa; end if;
  v_quien := prog_quien();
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
drop trigger if exists prog_programado_ult_act on public.prog_programado;
create trigger prog_programado_ult_act after insert or update or delete on public.prog_programado
  for each row execute function public.prog_marcar_actualizacion();

-- Corrección: la regla "no borrar una partida que ya tiene avance" comparaba columnas de la misma tabla
-- (x.partida_id = x.id) y nunca aplicaba.
drop policy if exists "prog_partidas baja" on public.prog_partidas;
create policy "prog_partidas baja" on public.prog_partidas for delete to authenticated
  using (obra_puede('construccion.programa_cargar')
         and not exists (select 1 from prog_ejecucion x where x.partida_id = prog_partidas.id and x.unidades <> 0));
