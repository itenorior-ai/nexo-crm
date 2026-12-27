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
| 11 | Dedup por `update_id` de Telegram | Mensaje repetido exacto no se guarda 2× | No implementado aún: el 2º POST agrega otro mensaje igual | ❌ Pendiente | Observado en prueba #10 |
| 12 | API rechaza credenciales inválidas | 401 sin `x-api-key` | 401 sin clave / 200 con clave (sesión anterior) | ✅ Pasa | Pruebas de integración 2026-12-20 |
| 13 | Telegram real bidireccional | Mensaje real recibido y respondido en Telegram | Sin token de bot del usuario: no ejecutable aún | ⏳ Bloqueada | Requiere `TELEGRAM_BOT_TOKEN` |
| 14 | Aislamiento entre workspaces | Usuario A no ve datos de B | Modelo workspace aún no implementado (Fase 2); RLS demo por rol | ❌ Pendiente | STATUS.md |
| 15 | Operador no ejecuta acciones de admin | Permiso denegado por rol | Roles/audit aún no implementados (Fase 2); existe Auth (Fase 1) | ❌ Pendiente | STATUS.md |
| 16 | Control humano bloquea IA | Agente no envía tras escalamiento | HITL en servidor es Fase 3 | ❌ Pendiente | STATUS.md |
| 17 | Secretos fuera del frontend/repo | `.env.local` ignorado; claves solo en Secrets | `git check-ignore` OK para `.env.local` y `.vercel`; Vercel env cifrado | ✅ Pasa | Terminal |
| 18 | Despliegue Vercel (producción) | URL pública sirve la versión Fase 1 | Ready; alias `nexo-crm-wheat.vercel.app` sirve asset nuevo y puerta de login, sin errores | ✅ Pasa | `vercel ls/inspect` + navegador |
| 19 | Despliegue GitHub Pages | Sirve la versión Fase 1 | HTTP 200 con asset nuevo (`BBu0AtRE`) | ✅ Pasa | curl |

## Notas
- Usuario demo de pruebas: `demo@nexo.ejemplo` (confirmado por Admin API; su
  contraseña vive únicamente en `.env.local` → `AUTH_DEMO_PASSWORD`).
- Datos de prueba creados durante las pruebas (empresa/tarea «Fase 1») se
  conservan como evidencia visible en la demo; los mensajes/webhooks de
  prueba se limpiaron.
