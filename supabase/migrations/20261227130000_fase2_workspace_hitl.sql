-- NEXO CRM 2.0 · Fase 2: workspace único demo, aislamiento RLS por membresía
-- y control humano (HITL) por conversación.
--
-- ADVERTENCIA DE ALCANCE: existe UN workspace demo (Comercial Nova México).
-- Las políticas pasan de "demo acceso total anon" a "solo usuarios
-- autenticados que son miembros del workspace del registro".
-- Las Edge Functions usan service_role y no se ven afectadas por RLS.

-- ---------- Workspaces, perfiles y membresías ----------

create table if not exists public.workspaces (
  id uuid primary key,
  nombre text not null,
  creada_en timestamptz not null default now()
);

insert into public.workspaces (id, nombre) values
  ('11111111-1111-1111-1111-111111111111', 'Comercial Nova México')
on conflict (id) do nothing;

create table if not exists public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  correo text not null default '',
  nombre text not null default '',
  creado_en timestamptz not null default now()
);

create table if not exists public.workspace_miembros (
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  usuario_id uuid not null references auth.users (id) on delete cascade,
  rol text not null default 'operador'
    check (rol in ('propietario', 'administrador', 'supervisor', 'operador', 'analista')),
  creado_en timestamptz not null default now(),
  primary key (workspace_id, usuario_id)
);

alter table public.workspaces enable row level security;
alter table public.profiles enable row level security;
alter table public.workspace_miembros enable row level security;

-- Membresía del usuario demo ya existente (propietario del workspace demo).
insert into public.profiles (id, correo, nombre)
select id, coalesce(email, ''), ''
from auth.users
where email = 'demo@nexo.ejemplo'
on conflict (id) do nothing;

insert into public.workspace_miembros (workspace_id, usuario_id, rol)
select '11111111-1111-1111-1111-111111111111', u.id, 'propietario'
from auth.users u
where u.email = 'demo@nexo.ejemplo'
on conflict (workspace_id, usuario_id) do nothing;

-- Al registrar un usuario nuevo: crear su perfil y agregarlo al workspace
-- demo (propietario solo si aún no hay ninguno; si no, operador).
create or replace function public.crear_perfil_y_membresia()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (id, correo, nombre)
  values (
    new.id,
    coalesce(new.email, ''),
    coalesce(new.raw_user_meta_data ->> 'nombre', '')
  )
  on conflict (id) do nothing;

  insert into public.workspace_miembros (workspace_id, usuario_id, rol)
  values (
    '11111111-1111-1111-1111-111111111111',
    new.id,
    case
      when exists (
        select 1 from public.workspace_miembros
        where workspace_id = '11111111-1111-1111-1111-111111111111'
          and rol = 'propietario'
      ) then 'operador'
      else 'propietario'
    end
  )
  on conflict (workspace_id, usuario_id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.crear_perfil_y_membresia();

-- Helpers de autorización usados por las políticas RLS.
create or replace function public.es_miembro(ws uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.workspace_miembros m
    where m.workspace_id = ws and m.usuario_id = auth.uid()
  );
$$;

create or replace function public.rol_en(ws uuid)
returns text
language sql
stable
security definer
set search_path = public
as $$
  select m.rol from public.workspace_miembros m
  where m.workspace_id = ws and m.usuario_id = auth.uid()
  limit 1;
$$;

drop policy if exists "profiles acceso propio" on public.profiles;
create policy "profiles acceso propio"
  on public.profiles for all to authenticated
  using (id = auth.uid()) with check (id = auth.uid());

drop policy if exists "workspaces de mi membresia" on public.workspaces;
create policy "workspaces de mi membresia"
  on public.workspaces for select to authenticated
  using (public.es_miembro(id));

drop policy if exists "miembros visibles" on public.workspace_miembros;
create policy "miembros visibles"
  on public.workspace_miembros for select to authenticated
  using (usuario_id = auth.uid() or public.es_miembro(workspace_id));

-- ---------- workspace_id en tablas operativas ----------

do $$
declare
  v_tabla text;
  v_tablas text[] := array[
    'contactos', 'conversaciones', 'mensajes', 'oportunidades',
    'empresas', 'tareas', 'configuraciones', 'webhook_eventos'
  ];
begin
  foreach v_tabla in array v_tablas loop
    execute format(
      'alter table public.%I add column if not exists workspace_id uuid not null default ''11111111-1111-1111-1111-111111111111''',
      v_tabla
    );
    if not exists (
      select 1 from pg_constraint
      where conname = v_tabla || '_workspace_fk' and contype = 'f'
    ) then
      execute format(
        'alter table public.%I add constraint %I foreign key (workspace_id) references public.workspaces(id) on delete cascade',
        v_tabla, v_tabla || '_workspace_fk'
      );
    end if;
  end loop;
end $$;

-- ---------- Control humano (HITL) ----------

alter table public.conversaciones
  add column if not exists modo_control text not null default 'humano'
    check (modo_control in ('humano', 'copiloto', 'autonomo')),
  add column if not exists motivo_escalamiento text not null default '',
  add column if not exists escalada_en timestamptz;

alter table public.mensajes
  add column if not exists es_borrador boolean not null default false;

-- ---------- Nuevas políticas: solo miembros autenticados ----------
-- Se retiran TODAS las políticas demo de acceso total (anon incluidas).

drop policy if exists "demo_acceso_total_contactos" on public.contactos;
drop policy if exists "demo_acceso_total_contactos_auth" on public.contactos;
drop policy if exists "demo_acceso_total_conversaciones" on public.conversaciones;
drop policy if exists "demo_acceso_total_conversaciones_auth" on public.conversaciones;
drop policy if exists "demo_acceso_total_mensajes" on public.mensajes;
drop policy if exists "demo_acceso_total_mensajes_auth" on public.mensajes;
drop policy if exists "demo_acceso_total_oportunidades" on public.oportunidades;
drop policy if exists "demo_acceso_total_oportunidades_auth" on public.oportunidades;
drop policy if exists "demo_acceso_total_configuraciones" on public.configuraciones;
drop policy if exists "demo_acceso_total_configuraciones_auth" on public.configuraciones;
drop policy if exists "demo_acceso_total_webhook_eventos" on public.webhook_eventos;
drop policy if exists "demo_acceso_total_webhook_eventos_auth" on public.webhook_eventos;
drop policy if exists "demo_acceso_total_empresas" on public.empresas;
drop policy if exists "demo_acceso_total_empresas_auth" on public.empresas;
drop policy if exists "demo_acceso_total_tareas" on public.tareas;
drop policy if exists "demo_acceso_total_tareas_auth" on public.tareas;

do $$
declare
  v_tabla text;
  v_tablas text[] := array[
    'contactos', 'conversaciones', 'mensajes', 'oportunidades',
    'empresas', 'tareas', 'configuraciones', 'webhook_eventos'
  ];
begin
  foreach v_tabla in array v_tablas loop
    execute format($p$
      create policy %I on public.%I for all to authenticated
      using (public.es_miembro(workspace_id))
      with check (public.es_miembro(workspace_id))
    $p$, 'miembros_' || v_tabla, v_tabla);
  end loop;
end $$;
