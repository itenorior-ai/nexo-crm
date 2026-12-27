# STATUS — NEXO CRM 2.0 (AI Operations Hub)

> Actualizado: 2026-12-27 · Grupo E1601.2 · Programa de IA y Automatización, Top Learning
> (Prof. Kevin Daniel Martínez Orozco)

## Punto de recuperación

- Tag `pre-2.0-fase1-20261227` (= `cac4d34`, publicado en GitHub) creado antes
  de cualquier cambio 2.0.
- Ramas: `main` (producción GitHub Pages) y `chore/vercel-deploy`
  (vínculo con Vercel iniciado por Claude Code; proyecto Vercel `nexo-crm`).

## Decisión de arquitectura (Fase 1)

Se **conserva el stack existente** (Vite + React 19 + TypeScript + CSS propio +
Supabase PostgreSQL/Edge Functions), porque ya funciona, está desplegado y la
propia especificación indica no migrar un stack adecuado. Next.js/Tailwind se
evaluarán en una fase posterior si el crecimiento lo justifica. La evolución
2.0 se construye encima, sin borrar datos ni despliegues existentes.

## Inventario verificado (2026-12-27)

### ✅ Real y probado
- Contactos, conversaciones, mensajes y oportunidades persistentes en Supabase.
- Dashboard con indicadores calculados, pipeline Kanban, búsqueda/filtros.
- Multi-canal (Telegram/WhatsApp/Meta/Web/n8n) a nivel de Edge Functions con
  payloads de ejemplo procesados (contacto + conversación creados).
- API REST `crm-api` con `x-api-key` (401 sin clave / 200 con clave).
- Chatbot grounded (modo local; proveedor IA si hay clave en Supabase Secrets).
- Servidor MCP en `mcp-server/` (12 tools; `resumen_dashboard` probado).
- Publicación en GitHub (repo público) + GitHub Pages (`docs/`).
- Vercel: proyecto vinculado localmente (`.vercel/project.json`, ignorado por git).

### 🟠 Simulado / de demostración (identificado como tal en la UI)
- Mensajes de canales sin credenciales de plataforma: se procesan payloads de
  ejemplo, pero no hay conversación real con un usuario en Telegram/WhatsApp.
- Datos ficticios de demostración (equivaldrán a "Comercial Nova México" al
  normalizar el seed; la demo interna se ampliará en Fase 1).

### ❌ Pendiente (con fase asignada)
| Capacidad | Fase |
|---|---|
| Autenticación de usuarios (Supabase Auth) y roles | 1 ✅ hecho |
| Módulo Empresas y Tareas/Recordatorios | 1 ✅ hecho |
| Supabase Realtime en la bandeja | 1 ✅ hecho |
| Modo oscuro + paleta 2.0 + búsqueda global | 1 ✅ hecho |
| Telegram real bidireccional (token del usuario) | 2 ✅ recepción real verificada (@vtm_clase_bot, 2026-12-27) |
| Aislamiento por workspace + RLS por organización | 2 ✅ hecho (workspace demo único + políticas por membresía) |
| OpenRouter como proveedor IA + agentes (AI Agent Studio) | 3 ✅ clave configurada en Supabase Secrets y probada |
| Human-in-the-loop (modos Humano/Copiloto/Autónomo duros en servidor) | 2 ✅ base en servidor (agentes IA completos en Fase 3) |
| Copiloto con tools + referencias | 3 ✅ v2 (referencias a registros + selector de agente) |
| Workflows n8n JSON (3 flujos) + Automation Center | 4 |
| Pipeline 7 etapas, tareas programadas, reportes | 4 |
| RAG con pgvector + Knowledge Hub | 5 |
| WhatsApp oficial completo, Gmail/IG/FB conectado | 5 |
| MCP remoto con permisos lectura/escritura separados | 5 |
| SLA, auditoría empresarial, control avanzado de costos | 5 |

## Avance por fases

- [x] **Fase 0 (previa):** CRM 1.x funcional en Supabase + integraciones base.
- [x] **Fase 1 — Núcleo funcional:** auth (Supabase Auth email/password + usuario
      demo), empresas, tareas, realtime, modo oscuro + paleta 2.0, búsqueda global,
      pipeline de 7 etapas. Probado E2E (ver `TEST_REPORT.md`). → *completada 2026-12-27*
      Nota: el entorno demo conserva los datos ficticios actuales (la normalización
      de nombre a «Comercial Nova México» queda como pulido menor).
- [x] **Fase 2 — CRM conectado:** GitHub/Vercel verificados y actualizados,
      webhook Telegram real registrado (pendiente 1 mensaje del usuario para
      cerrar el E2E), HITL en servidor (humano/copiloto/autónomo + borradores
      aprobables), aislamiento por workspace con RLS por membresía probado
      con 2 usuarios. → *completada 2026-12-27 (salvo el mensaje real)*
- [x] **Fase 3 — CRM inteligente:** cadena de proveedores (OpenRouter → Claude →
      ChatGPT → local) sin clave aún (modo local activo y etiquetado), copiloto v2
      con selector de agente y referencias, AI Agent Studio (7 agentes CRUD +
      registro de ejecuciones en `agente_runs`), clasificación automática validada
      en el webhook de Telegram, y envío real desde la bandeja (`enviar-respuesta`
      con JWT) comprobado contra Telegram real. → *completada 2026-12-27*
      IA real activa con OpenRouter (`openai/gpt-4o-mini`).
- [ ] **Fase 4 — Automatización y ventas:** desplegado y API probada;
      **pendiente revisar la interfaz con sesión y ejecutar los flujos en n8n**. Incluye API de tareas y
      `/clasificar`, 3 flujos n8n (`automatizaciones/`, sin ejecutar en n8n),
      pantalla Automatización, reportes con exportación CSV, 2 herramientas MCP,
      7 etapas también en el servidor y el chatbot exige sesión o `x-api-key`
      (antes respondía con datos del CRM usando solo la clave pública).

## Telegram (mejoras 2026-12-27)
- El navegador ya solo guarda lo que cambia: no borra mensajes recién llegados.
- La bandeja se refresca además cada 10 s por si el canal en vivo se corta.
- Updates repetidos ignorados; fotos y audios quedan anotados.
- Los borradores del modo Copiloto se revisan y envían desde la bandeja.
- El bot usa los últimos 10 mensajes como contexto, muestra "escribiendo…",
  escala quejas y urgencias a una persona y no envía si alguien tomó el control.
- **Pendiente:** hay una copia antigua del CRM abierta que borra mensajes
  nuevos. Cerrar las pestañas viejas (incluido OpenCode) y repetir la prueba
  de varios mensajes, que no se pudo completar.

## Reglas de honestidad operativa
- Nada se marca "conectado" sin comprobación real (estados de canal).
- Las credenciales viven en Supabase Secrets / `.env.local` (git-ignorado),
  nunca en el frontend ni en el repo.
- Cada fase termina con pruebas ejecutadas (`TEST_REPORT.md`), commit y push.
