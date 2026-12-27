# Nexo CRM — Fase 011 (primera versión local)

## ¿Qué es este proyecto?

**Nexo CRM** es una aplicación web funcional para centralizar la información de
clientes de una empresa ficticia: contactos, conversaciones simuladas de varios
canales y oportunidades comerciales con su pipeline de ventas.

Es la **primera versión** del sistema: funciona 100% en tu navegador, sin
servidores ni cuentas. Sirve como base para crecer en las próximas clases.

## ¿Qué problema resuelve?

En una empresa pequeña la información de clientes suele estar repartida en
notas, chats personales y hojas de cálculo. Nexo CRM reúne en un solo lugar:

- Quiénes son los clientes y prospectos (contactos).
- Qué les hemos respondido y en qué estado está cada conversación.
- Qué oportunidades comerciales están abiertas, por cuánto dinero y en qué
  etapa van.

## Tecnologías utilizadas

| Tecnología | Para qué |
|---|---|
| React + TypeScript | Interfaz y tipos de datos validados |
| Vite | Servidor de desarrollo y compilación rápida |
| CSS (sin librerías) | Diseño sobrio y adaptable, en `src/index.css` |
| LocalStorage | Guardar los datos en tu navegador (sin base de datos externa) |

No se usa ninguna librería de interfaz ni servicios externos en esta fase.
Para aprender sobre terminología usada: *Vite* levanta la app en tu máquina;
*TypeScript* evita errores de tipos (por ejemplo, guardar texto donde va un
número); *localStorage* es un espacio de almacenamiento que cada navegador
ofrece a las páginas.

## Cómo está organizado

```
CRM/
├── index.html               # Página raíz (título en español)
├── package.json             # Dependencias y comandos (scripts)
└── src/
    ├── main.tsx             # Punto de entrada: monta la app
    ├── App.tsx              # Shell: menú lateral, encabezado y estado global
    ├── index.css            # Todos los estilos (layout, tarjetas, badges…)
    ├── types/
    │   └── index.ts         # Modelos: Contact, Conversation, Message, Opportunity
    ├── services/
    │   └── storage.ts       # Lectura/escritura en localStorage (separado de la UI)
    ├── data/
    │   └── seed.ts          # Datos ficticios iniciales (12 contactos, 10 conversaciones, 8 oportunidades)
    └── components/
        ├── Dashboard.tsx    # Panel general (indicadores calculados, nada fijo)
        ├── Contacts.tsx     # Gestión de contactos (CRUD + validaciones)
        ├── Conversations.tsx# Bandeja de conversaciones simuladas
        └── Pipeline.tsx     # Tablero Kanban de oportunidades comerciales
```

**Idea clave del diseño:** `storage.ts` es el único lugar que habla con
`localStorage`. La interfaz recibe datos y devuelve cambios ya terminados.
Mañana, sustituir el almacenamiento local por una base de datos real solo
requerirá tocar ese servicio, no rehacer las pantallas.

### Modelos de datos (resumen)

- `Contact`: id, nombre, correo, teléfono, empresa, canal de origen,
  etiquetas, notas y fecha de registro.
- `Conversation`: id, `contactoId` (a qué contacto pertenece), canal,
  historial de `Message[]`, fecha del último mensaje, prioridad, estado
  (Abierta / Pendiente / Resuelta) y etiquetas.
- `Message`: id, autor (`contacto` o `agente`), contenido y fecha.
- `Opportunity`: id, nombre, `contactoId`, valor estimado (MXN), etapa
  (Nuevo prospecto → Contactado → En negociación → Ganado / Perdido), notas
  y fecha de creación.

Un contacto puede tener varias conversaciones y oportunidades; las relaciones
se hacen por `contactoId`, sin duplicar datos del contacto.

## Cómo iniciar la aplicación

Necesitas **Node.js** (incluye `npm`). Verificación ya realizada en esta
máquina: Node v26.13.0 y npm 11.20.0.

Desde la terminal, dentro de esta carpeta (`CRM`):

```bash
npm install   # solo la primera vez: descarga las dependencias
npm run dev   # arranca la aplicación
```

Vite te mostrará una dirección como `http://localhost:5173/`.
Ábrela en tu navegador. Para detener el servidor: `Ctrl + C` en la terminal.

> **Aviso sobre el puerto:** si `5173` está ocupado, Vite usa el siguiente
> libre (5174, 5175…) y lo imprime en la terminal. Usa la dirección que
> muestre tu terminal.

## Cómo se conserva la información

- Al abrir la app por primera vez se cargan los datos ficticios de ejemplo
  (12 contactos, 10 conversaciones y 8 oportunidades).
