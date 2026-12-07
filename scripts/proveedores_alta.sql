-- Alta de proveedores de obra: desarrollo, fiscal o no fiscal, tipo, constancia de situación fiscal y datos bancarios.
-- Los datos bancarios van en una tabla aparte que solo leen Compras (quien da de alta) y Tesorería (quien paga);
-- el resto de los usuarios solo ve el nombre del proveedor.

alter table public.obra_proveedores
  add column if not exists desarrollo_id uuid references public.desarrollos(id),
  add column if not exists fiscal boolean not null default true,
  add column if not exists tipo text,
  add column if not exists csf_path text;

alter table public.obra_proveedores drop constraint if exists obra_proveedores_tipo_chk;
alter table public.obra_proveedores add constraint obra_proveedores_tipo_chk
  check (tipo is null or tipo in ('Materiales', 'Mano de obra', 'Maquinaria', 'Subcontrato', 'Servicios', 'Otro'));
alter table public.obra_proveedores drop constraint if exists obra_proveedores_rfc_chk;
alter table public.obra_proveedores add constraint obra_proveedores_rfc_chk
  check (rfc is null or rfc ~ '^[A-ZÑ&]{3,4}[0-9]{6}[A-Z0-9]{3}$');

create table if not exists public.obra_proveedores_banco (
  proveedor_id uuid primary key references public.obra_proveedores(id) on delete cascade,
  banco text,
  cuenta text,
  clabe text,
  actualizado_por text,
  actualizado_en timestamptz not null default now(),
  constraint obra_proveedores_banco_clabe_chk check (clabe is null or clabe ~ '^[0-9]{18}$'),
  constraint obra_proveedores_banco_cuenta_chk check (cuenta is null or cuenta ~ '^[0-9]{6,20}$')
);
alter table public.obra_proveedores_banco enable row level security;
revoke all on public.obra_proveedores_banco from anon;
grant select, insert, update, delete on public.obra_proveedores_banco to authenticated;
drop policy if exists "proveedores banco lectura" on public.obra_proveedores_banco;
create policy "proveedores banco lectura" on public.obra_proveedores_banco for select to authenticated
  using (obra_puede('construccion.solicitar_requisiciones') or obra_puede('construccion.registrar_pagos_obra'));
drop policy if exists "proveedores banco alta" on public.obra_proveedores_banco;
create policy "proveedores banco alta" on public.obra_proveedores_banco for insert to authenticated
  with check (obra_puede('construccion.solicitar_requisiciones'));
drop policy if exists "proveedores banco cambio" on public.obra_proveedores_banco;
create policy "proveedores banco cambio" on public.obra_proveedores_banco for update to authenticated
  using (obra_puede('construccion.solicitar_requisiciones')) with check (obra_puede('construccion.solicitar_requisiciones'));
drop policy if exists "proveedores banco baja" on public.obra_proveedores_banco;
create policy "proveedores banco baja" on public.obra_proveedores_banco for delete to authenticated
  using (obra_puede('construccion.solicitar_requisiciones'));
