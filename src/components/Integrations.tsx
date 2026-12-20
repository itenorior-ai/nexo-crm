import { useEffect, useRef, useState } from 'react'
import './Integrations.css'

export interface ConfiguracionCanal {
  habilitado: boolean
  nota?: string
}

interface CanalDef {
  clave: string
  titulo: string
  descripcion: string
  /** Función de Edge Function + sufijo opcional (querystring). */
  rutaWebhook: string
  pasos: string[]
}

const CANALES: CanalDef[] = [
  {
    clave: 'telegram',
    titulo: 'Telegram',
    descripcion: 'Recibe mensajes de un bot de Telegram y créales conversación en el CRM.',
    rutaWebhook: 'telegram-webhook',
    pasos: [
      'Crea un bot con @BotFather en Telegram y copia su token.',
      'Guarda el token en Supabase Secrets como TELEGRAM_BOT_TOKEN (nunca en esta página).',
      'Registra la URL del webhook de abajo en el bot (setWebhook) para que Telegram envíe los mensajes aquí.',
      'Opcional: configura TELEGRAM_WEBHOOK_SECRET en Supabase Secrets para validar el origen.',
    ],
  },
  {
    clave: 'whatsapp',
    titulo: 'WhatsApp',
    descripcion: 'Recibe mensajes de WhatsApp Business (Cloud API de Meta) en el CRM.',
    rutaWebhook: 'whatsapp-webhook',
    pasos: [
      'Crea una app en Meta for Developers con el producto WhatsApp.',
      'Guarda en Supabase Secrets: WHATSAPP_ACCESS_TOKEN y WHATSAPP_PHONE_NUMBER_ID.',
      'Configura el webhook de Meta con la URL de abajo y un token de verificación.',
      'Guarda ese mismo token como WHATSAPP_VERIFY_TOKEN en Supabase Secrets.',
    ],
  },
  {
    clave: 'facebook',
    titulo: 'Facebook',
    descripcion: 'Recibe mensajes de la Página de Facebook (Messenger) en el CRM.',
    rutaWebhook: 'meta-webhook?canal=facebook',
    pasos: [
      'Crea una app en Meta for Developers con Messenger para la Página.',
      'Guarda el token de la Página en Supabase Secrets como FACEBOOK_PAGE_ACCESS_TOKEN.',
      'Suscribe la Página al webhook usando la URL de abajo.',
      'Guarda un token de verificación como META_VERIFY_TOKEN en Supabase Secrets.',
    ],
  },
  {
    clave: 'instagram',
    titulo: 'Instagram',
    descripcion: 'Recibe mensajes directos de Instagram en el CRM.',
    rutaWebhook: 'meta-webhook?canal=instagram',
    pasos: [
      'Crea una app en Meta for Developers con Instagram Messaging.',
      'Guarda el token de acceso en Supabase Secrets como INSTAGRAM_ACCESS_TOKEN.',
      'Suscribe la cuenta al webhook usando la URL de abajo (?canal=instagram).',
      'Guarda un token de verificación como META_VERIFY_TOKEN en Supabase Secrets.',
    ],
  },
  {
    clave: 'web',
    titulo: 'Página web',
    descripcion: 'Recibe los envíos del formulario de contacto de tu página web.',
    rutaWebhook: 'web-webhook',
    pasos: [
      'Apunta el formulario de tu web (fetch/POST) a la URL del webhook de abajo.',
      'Envía nombre, correo/teléfono y mensaje; el CRM crea el contacto y la conversación.',
      'Opcional: protege el endpoint con un secreto compartido en el encabezado.',
      'Guarda ese secreto como WEB_WEBHOOK_SECRET en Supabase Secrets y úsalo solo desde tu servidor (no en el navegador).',
    ],
  },
  {
    clave: 'n8n',
    titulo: 'n8n (webhook)',
    descripcion: 'Permite que tus flujos de n8n creen o actualicen datos en el CRM.',
    rutaWebhook: 'n8n-webhook',
    pasos: [
      'En n8n, agrega un nodo HTTP Request hacia la URL del webhook de abajo.',
      'Envía los datos del contacto/mensaje en el cuerpo (JSON).',
      'Opcional: define N8N_WEBHOOK_SECRET en Supabase Secrets y mándalo como encabezado desde n8n.',
      'Si n8n también consulta la API REST, usa la clave CRM_API_KEY (solo en n8n, nunca en el navegador).',
    ],
  },
]

