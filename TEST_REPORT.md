# TEST_REPORT — NEXO CRM 2.0

> Última actualización: 2026-12-27 (Fase 1). Nada se declara probado sin evidencia ejecutada.

| # | Prueba | Esperado | Obtenido | Estado | Evidencia |
|---|---|---|---|---|---|
| 1 | Compilación (`npm run build`, incluye `tsc -b`) | Sin errores | OK (solo aviso de tamaño de chunk) | ✅ Pasa | Salida de build 2026-12-27 |
| 2 | Login con usuario demo (`demo@nexo.ejemplo`) | Entra al CRM, muestra Inicio | Sesión iniciada; menú y badge Supabase visibles | ✅ Pasa | Navegador integrado (localhost) |
| 3 | Sin sesión → puerta de login | No muestra la app | Pantalla de login | ✅ Pasa | Navegador (antes de login y tras logout) |
| 4 | Logout | Vuelve a login | `Iniciar sesión` visible tras cerrar sesión | ✅ Pasa | Navegador |
| 5 | Crear Empresa desde UI | Aparece en lista y persiste | Fila visible; REST `empresas = 13` (12 del seed + 1 prueba) | ✅ Pasa | UI + conteo REST |
| 6 | Crear Tarea desde UI | Aparece y persiste tras recargar | Visible tras F5 (lee de Supabase); REST `tareas = 1` | ✅ Pasa | UI + recarga + REST |
| 7 | Contactos persisten tras recargar | 12 contactos | 12 tras recarga, badge Supabase | ✅ Pasa | Navegador + REST previo |
| 8 | Realtime sin recargar | Mensaje insertado por REST aparece en bandeja | `PRUEBA-REALTIME-F1` visible sin recargar; luego borrado (204) | ✅ Pasa | Navegador + REST |
| 9 | Modo oscuro | `data-tema=oscuro` al alternar | `oscuro` tras clic en «Modo oscuro» | ✅ Pasa | Navegador (DOM) |
| 10 | Webhook Telegram duplicado (mismo chat 2×) | No crea contacto/conversación duplicados | Mismo `contactoId` y `conversacionId` en ambos POST; limpieza 200 | ✅ Pasa (contacto/conv) | Script terminal contra Edge Function |
| 11 | Dedup por `update_id` de Telegram | Update repetido no se guarda 2× | El repetido se ignora (webhook en producción) | ✅ Pasa | Script contra producción |
| 12 | API rechaza credenciales inválidas | 401 sin `x-api-key` | 401 sin clave / 200 con clave (sesión anterior) | ✅ Pasa | Pruebas de integración 2026-12-20 |
| 13 | Telegram real bidireccional | Mensaje real recibido y respondido en Telegram | Sin token de bot del usuario: no ejecutable aún | ⏳ Bloqueada | Requiere `TELEGRAM_BOT_TOKEN` |
| 14 | Aislamiento entre workspaces | Usuario A no ve datos de B | Workspace demo + `es_miembro()` en RLS; usuario aislado ve 0 (ver #23) | ✅ Pasa | Navegador (Fase 2) |
| 15 | Operador no ejecuta acciones de admin | Permiso denegado por rol | Roles/audit aún no implementados (Fase 2); existe Auth (Fase 1) | ❌ Pendiente | STATUS.md |
| 16 | Control humano bloquea IA | Agente no envía tras escalamiento | Modo releído en servidor en cada webhook; escenario completo ✅ (ver #22) | ✅ Pasa (base) | Script terminal (Fase 2) |
| 17 | Secretos fuera del frontend/repo | `.env.local` ignorado; claves solo en Secrets | `git check-ignore` OK para `.env.local` y `.vercel`; Vercel env cifrado | ✅ Pasa | Terminal |
| 18 | Despliegue Vercel (producción) | URL pública sirve la versión Fase 1 | Ready; alias `nexo-crm-wheat.vercel.app` sirve asset nuevo y puerta de login, sin errores | ✅ Pasa | `vercel ls/inspect` + navegador |
| 19 | Despliegue GitHub Pages | Sirve la versión Fase 1 | HTTP 200 con asset nuevo (`BBu0AtRE`) | ✅ Pasa | curl |
| 20 | Webhook Telegram registrado | URL apunta a la Edge Function, sin errores | `getWebhookInfo`: URL correcta, pending 0, `last_error_message: None` | ✅ Pasa | API de Telegram (terminal) |
| 21 | Telegram real bidireccional | Mensaje real recibido y respuesta visible en Telegram | ✅ Recepción real: mensaje del usuario vía @vtm_clase_bot guardado (27-dic-2026 09:58 CST, conv. Abierta) y visible en bandeja. Respuesta automática no aplica: modo humano por diseño HITL | ✅ Pasa (recepción) | crm-api + navegador |
| 22 | HITL: humano bloquea respuesta automática | En modo humano no hay mensaje del agente nuevo | Escenario 8 pasos: humano→autónomo(agente creado)→copiloto(borrador `es_borrador=true`)→aprobación→humano (agentes 2→2) | ✅ Pasa | Script terminal vs Edge Functions |
| 23 | Aislamiento entre workspaces | Usuario de otro workspace ve 0 datos del demo | `aislamiento@nexo.ejemplo`: panel en 0 y aviso de aislamiento; demo vuelve a 12 | ✅ Pasa | Navegador (2 sesiones) |
| 24 | MCP tras RLS estricta | `resumen_dashboard` con service_role | Devuelve totales reales (12 contactos, $419,000) | ✅ Pasa | Handshake MCP por terminal |
| 25 | Respuesta manual API → Telegram | Agente vía `crm-api` intenta entrega | 201 con `enviadoTelegram:false` esperado (chat ficticio 999000444) | ✅ Pasa (código) | Script terminal |
| 26 | Envío real CRM → Telegram (función `enviar-respuesta` con JWT) | Mensaje del CRM llega al Telegram del usuario | 201 `enviado:true` "Enviado por Telegram" al chat real; rol/membresía validados en servidor | ✅ Pasa | Script terminal + Telegram del usuario |
| 27 | Responder desde la bandeja (UI) | La respuesta escrita en la UI se entrega por Telegram | Mensaje de prueba de la bandeja visible en BD (autor agente) con entrega a Telegram | ✅ Pasa | Navegador + crm-api |
| 28 | Clasificación automática | Mensaje de cotización → categoría Ventas en BD | Webhook simulado: `categoria: Ventas` en respuesta y guardada en BD | ✅ Pasa | Script terminal |
| 29 | Agent Studio: agentes BD | 7 agentes semilla visibles | Recepción y Clasificador `activo`, resto `borrador`; tabla en UI | ✅ Pasa | REST + navegador |
| 30 | Registro de ejecuciones IA | Cada llamada IA/local deja rastro en `agente_runs` | Run `omitido` (sin claves IA) con detalle de costo no calculado | ✅ Pasa | REST (service role) |
| 31 | Copiloto/chatbot y clasificación con OpenRouter | Responden vía OpenRouter | `fuente: openrouter` / `ia` (`openai/gpt-4o-mini`); corregido el conteo por etapa del chatbot | ✅ Pasa | Script contra producción |
| 32 | Fase 4: compilación (app, MCP) y `deno check` (crm-api, chatbot) | Sin errores | OK | ✅ Pasa | Terminal |
| 33 | Fase 4: pantalla Automatización y Reportes en modo local | Se muestran sin errores de consola | OK (no se probó guardar ni exportar) | ✅ Pasa (visual) | Navegador |
| 34 | Fase 4 desplegada: tareas, clasificar, borrador, categoría/responsable, etapa Cotización y chatbot protegido (401 con clave pública, 200 con `x-api-key`) | Responden según contrato | 14 de 14 comprobaciones | ✅ Pasa | Script contra producción |
| 36 | Producción en Vercel tras el despliegue | Carga y, con sesión, muestra lo nuevo | Carga la pantalla de login; falta revisar con sesión iniciada | ⏳ Pendiente | Navegador |
| 35 | Flujos n8n | Importan y ejecutan | Solo validado el JSON y sus conexiones | ⏳ Pendiente | — |
| 37 | Guardado desde el navegador no borra mensajes recién llegados | Solo escribe lo cambiado en pantalla | 5 de 5 casos con base simulada | ✅ Pasa | Script Node |
| 38 | Foto recibida por Telegram (update simulado) | Aparece anotada en la conversación | `[Foto recibido en Telegram] mi foto` | ✅ Pasa | Script contra producción |
| 39 | Telegram ida y vuelta en la versión publicada en Vercel | Llega al CRM y la respuesta llega a Telegram | Confirmado por la usuaria del proyecto | ✅ Pasa | Prueba manual |
| 40 | Webhook en Vercel registrado (`setWebhook` / `getWebhookInfo`) | URL de producción, sin errores | URL correcta, pendientes 0, sin `last_error_message`, IP 216.198.79.195 | ✅ Pasa | API de Telegram |
| 41 | Batería del endpoint: 40 salud, 30 sin secret, 30 secret falso | 200 / 401 / 401 | 100 de 100 | ✅ Pasa | Script contra producción |
| 42 | Update firmado → Vercel → Supabase → respuesta por Telegram | 200 y respuesta entregada | 200 en 0.47 s; Telegram 200, `message_id` 14 | ✅ Pasa | `webhook_eventos` |
| 43 | Responder desde la bandeja en Vercel | Llega a Telegram | «Enviado por Telegram», evento `respuesta_enviada` | ✅ Pasa | Navegador + `webhook_eventos` |
| 44 | Mensaje escrito en la app de Telegram a través del webhook nuevo | Entra y recibe respuesta | Falta que la usuaria envíe uno | ⏳ Pendiente | — |

## Notas
- Usuario demo de pruebas: `demo@nexo.ejemplo` (confirmado por Admin API; su
  contraseña vive únicamente en `.env.local` → `AUTH_DEMO_PASSWORD`).
- Datos de prueba creados durante las pruebas (empresa/tarea «Fase 1») se
  conservan como evidencia visible en la demo; los mensajes/webhooks de
  prueba se limpiaron.
