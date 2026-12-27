-- NEXO CRM · Fase 3: agentes de IA, registro de ejecuciones (agent_runs)
-- y clasificación/resumen/asignación en conversaciones.
--
-- Las Edge Functions usan service_role y no se ven afectadas por RLS;
-- las políticas de abajo gobiernan el acceso desde el cliente con JWT
-- de usuarios autenticados que son miembros del workspace (helper
-- public.es_miembro de la migración de Fase 2).

-- ---------- 1) Columnas de IA en conversaciones ----------

alter table public.conversaciones
  add column if not exists categoria text not null default '',
  add column if not exists resumen_ia text not null default '',
  add column if not exists asignado_a text not null default '';

-- ---------- 2) Agentes ----------

create table if not exists public.agentes (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null default '11111111-1111-1111-1111-111111111111'
    references public.workspaces (id) on delete cascade,
  nombre text not null,
  descripcion text not null default '',
  instrucciones text not null default '',
  objetivo text not null default '',
  proveedor text not null default 'openrouter',
  modelo text not null default '',
  herramientas jsonb not null default '[]'::jsonb,
  canales jsonb not null default '[]'::jsonb,
  base_conocimiento text not null default '',
  limite_pasos int not null default 5,
  presupuesto_mxn numeric not null default 0,
  estado text not null default 'borrador'
    check (estado in ('borrador', 'activo', 'inactivo')),
  version int not null default 1,
  creada_en timestamptz not null default now(),
  actualizada_en timestamptz not null default now(),
  unique (workspace_id, nombre)
);

-- ---------- 3) Registro de ejecuciones de agentes ----------

create table if not exists public.agente_runs (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null default '11111111-1111-1111-1111-111111111111'
    references public.workspaces (id) on delete cascade,
  agente_id uuid references public.agentes (id) on delete set null,
  conversacion_id text references public.conversaciones (id) on delete set null,
  proveedor text not null default '',
  modelo text not null default '',
  tokens_entrada int not null default 0,
  tokens_salida int not null default 0,
  costo_estimado numeric not null default 0,
  duracion_ms int not null default 0,
  estado text not null default 'ok'
    check (estado in ('ok', 'error', 'omitido')),
  detalle text not null default '',
  creado_en timestamptz not null default now()
);

-- ---------- 4) RLS: acceso total solo para miembros autenticados ----------

alter table public.agentes enable row level security;
alter table public.agente_runs enable row level security;

drop policy if exists "miembros_agentes" on public.agentes;
create policy "miembros_agentes"
  on public.agentes for all to authenticated
  using (public.es_miembro(workspace_id))
  with check (public.es_miembro(workspace_id));

drop policy if exists "miembros_agente_runs" on public.agente_runs;
create policy "miembros_agente_runs"
  on public.agente_runs for all to authenticated
  using (public.es_miembro(workspace_id))
  with check (public.es_miembro(workspace_id));

-- ---------- 5) Seed de agentes del workspace demo ----------
-- Todos en 'borrador' excepto Recepción y Clasificador ('activo').

insert into public.agentes (
  workspace_id,
  nombre,
  descripcion,
  instrucciones,
  objetivo,
  proveedor,
  modelo,
  herramientas,
  canales,
  estado
) values
  (
    '11111111-1111-1111-1111-111111111111',
    'Recepción',
    'Puerta de entrada: saluda, identifica la intención y deriva al agente correcto.',
    'Responde breve y amable, identifica la intención del cliente y deriva al agente correcto. Si no sabes la respuesta, dilo y deja que un asesor revise.',
    'Identificar la intención del cliente y derivarlo al agente adecuado.',
    'openrouter',
    '',
    '["buscar_contactos", "resumen_crm"]'::jsonb,
    '[]'::jsonb,
    'activo'
  ),
  (
    '11111111-1111-1111-1111-111111111111',
    'Ventas',
    'Atiende consultas comerciales y da seguimiento a oportunidades.',
    'Responde sobre precios y productos solo con datos reales del CRM; si no hay datos, deriva a un asesor. No inventes ofertas ni descuentos.',
    'Apoyar consultas comerciales y el seguimiento de oportunidades.',
    'openrouter',
    '',
    '["buscar_contactos", "buscar_oportunidades", "resumen_crm"]'::jsonb,
    '[]'::jsonb,
    'borrador'
  ),
  (
    '11111111-1111-1111-1111-111111111111',
    'Soporte',
    'Recibe problemas, errores y solicitudes de ayuda.',
    'Escucha el problema, pide los datos necesarios sin inventar soluciones confirmadas y escala a un asesor cuando corresponda.',
    'Recibir, registrar y escalar problemas y solicitudes de ayuda.',
    'openrouter',
    '',
    '["buscar_contactos", "buscar_conversaciones", "resumen_crm"]'::jsonb,
    '[]'::jsonb,
    'borrador'
  ),
  (
    '11111111-1111-1111-1111-111111111111',
    'Clasificador',
    'Clasifica mensajes por categoría y prioridad.',
    'Clasifica cada mensaje en una sola categoría (Ventas, Soporte, Facturación, Quejas, Información general, Urgencias u Otros) sin responder al cliente.',
    'Clasificar la categoría de cada conversación entrante.',
    'openrouter',
    '',
    '["clasificar_mensaje", "resumen_crm"]'::jsonb,
    '[]'::jsonb,
    'activo'
  ),
  (
    '11111111-1111-1111-1111-111111111111',
    'Seguimiento',
    'Da seguimiento a conversaciones y oportunidades sin actividad.',
    'Resume el estado, sugiere el siguiente paso y recuerda acciones pendientes sin enviar mensajes sin aprobación.',
    'Detectar conversaciones y oportunidades que necesitan seguimiento.',
    'openrouter',
    '',
    '["buscar_oportunidades", "buscar_tareas", "resumen_crm"]'::jsonb,
    '[]'::jsonb,
    'borrador'
  ),
  (
    '11111111-1111-1111-1111-111111111111',
    'Analista',
    'Consulta y resume datos del CRM para el equipo.',
    'Responde solo con datos del CRM proporcionados, cita totales y coincidencias reales y di claramente cuando un dato no exista; nunca afirmes enviar mensajes a canales externos.',
    'Responder preguntas internas usando solo datos reales del CRM.',
    'openrouter',
    '',
    '["buscar_contactos", "buscar_oportunidades", "buscar_conversaciones"]'::jsonb,
    '[]'::jsonb,
    'borrador'
  ),
  (
    '11111111-1111-1111-1111-111111111111',
    'Orquestador',
    'Coordina a los demás agentes según la intención detectada.',
    'Analiza la intención, elige al agente adecuado (Ventas, Soporte, Clasificador, Seguimiento o Analista) y deriva con un resumen breve.',
    'Coordinar y derivar cada solicitud al agente correcto.',
    'openrouter',
    '',
    '["buscar_contactos", "resumen_crm", "derivar_a_agente"]'::jsonb,
    '[]'::jsonb,
    'borrador'
  )
on conflict (workspace_id, nombre) do nothing;

-- ---------- 6) Supabase Realtime ----------

do $$
declare
  v_tabla text;
begin
  foreach v_tabla in array array[
    'agentes',
    'agente_runs'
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
