-- Nexo CRM (Fase 1): empresas, tareas y Supabase Realtime.
-- Crea public.empresas (poblada desde public.contactos.empresa),
-- public.tareas (con FK opcionales a contactos y oportunidades),
-- activa RLS demo en ambas y agrega las tablas del CRM a la
-- publicación supabase_realtime si aún no están.

-- 1) Empresas.
create table if not exists public.empresas (
  id uuid primary key default gen_random_uuid(),
  nombre text not null unique,
  industria text not null default '',
  sitio_web text not null default '',
  telefono text not null default '',
  correo text not null default '',
  notas text not null default '',
  creada_en timestamptz not null default now()
);

-- 2) Poblamiento inicial: una empresa por cada valor distinto y no
--    vacío de public.contactos.empresa (con trim).
insert into public.empresas (nombre)
select distinct btrim(empresa)
from public.contactos
where btrim(empresa) <> ''
on conflict (nombre) do nothing;

-- 3) Tareas.
create table if not exists public.tareas (
  id uuid primary key default gen_random_uuid(),
  titulo text not null,
  descripcion text not null default '',
  contacto_id text references public.contactos (id) on delete set null,
  oportunidad_id text references public.oportunidades (id) on delete set null,
  empresa_nombre text not null default '',
  prioridad text not null default 'Media' check (prioridad in ('Baja', 'Media', 'Alta')),
  vencimiento date,
  completada boolean not null default false,
  creada_en timestamptz not null default now()
);

create index if not exists idx_tareas_completada_vencimiento
  on public.tareas (completada, vencimiento);
create index if not exists idx_tareas_contacto
  on public.tareas (contacto_id);
create index if not exists idx_tareas_oportunidad
  on public.tareas (oportunidad_id);

-- 4) Seguridad (RLS): activa en ambas tablas.
alter table public.empresas enable row level security;
alter table public.tareas enable row level security;

-- DEMO sin autenticación ni workspace aún: rol anónimo con acceso
-- total SOLO para esta fase.
-- ADVERTENCIA: en un sistema real, restringir estas políticas a usuarios
-- autenticados (auth.uid()) y nunca permitir acceso anónimo total.
drop policy if exists "demo_acceso_total_empresas" on public.empresas;
drop policy if exists "demo_acceso_total_empresas_auth" on public.empresas;
drop policy if exists "demo_acceso_total_tareas" on public.tareas;
drop policy if exists "demo_acceso_total_tareas_auth" on public.tareas;

create policy "demo_acceso_total_empresas"
  on public.empresas for all to anon using (true) with check (true);
create policy "demo_acceso_total_empresas_auth"
  on public.empresas for all to authenticated using (true) with check (true);
create policy "demo_acceso_total_tareas"
  on public.tareas for all to anon using (true) with check (true);
create policy "demo_acceso_total_tareas_auth"
  on public.tareas for all to authenticated using (true) with check (true);

-- 5) Supabase Realtime: agregar cada tabla a la publicación
--    supabase_realtime solo si no está ya presente.
do $$
declare
  v_tabla text;
begin
  foreach v_tabla in array array[
    'contactos',
    'conversaciones',
    'mensajes',
    'oportunidades',
    'empresas',
    'tareas'
  ]::text[]
  loop
    if not exists (
      select 1
      from pg_publication_tables
      where pubname = 'supabase_realtime'
        and schemaname = 'public'
        and tablename = v_tabla
    ) then
      execute format('alter publication supabase_realtime add table public.%I', v_tabla);
    end if;
  end loop;
end;
$$;
