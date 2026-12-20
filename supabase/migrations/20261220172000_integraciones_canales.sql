-- Nexo CRM: integraciones y canales (fase demo).
-- Añade: canal_ids en contactos, configuración n8n, registro de eventos
-- webhook y notificación automática a n8n vía pg_net.

-- 1) Mapa canal -> id externo en cada contacto.
--    Claves habituales: Telegram (chat_id), WhatsApp (wa_id),
--    Instagram (igsid), Facebook (psid), Web (sessionId).
alter table public.contactos
  add column if not exists canal_ids jsonb not null default '{}'::jsonb;

create index if not exists idx_contactos_canal_ids
  on public.contactos using gin (canal_ids);

-- 2) Configuraciones clave/valor (p. ej. clave 'n8n' con {"url": ..., "secreto": ...}).
create table if not exists public.configuraciones (
  clave text primary key,
  valor jsonb not null,
  actualizado_en timestamptz not null default now()
);

-- 3) Registro de eventos recibidos por los webhooks (auditoría demo).
create table if not exists public.webhook_eventos (
  id uuid primary key default gen_random_uuid(),
  canal text not null,
  tipo text not null,
  payload jsonb not null default '{}'::jsonb,
  creado_en timestamptz not null default now()
);

create index if not exists idx_webhook_eventos_canal_creado
  on public.webhook_eventos (canal, creado_en desc);

-- 4) Seguridad (RLS): activa en ambas tablas.
alter table public.configuraciones enable row level security;
alter table public.webhook_eventos enable row level security;

-- DEMO sin autenticación: rol anónimo con acceso total SOLO para esta fase.
-- ADVERTENCIA: en un sistema real, restringir estas políticas a usuarios
-- autenticados (auth.uid()) y nunca permitir acceso anónimo total.
-- En particular, configuraciones puede guardar secretos (webhook de n8n):
-- nunca exponerla a anon en producción.
drop policy if exists "demo_acceso_total_configuraciones" on public.configuraciones;
drop policy if exists "demo_acceso_total_configuraciones_auth" on public.configuraciones;
drop policy if exists "demo_acceso_total_webhook_eventos" on public.webhook_eventos;
drop policy if exists "demo_acceso_total_webhook_eventos_auth" on public.webhook_eventos;

create policy "demo_acceso_total_configuraciones"
  on public.configuraciones for all to anon using (true) with check (true);
create policy "demo_acceso_total_configuraciones_auth"
  on public.configuraciones for all to authenticated using (true) with check (true);
create policy "demo_acceso_total_webhook_eventos"
  on public.webhook_eventos for all to anon using (true) with check (true);
create policy "demo_acceso_total_webhook_eventos_auth"
  on public.webhook_eventos for all to authenticated using (true) with check (true);

-- 5) Notificación a n8n con pg_net.
--    Disponible en Supabase. Ejemplo de configuración:
--      insert into public.configuraciones (clave, valor)
--      values ('n8n', '{"url": "https://...", "secreto": "..."}'::jsonb)
--      on conflict (clave) do update set valor = excluded.valor,
--        actualizado_en = now();
create extension if not exists pg_net with schema extensions;

create or replace function public.notificar_n8n()
returns trigger
language plpgsql
security definer
set search_path to ''
as $$
declare
  v_config jsonb;
  v_url text;
begin
  select valor into v_config
  from public.configuraciones
  where clave = 'n8n';

  if not found then
    return new;
  end if;

  v_url := coalesce(v_config ->> 'url', '');
  if btrim(v_url) = '' then
    return new;
  end if;

  begin
    perform net.http_post(
      url := v_url,
      body := pg_catalog.jsonb_build_object(
        'tabla', TG_TABLE,
        'registro', pg_catalog.to_jsonb(NEW)
      ),
      headers := pg_catalog.jsonb_build_object(
        'Content-Type', 'application/json',
        'x-webhook-secret', coalesce(v_config ->> 'secreto', '')
      )
    );
  exception when others then
    -- La notificación nunca debe romper la inserción del mensaje/oportunidad.
    raise warning 'notificar_n8n: fallo al notificar a n8n (%): %', TG_TABLE, sqlerrm;
  end;

  return new;
end;
$$;

drop trigger if exists trg_notificar_n8n_mensajes on public.mensajes;
create trigger trg_notificar_n8n_mensajes
  after insert on public.mensajes
  for each row execute function public.notificar_n8n();

drop trigger if exists trg_notificar_n8n_oportunidades on public.oportunidades;
create trigger trg_notificar_n8n_oportunidades
  after insert or update of etapa on public.oportunidades
  for each row execute function public.notificar_n8n();
