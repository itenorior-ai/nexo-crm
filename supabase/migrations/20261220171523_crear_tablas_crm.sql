-- Nexo CRM (Fase 011): tablas principales del sistema.
-- Relaciones: un contacto tiene muchas conversaciones y oportunidades;
-- una conversación tiene muchos mensajes. Todo por claves foráneas (id).

create table public.contactos (
  id text primary key,
  nombre text not null,
  correo text not null,
  telefono text not null default '',
  empresa text not null,
  canal_origen text not null,
  etiquetas jsonb not null default '[]'::jsonb,
  notas text not null default '',
  fecha_registro timestamptz not null
);

create table public.conversaciones (
  id text primary key,
  contacto_id text not null references public.contactos (id) on delete cascade,
  canal text not null,
  fecha_ultimo_mensaje timestamptz not null,
  prioridad text not null,
  estado text not null,
  etiquetas jsonb not null default '[]'::jsonb
);

create table public.mensajes (
  id text primary key,
  conversacion_id text not null references public.conversaciones (id) on delete cascade,
  autor text not null check (autor in ('contacto', 'agente')),
  contenido text not null,
  fecha timestamptz not null
);

create table public.oportunidades (
  id text primary key,
  nombre text not null,
  contacto_id text not null references public.contactos (id) on delete cascade,
  valor numeric not null default 0 check (valor >= 0),
  etapa text not null,
  notas text not null default '',
  fecha_creacion timestamptz not null
);

create index idx_conversaciones_contacto on public.conversaciones (contacto_id);
create index idx_mensajes_conversacion on public.mensajes (conversacion_id);
create index idx_oportunidades_contacto on public.oportunidades (contacto_id);

-- Seguridad (RLS): activa en todas las tablas.
alter table public.contactos enable row level security;
alter table public.conversaciones enable row level security;
alter table public.mensajes enable row level security;
alter table public.oportunidades enable row level security;

-- DEMO sin autenticación: rol anónimo con acceso total SOLO para esta fase.
-- ADVERTENCIA: en un sistema real, restringir estas políticas a usuarios
-- autenticados (auth.uid()) y nunca permitir acceso anónimo total.
create policy "demo_acceso_total_contactos"
  on public.contactos for all to anon using (true) with check (true);
create policy "demo_acceso_total_conversaciones"
  on public.conversaciones for all to anon using (true) with check (true);
create policy "demo_acceso_total_mensajes"
  on public.mensajes for all to anon using (true) with check (true);
create policy "demo_acceso_total_oportunidades"
  on public.oportunidades for all to anon using (true) with check (true);
create policy "demo_acceso_total_contactos_auth"
  on public.contactos for all to authenticated using (true) with check (true);
create policy "demo_acceso_total_conversaciones_auth"
  on public.conversaciones for all to authenticated using (true) with check (true);
create policy "demo_acceso_total_mensajes_auth"
  on public.mensajes for all to authenticated using (true) with check (true);
create policy "demo_acceso_total_oportunidades_auth"
  on public.oportunidades for all to authenticated using (true) with check (true);