- Cada cambio (crear/editar contacto, responder una conversación, cambiar una
  etapa…) se guarda automáticamente en `localStorage` del navegador con la
  clave `nexo-crm-data-v1`.
- Al recargar o cerrar y volver a abrir, tus datos **siguen ahí**. Los datos
  de ejemplo **no vuelven a cargarse** sobre tus registros.
- Si el navegador no puede leer/escribir, la app muestra un mensaje de error
  en pantalla y conserva una copia de seguridad del dato dañado en la clave
  `nexo-crm-data-v1-respaldo` (no borra en silencio).
- Borrar el historial/datos del sitio en el navegador elimina los datos
  locales: en ese caso la app volverá a cargar los datos de ejemplo.

## Cómo comprobar que funciona

1. `npm run build` debe terminar sin errores (compilación de producción).
2. En el Panel general verás 6 indicadores calculados desde los datos.
3. Crea un contacto nuevo: el total del panel aumenta y el contacto aparece
   en la lista de Contactos.
4. Recarga la página (F5): el contacto sigue ahí.
5. En Conversaciones, responde un mensaje: aparece en el historial con fecha
   y hora; cambia el estado a Resuelta y el panel lo refleja.
6. En Oportunidades, crea una oportunidad y muévela de etapa con el selector
   de la tarjeta: el tablero y los indicadores se actualizan al instante.
7. Intenta registrar un contacto con un correo ya existente: la app lo
   impide y explica por qué.

## Limitaciones de esta versión (Fase 011)

- **Modo demostración local:** no hay envío real de mensajes. WhatsApp,
  Instagram, Facebook, Telegram y correo son canales *simulados*.
- **Persistencia:** si Supabase está configurado (`.env.local`), los datos
  viven en la nube y se comparten entre dispositivos; si no, quedan solo en
  este navegador (localStorage, ver "Cómo se conserva la información").
- Sin autenticación (cualquier persona con acceso al navegador ve los datos),
  sin permisos por rol y sin respaldo en la nube.
- El borrado de un contacto también elimina sus conversaciones y
  oportunidades asociadas (no hay papelera ni recuperación).
- El diseño es funcional y responsive, pensado para aprender la arquitectura;
  el pulido visual fino es trabajo de fases posteriores.

## Qué se agregará después (fuera de esta fase)

- Integraciones reales (WhatsApp/Telegram/Instagram/Facebook) vía APIs.
- Automatizaciones con n8n y agentes de IA.
- Base de datos real (p. ej. Supabase) cambiando solo `services/storage.ts`.
- Autenticación de usuarios y despliegue público cuando corresponda.

## Base de datos: Supabase (PostgreSQL en la nube)

- **Proyecto:** `nexo-crm` (ref `cozberbaojutbblnbjgc`, región `us-east-1`)
  → https://supabase.com/dashboard/project/cozberbaojutbblnbjgc
- **Tablas:** `contactos`, `conversaciones`, `mensajes`, `oportunidades`
  (relacionadas por claves foráneas; ver
  `supabase/migrations/20261220171523_crear_tablas_crm.sql`).
- **Conexión:** `src/services/supabase.ts` usa `@supabase/supabase-js` con la
  URL y la clave pública *anon* de `.env.local` (`VITE_SUPABASE_URL`,
  `VITE_SUPABASE_ANON_KEY`; plantilla en `.env.example` — ese archivo con
  secretos reales **no** se sube a git).
- Al abrir la app: si Supabase responde, los datos se leen de la nube (y si la
  base está vacía, se siembran los datos ficticios ahí). Si no responde o no
  hay configuración, la app continúa con localStorage y avisa en pantalla.

Comandos CLI utilizados para crear todo (desde la carpeta del proyecto):

```bash
npm install -D supabase            # CLI local del proyecto (npx supabase)
npx supabase init                  # crea supabase/config.jsonc y migraciones/
npx supabase migration new crear_tablas_crm
npx supabase projects create nexo-crm --org-id <ORG_ID> --region us-east-1 --db-password <secreto>
npx supabase link --project-ref <REF>
npx supabase db push --remote      # aplica las migraciones en la nube
npx supabase projects api-keys --project-ref <REF>   # clave anon -> .env.local
```

Para cambiar el esquema en el futuro: crea otra migración
(`npx supabase migration new <nombre>`, edita el SQL) y vuelve a ejecutar
`npx supabase db push --remote`.

> ⚠️ **Seguridad (demo):** las políticas RLS actuales permiten acceso total
> al rol anónimo porque aún no hay autenticación de usuarios. Cualquiera con
> la URL pública podría leer/modificar los datos. En un sistema real hay que
> restringirlas a usuarios autenticados. La contraseña de la base vive solo
> en `.env.local` (ignorado por git), nunca en el repositorio.