interface AgenteDef {
  clave: string
  titulo: string
  proveedor: string
  descripcion: string
  secreto: string
  notaSecreto: string
}

const AGENTES: AgenteDef[] = [
  {
    clave: 'agente_claude',
    titulo: 'Claude',
    proveedor: 'Anthropic',
    descripcion:
      'Proveedor del chatbot de este CRM: si su clave está en Supabase Secrets, el chatbot responde vía Claude usando solo los datos guardados en la base.',
    secreto: 'ANTHROPIC_API_KEY',
    notaSecreto:
      'Guarda la clave de Anthropic en Supabase Secrets como ANTHROPIC_API_KEY. Jamás se escribe en esta pantalla ni en el frontend.',
  },
  {
    clave: 'agente_chatgpt',
    titulo: 'ChatGPT',
    proveedor: 'OpenAI',
    descripcion:
      'Proveedor alternativo del chatbot: si su clave está en Supabase Secrets, el chatbot puede responder vía ChatGPT usando solo los datos de la base.',
    secreto: 'OPENAI_API_KEY',
    notaSecreto:
      'Guarda la clave de OpenAI en Supabase Secrets como OPENAI_API_KEY. Jamás se escribe en esta pantalla ni en el frontend.',
  },
  {
    clave: 'agente_meta',
    titulo: 'Muse de Meta',
    proveedor: 'Meta',
    descripcion:
      'Proveedor previsto vía la API de Meta cuando exista una clave configurada; por ahora no responde el chatbot de este sistema.',
    secreto: 'clave de la API de Meta/Muse',
    notaSecreto:
      'Cuando haya acceso, su clave vivirá en Supabase Secrets (nunca en esta pantalla ni en el frontend).',
  },
]

const RUTAS_API: { metodo: string; ruta: string; detalle: string }[] = [
  { metodo: 'GET', ruta: '/contactos', detalle: 'Lista de contactos' },
  { metodo: 'POST', ruta: '/contactos', detalle: 'Crear un contacto' },
  { metodo: 'PATCH', ruta: '/contactos/:id', detalle: 'Actualizar un contacto' },
  { metodo: 'DELETE', ruta: '/contactos/:id', detalle: 'Eliminar un contacto' },
  { metodo: 'GET', ruta: '/oportunidades', detalle: 'Lista de oportunidades' },
  { metodo: 'POST', ruta: '/oportunidades', detalle: 'Crear una oportunidad' },
  { metodo: 'PATCH', ruta: '/oportunidades/:id', detalle: 'Actualizar una oportunidad' },
  { metodo: 'DELETE', ruta: '/oportunidades/:id', detalle: 'Eliminar una oportunidad' },
  { metodo: 'GET', ruta: '/conversaciones', detalle: 'Lista de conversaciones' },
  { metodo: 'POST', ruta: '/conversaciones/:id/mensajes', detalle: 'Agregar un mensaje a una conversación' },
  { metodo: 'GET', ruta: '/resumen', detalle: 'Resumen general del negocio' },
]

function bloqueMcp(urlBase: string | null): string {
  const supabaseUrl = urlBase ?? 'https://TU-PROYECTO.supabase.co'
  return JSON.stringify(
    {
      mcpServers: {
        'nexo-crm': {
          command: 'node',
          args: ['mcp-server/index.js'],
          env: {
            SUPABASE_URL: supabaseUrl,
            SUPABASE_ANON_KEY: 'TU_CLAVE_ANON_DE_SUPABASE',
          },
        },
      },
    },
    null,
    2,
  )
}

