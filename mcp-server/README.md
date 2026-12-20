# Servidor MCP del CRM

Servidor **MCP por stdio** en TypeScript que expone el CRM (Supabase) como
herramientas para asistentes de IA: Claude Code, Claude Desktop, ChatGPT
(conector MCP) y cualquier otro cliente compatible con
[Model Context Protocol](https://modelcontextprotocol.io).

Con esto, en lugar de abrir el CRM a mano, le puedes pedir al asistente
cosas como:

- «¿Cuántas conversaciones hay abiertas?»
- «Busca a la empresa Acme y dime qué oportunidades tiene.»
- «Responde en la conversación X que mañana a las 10 le marcamos.»
- «Pasa la oportunidad Y a “En negociación”.»

## ¿Qué es MCP, en simple?

MCP (Model Context Protocol) es un protocolo estándar para conectar un
asistente de IA con programas externos. La idea es:

- El **servidor MCP** (este programa) ofrece **herramientas** (funciones con
  nombre y parámetros descritos): por ejemplo `listar_contactos`.
- El **cliente MCP** (Claude Code, Claude Desktop, ChatGPT…) se conecta al
  servidor, pregunta qué herramientas existen (`tools/list`) y, cuando el
  usuario lo pide, invoca la herramienta adecuada.
- Este servidor usa transporte **stdio**: el cliente lo arranca como un
  proceso local y se comunica con él por su entrada/salida estándar
  (stdin/stdout). Por eso el servidor **no** imprime nada por stdout que no
  sea el protocolo: los avisos van a stderr.

Las respuestas de las herramientas son texto JSON con el resultado.

## Variables de entorno

El servidor lee estas variables del entorno del proceso (las define el
cliente MCP en su configuración, ver ejemplos abajo):

| Variable                        | Requerida | Descripción                                                                 |
| ------------------------------- | --------- | --------------------------------------------------------------------------- |
| `SUPABASE_URL`                  | Sí        | URL del proyecto, p. ej. `https://tu-proyecto.supabase.co`.                 |
| `SUPABASE_SERVICE_ROLE_KEY`     | Preferida | Clave `service_role`: acceso total, **solo lado servidor local**.           |
| `SUPABASE_ANON_KEY`             | Respaldo  | Clave pública `anon`, si no tienes la de `service_role` a mano.             |
| `CRM_API_KEY`                   | No        | Opcional. No es necesaria si el servidor usa Supabase directo.             |

### ¿Dónde obtenerlas?

1. Abre tu proyecto en [Supabase](https://supabase.com/dashboard).
2. Ve a **Settings → API** (o **Project Settings → API**).
3. Copia la **Project URL** (`SUPABASE_URL`) y las claves:
   - `anon` / `publishable` → `SUPABASE_ANON_KEY`
   - `service_role` / `secret` → `SUPABASE_SERVICE_ROLE_KEY`

Si falta `SUPABASE_URL` o ambas claves, el servidor **arranca igual** y
responde al handshake de MCP (`tools/list` funciona siempre); cada
herramienta devuelve entonces el texto de error claro:

> Configura SUPABASE_URL y SUPABASE_SERVICE_ROLE_KEY (o SUPABASE_ANON_KEY)
> en el entorno del servidor MCP.

## Cómo correrlo

Requisitos: Node.js 18+ (y npm).

```bash
cd mcp-server
npm install
npm run build   # compila TypeScript -> dist/index.js
npm start       # node dist/index.js (espera comunicación por stdin)
```

Notas:

- `start` no abre ningún puerto: es un proceso stdio que espera a que un
  cliente MCP lo arranque y le hable. Que se quede «colgado» en la terminal
  es lo normal.
- `npm run dev` hace lo mismo, pero compilando antes
  (`tsc && node dist/index.js`).

## Configuración en cada cliente

Sustituye `/ruta/a/CRM/mcp-server/dist/index.js` por la ruta real en tu
máquina (ruta absoluta) y rellena tus valores de Supabase.

### Claude Code (`.mcp.json` en la raíz del proyecto)

```json
{
  "mcpServers": {
    "crm": {
      "command": "node",
      "args": ["/ruta/a/CRM/mcp-server/dist/index.js"],
      "env": {
        "SUPABASE_URL": "https://tu-proyecto.supabase.co",
        "SUPABASE_SERVICE_ROLE_KEY": "tu-clave-service-role"
      }
    }
  }
}
```

### Claude Desktop (`claude_desktop_config.json`)

En macOS: `~/Library/Application Support/Claude/claude_desktop_config.json`.
En Windows: `%APPDATA%\Claude\claude_desktop_config.json`.

```json
{
  "mcpServers": {
    "crm": {
      "command": "node",
      "args": ["/ruta/a/CRM/mcp-server/dist/index.js"],
      "env": {
        "SUPABASE_URL": "https://tu-proyecto.supabase.co",
        "SUPABASE_SERVICE_ROLE_KEY": "tu-clave-service-role"
      }
    }
  }
}
```

### ChatGPT (conector MCP)

1. Ajustes → **Connectors** (o en tu plan: **Settings → Apps & Connectors**).
2. Añade un conector MCP personalizado / servidor MCP remoto.
3. Apunta el conector a este servidor **si lo expones remotamente**
   (p. ej. desplegado con transporte HTTP/SSE detrás de HTTPS).

> Nota: este servidor habla por **stdio** (proceso local), que es lo que
> usan Claude Code y Claude Desktop en la misma máquina. ChatGPT en la
> nube no puede lanzar procesos locales: para usarlo desde ChatGPT habría
> que desplegar el mismo servidor con transporte HTTP y una URL pública
> HTTPS, y registrar esa URL como conector. El comando, las variables de
> entorno y las herramientas serían las mismas.

## Herramientas disponibles

| Herramienta                      | Parámetros                                                                 | Qué hace                                                                 |
| -------------------------------- | -------------------------------------------------------------------------- | ------------------------------------------------------------------------ |
| `listar_contactos`               | `busqueda?`, `canal?`, `limite?` (def. 50)                                 | Lista contactos; con búsqueda filtra por nombre/correo/empresa (ilike). |
| `crear_contacto`                 | `nombre`, `correo`, `empresa`, `telefono?`, `canalOrigen?`, `etiquetas?`, `notas?` | Crea un contacto; error claro si el correo ya existe (case-insensitive). |
| `obtener_contacto`               | `id`                                                                       | Contacto + conteos y listas de sus conversaciones (con último mensaje) y oportunidades. |
| `listar_conversaciones`          | `estado?`, `canal?`, `limite?` (def. 20)                                   | Conversaciones recientes primero, con el nombre del contacto.           |
| `leer_conversacion`              | `id`                                                                       | Conversación + mensajes en orden + contacto.                             |
| `responder_conversacion`         | `id`, `texto`                                                              | Guarda un mensaje del agente y actualiza la fecha del último mensaje.    |
| `cambiar_estado_conversacion`    | `id`, `estado` (Abierta / Pendiente / Resuelta)                            | Cambia el estado de una conversación.                                    |
| `listar_oportunidades`           | `etapa?`, `limite?` (def. 50)                                              | Oportunidades con el nombre del contacto.                                |
| `crear_oportunidad`              | `nombre`, `contactoId`, `valor` (> 0), `etapa?`, `notas?`                  | Crea una oportunidad para un contacto existente.                         |
| `cambiar_etapa_oportunidad`      | `id`, `etapa` (las 5 etapas)                                               | Mueve una oportunidad en el pipeline.                                    |
| `resumen_dashboard`              | —                                                                          | Indicadores del dashboard: contactos, conversaciones por estado, oportunidades activas y su valor, pipeline por etapa. |
| `buscar_en_crm`                  | `consulta`                                                                 | Busca en contactos, oportunidades y mensajes; devuelve coincidencias agrupadas. |

Aclaración sobre `responder_conversacion`: la respuesta queda **guardada
en el CRM**, pero el envío al canal real (WhatsApp, Instagram, etc.)
depende de los webhooks/integraciones de cada canal, no de esta herramienta.

## Seguridad

- La clave **`service_role` omite RLS y da acceso total** a la base. Úsala
  **solo en el servidor local** (esta configuración stdio en tu máquina).
  Nunca la pongas en una app web pública, en el frontend ni en un repo.
- Si prefieres no usar `service_role`, usa `SUPABASE_ANON_KEY` y asegúrate
  de que las políticas RLS de tu proyecto Supabase limitan el acceso como
  necesites.
- Mantén los valores reales fuera de git (en la configuración local del
  cliente MCP, no en archivos versionados).
- `CRM_API_KEY` es opcional y no hace falta cuando se usa Supabase directo.

## Estructura

```
mcp-server/
├── package.json      # scripts: build / start / dev; dependencias MCP + Supabase + zod
├── tsconfig.json     # NodeNext, ES2022, outDir dist, rootDir src
├── src/
│   └── index.ts      # McpServer + StdioServerTransport y las 12 herramientas
└── dist/             # salida compilada (se genera con npm run build)
```