## Integraciones (canales, API, MCP y chatbot IA)

La app tiene dos secciones nuevas:

### 1. Integraciones
URLs de webhook (base `https://cozberbaojutbblnbjgc.supabase.co/functions/v1`):

| Canal | Función | Secreto en Supabase Secrets |
|---|---|---|
| Telegram | URL pública: `https://nexo-crm-wheat.vercel.app/api/telegram/webhook` (reenvía a `telegram-webhook`) | `TELEGRAM_BOT_TOKEN` y `TELEGRAM_SECRET_TOKEN` en Supabase; `TELEGRAM_SECRET_TOKEN` también en Vercel. Rotación: ver `api/telegram/webhook.ts` |
| WhatsApp | `whatsapp-webhook` | `META_VERIFY_TOKEN`, `META_ACCESS_TOKEN` (opc.) |
| Facebook / Instagram | `meta-webhook?canal=facebook\|instagram` | `META_VERIFY_TOKEN`, `META_ACCESS_TOKEN` (opc.) |
| Página web | `web-webhook` | — (POST `{nombre, mensaje, correo?, sessionId?}`) |
| n8n (entrante) | `n8n-webhook` | header `x-webhook-secret` = `WEBHOOK_SECRET` |
| API REST | `crm-api` | header `x-api-key` = `CRM_API_KEY` |

- **API REST** (`crm-api`): `GET/POST/PATCH/DELETE /contactos`,
  `GET /conversaciones`, `POST /conversaciones/mensaje`, `GET/POST/PATCH
  /oportunidades`, `GET /resumen`. Sin la clave responde `401`.
- **n8n saliente:** si existe en `configuraciones` la clave `n8n` con
  `{"url": "...", "secreto": "..."}`, un trigger con `pg_net` avisará a esa
  URL en cada mensaje nuevo y cambio de etapa de oportunidad.
- **Agentes IA:** el chatbot usa **Claude** si existe `ANTHROPIC_API_KEY`,
  si no **ChatGPT** si existe `OPENAI_API_KEY`, y si no hay ninguna clave,
  un responder local. **Muse de Meta** queda previsto como proveedor
  cuando exista su API/clave. Las claves viven solo en Supabase Secrets
  (`npx supabase secrets set ANTHROPIC_API_KEY=...`), nunca en el frontend.

> Para recibir mensajes reales de Telegram/WhatsApp/Meta faltan **tus**
> cuentas y tokens de esas plataformas (crear el bot/app y pegar el token
> como secreto). El código, las rutas y la verificación de webhooks ya
> están desplegados y probados con payloads de ejemplo.

### 2. Chatbot IA (solo responde con este CRM)
Sección **Chatbot IA**: contesta únicamente con contactos, conversaciones y
oportunidades guardados en Supabase (recupera coincidencias y las pasa al
modelo con instrucción estricta de no inventar; sin clave de IA usa una
plantilla local con los mismos datos). Si algo no está en el CRM, lo dice.

### Servidor MCP (`mcp-server/`)
Servidor MCP (stdio) con 12 herramientas del CRM para Claude, ChatGPT y
otros clientes compatibles. Ver `mcp-server/README.md` (configuración JSON
incluida). Resumen rápido:

```bash
cd mcp-server && npm install && npm run build
# SUPABASE_URL y SUPABASE_SERVICE_ROLE_KEY (o ANON) en el entorno del cliente MCP
```

## Publicación en GitHub (repo público + página pública)

- **Repositorio:** https://github.com/itenorior-ai/nexo-crm
- **Página pública (GitHub Pages):** https://itenorior-ai.github.io/nexo-crm/

La página se sirve desde la carpeta `docs/` de la rama `main` (es la
compilación de producción: el resultado de `npm run build` copiado a `docs/`).
Por eso Vite usa `base: './'` en `vite.config.ts` (rutas relativas, para que
funcione bajo el subdirectorio `/nexo-crm/`).

**Para publicar una nueva versión** después de cambiar código:

```bash
npm run build
rm -rf docs && cp -r dist docs
git add docs && git commit -m "Actualizar sitio publicado" && git push
```

> Nota de aprendizaje: la alternativa moderna es desplegar con GitHub Actions
> (`.github/workflows/deploy.yml`), pero requiere que el token de `gh` tenga
> el permiso `workflow` (`gh auth refresh -h github.com -s workflow`). Sin ese
> permiso GitHub rechaza subir archivos de workflow; por eso esta publicación
> usa el método `docs/`, que no lo necesita.

## Comandos útiles

```bash
npm install     # instalar dependencias (primera vez)
npm run dev     # desarrollo local en http://localhost:5173
npm run build   # compilación de producción (verificación)
npm run preview # ver la compilación localmente tras el build
```