export default function Integrations({
  configuraciones,
  onGuardar,
  supabaseConfigurado,
  urlBase,
}: {
  configuraciones: Record<string, ConfiguracionCanal>
  onGuardar: (clave: string, valor: ConfiguracionCanal) => void
  supabaseConfigurado: boolean
  urlBase: string | null
}) {
  const [copiado, setCopiado] = useState<string | null>(null)
  const temporizador = useRef<number | undefined>(undefined)

  useEffect(() => {
    return () => {
      if (temporizador.current !== undefined) window.clearTimeout(temporizador.current)
    }
  }, [])

  async function copiar(texto: string, claveCopiado: string) {
    try {
      await navigator.clipboard.writeText(texto)
      setCopiado(claveCopiado)
      if (temporizador.current !== undefined) window.clearTimeout(temporizador.current)
      temporizador.current = window.setTimeout(() => setCopiado(null), 2200)
    } catch {
      setCopiado(null)
    }
  }

  function urlWebhook(ruta: string): string | null {
    if (!urlBase) return null
    return `${urlBase}/functions/v1/${ruta}`
  }

  function estadoCanal(clave: string): { habilitado: boolean; etiqueta: string } {
    const habilitado = Boolean(configuraciones[clave]?.habilitado)
    return {
      habilitado,
      etiqueta: habilitado ? 'Habilitado en el CRM' : 'No habilitado',
    }
  }

  function alternar(clave: string, habilitado: boolean) {
    onGuardar(clave, { habilitado, nota: configuraciones[clave]?.nota })
  }

  const urlApi = urlWebhook('crm-api')
  const textoMcp = bloqueMcp(urlBase)

  return (
    <div className="intg-wrap">
      <section className="panel" aria-labelledby="intg-titulo-canales">
        <h2 id="intg-titulo-canales" className="panel-title">
          Canales de comunicación
        </h2>
        <p className="intg-intro">
          Cada tarjeta muestra la URL del webhook de Supabase Edge Functions que recibe los
          mensajes de esa plataforma y los guarda en el CRM. Los tokens y secretos de cada
          plataforma se configuran en Supabase Secrets, nunca en esta pantalla.
        </p>

        {!urlBase && (
          <p className="intg-aviso" role="status">
            Configura Supabase para ver las URLs de webhook.
          </p>
        )}
        {urlBase && !supabaseConfigurado && (
          <p className="intg-aviso" role="status">
            Hay una URL base configurada, pero el frontend no tiene Supabase completamente
            configurado (revisa VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY).
          </p>
        )}

        <div className="intg-grid">
          {CANALES.map((canal) => {
            const estado = estadoCanal(canal.clave)
            const url = urlWebhook(canal.rutaWebhook)
            return (
              <article className="intg-card" key={canal.clave}>
                <div className="intg-card-top">
                  <h3>{canal.titulo}</h3>
                  <span
                    className={`intg-estado ${estado.habilitado ? 'intg-estado-ok' : 'intg-estado-off'}`}
                  >
                    {estado.etiqueta}
                  </span>
                </div>
                <p className="intg-descripcion">{canal.descripcion}</p>

                <div className="intg-url-row">
                  {url ? (
                    <>
                      <code className="intg-url">{url}</code>
                      <button
                        type="button"
                        className="btn btn-small"
                        onClick={() => void copiar(url, canal.clave)}
                      >
                        {copiado === canal.clave ? '¡Copiado!' : 'Copiar'}
                      </button>
                    </>
                  ) : (
                    <code className="intg-url intg-url-vacia">
                      /functions/v1/{canal.rutaWebhook}
                    </code>
                  )}
                </div>

                <label className="intg-toggle">
                  <input
                    type="checkbox"
                    checked={estado.habilitado}
                    onChange={(e) => alternar(canal.clave, e.target.checked)}
                  />
                  <span>Habilitado</span>
                </label>

                <p className="intg-pasos-titulo">Para configurarlo:</p>
                <ul className="intg-pasos">
                  {canal.pasos.map((paso) => (
                    <li key={paso}>{paso}</li>
                  ))}
                </ul>
              </article>
            )
          })}
        </div>
      </section>

      <section className="panel" aria-labelledby="intg-titulo-api">
        <h2 id="intg-titulo-api" className="panel-title">
          API REST del CRM
        </h2>
        <p className="intg-intro">
          Endpoint <code>crm-api</code> para que sistemas externos (n8n, tu web, scripts)
          lean y escriban contactos, oportunidades y conversaciones. La autenticación es por
          encabezado <code>x-api-key</code>: la clave vive como secreto <code>CRM_API_KEY</code>{' '}
          en Supabase Secrets y nunca se pide ni se muestra en esta interfaz.
        </p>

        <div className="intg-url-row">
          {urlApi ? (
            <>
              <code className="intg-url">{urlApi}</code>
              <button
                type="button"
                className="btn btn-small"
                onClick={() => void copiar(urlApi, 'crm-api')}
              >
                {copiado === 'crm-api' ? '¡Copiado!' : 'Copiar URL base'}
              </button>
            </>
          ) : (
            <code className="intg-url intg-url-vacia">/functions/v1/crm-api</code>
          )}
        </div>

        <div className="tabla-wrap">
          <table className="table intg-tabla-rutas">
            <thead>
              <tr>
                <th>Método</th>
                <th>Ruta</th>
                <th>Descripción</th>
              </tr>
            </thead>
            <tbody>
              {RUTAS_API.map((ruta) => (
                <tr key={`${ruta.metodo} ${ruta.ruta}`}>
                  <td>
                    <span className="badge intg-metodo">{ruta.metodo}</span>
                  </td>
                  <td>
                    <code>{ruta.ruta}</code>
                  </td>
                  <td>{ruta.detalle}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <p className="intg-nota">
          Ejemplo de encabezado: <code>x-api-key: TU_CLAVE</code>. Esa clave solo debe existir
          en tus sistemas externos y en Supabase Secrets como <code>CRM_API_KEY</code>.
        </p>
      </section>

      <section className="panel" aria-labelledby="intg-titulo-agentes">
        <h2 id="intg-titulo-agentes" className="panel-title">
          Agentes de IA
        </h2>
        <p className="intg-intro">
          Estos proveedores pueden responder el chatbot de este CRM cuando su clave esté en
          Supabase Secrets. Aquí no se conecta nada ni se escriben claves: el interruptor solo
          guarda tu preferencia/preactivación en el CRM.
        </p>

        <div className="intg-grid">
          {AGENTES.map((agente) => {
            const estado = estadoCanal(agente.clave)
            return (
              <article className="intg-card" key={agente.clave}>
                <div className="intg-card-top">
                  <h3>
                    {agente.titulo} <span className="intg-proveedor">({agente.proveedor})</span>
                  </h3>
                  <span className="intg-estado intg-estado-off">
                    Disponible si configuras la clave en Supabase Secrets
                  </span>
                </div>
                <p className="intg-descripcion">{agente.descripcion}</p>
                <p className="intg-nota">
                  Secreto esperado: <code>{agente.secreto}</code>. {agente.notaSecreto}
                </p>
                <label className="intg-toggle">
                  <input
                    type="checkbox"
                    checked={estado.habilitado}
                    onChange={(e) => alternar(agente.clave, e.target.checked)}
                  />
                  <span>Habilitado</span>
                </label>
                <p className="intg-mini-nota">
                  {estado.habilitado
                    ? 'Marcado como habilitado en el CRM (preferencia guardada).'
                    : 'No habilitado en el CRM.'}
                </p>
              </article>
            )
          })}
        </div>

        <p className="intg-aviso intg-aviso-info" role="note">
          Las claves de IA jamás se escriben en esta pantalla ni en el frontend: viven únicamente
          en Supabase Secrets del servidor.
        </p>
      </section>

      <section className="panel" aria-labelledby="intg-titulo-mcp">
        <h2 id="intg-titulo-mcp" className="panel-title">
          MCP
        </h2>
        <p className="intg-intro">
          En la carpeta <code>mcp-server/</code> del repositorio existe un servidor MCP con 12
          herramientas para que Claude o ChatGPT consulten y operen este CRM (contactos,
          conversaciones, oportunidades y resumen) desde un cliente compatible con MCP.
        </p>
        <ul className="intg-pasos">
          <li>
            Ejecuta el servidor desde <code>mcp-server/</code> (según su README) y regístralo en
            tu cliente MCP.
          </li>
          <li>
            Pega el bloque de abajo en la configuración MCP de Claude/ChatGPT, reemplazando{' '}
            <code>SUPABASE_URL</code> por la URL de tu proyecto.
          </li>
          <li>La clave anon va en variables de entorno del servidor MCP, no en el chat.</li>
        </ul>

        <pre className="intg-json" aria-label="Ejemplo de configuración MCP">{textoMcp}</pre>
        <div className="intg-url-row">
          <button
            type="button"
            className="btn btn-small"
            onClick={() => void copiar(textoMcp, 'mcp')}
          >
            {copiado === 'mcp' ? '¡Copiado!' : 'Copiar bloque JSON'}
          </button>
        </div>
      </section>
    </div>
  )
}
