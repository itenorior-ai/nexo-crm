// Chatbot grounded en el CRM (demo). POST {mensaje:string}.
// Recupera coincidencias del CRM y responde SOLO con esos datos:
// Claude si hay ANTHROPIC_API_KEY, OpenAI si hay OPENAI_API_KEY, o plantilla
// local si no hay ninguna clave. Nunca afirma enviar mensajes a canales.
// Secretos leídos: SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY (plataforma),
// ANTHROPIC_API_KEY / CHATBOT_MODEL_CLAUDE, OPENAI_API_KEY / CHATBOT_MODEL_OPENAI.
import {
  crearClienteAdmin,
  leerJson,
  manejarCors,
  respuestaJson,
  textoSeguro,
} from '../_shared/crm.ts'
import type { JsonRecord } from '../_shared/crm.ts'
import type { SupabaseClient } from 'jsr:@supabase/supabase-js@2'

const SYSTEM_ESTRICTO =
  'Responde SOLO con base en los datos del CRM proporcionados. ' +
  'Si un dato no está en el contexto, dilo claramente. Nunca inventes datos ' +
  'ni afirmes que enviaste mensajes a canales externos.'

const PALABRAS_VACIAS = new Set([
  'que', 'qué', 'cuando', 'cuándo', 'cuanto', 'cuánto', 'cuantos', 'cuántos',
  'como', 'cómo', 'donde', 'dónde', 'quien', 'quién', 'cual', 'cuál', 'cuales', 'cuáles',
  'hola', 'gracias', 'tienes', 'tienen', 'hay', 'sobre', 'para', 'por', 'del',
  'los', 'las', 'una', 'uno', 'unos', 'unas', 'esta', 'está', 'este', 'esto',
  'con', 'sin', 'son', 'hay', 'dime', 'muestrame', 'muéstrame', 'buscar', 'busca',
  'crm', 'datos', 'dato', 'informacion', 'información', 'mensaje', 'mensajes',
])

/** Tokens seguros para filtros ilike de PostgREST (sin %, (), comas ni espacios). */
function extraerTokens(mensaje: string): string[] {
  const crudos =
    mensaje.toLowerCase().match(/[a-z0-9áéíóúñü@._-]{3,}/g) ?? []
  const unicos: string[] = []
  for (const token of crudos) {
    const limpio = token.replace(/^[._-]+|[._-]+$/g, '')
    if (limpio.length < 3) continue
    if (PALABRAS_VACIAS.has(limpio)) continue
    if (!unicos.includes(limpio)) unicos.push(limpio)
    if (unicos.length >= 4) break
  }
  if (unicos.length === 0) {
    const fallback = mensaje
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9áéíóúñü@._-]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 40)
    if (fallback.length >= 3) unicos.push(fallback)
  }
  return unicos
}

function truncar(texto: unknown, max = 200): string {
  const limpio = textoSeguro(typeof texto === 'string' ? texto : String(texto ?? ''))
  return limpio.length > max ? `${limpio.slice(0, max)}…` : limpio
}

interface ContextoCrm {
  contactos: JsonRecord[]
  oportunidades: JsonRecord[]
  conversaciones: JsonRecord[]
  mensajesPorConversacion: Map<string, JsonRecord[]>
  nombresContacto: Map<string, string>
  tokens: string[]
  totales: {
    contactos: number
    conversacionesAbiertas: number
    conversacionesPendientes: number
    conversacionesResueltas: number
    oportunidadesActivas: number
    valorOportunidadesActivas: number
  }
}

async function recuperarContexto(
  supabase: SupabaseClient,
  mensaje: string,
): Promise<ContextoCrm> {
  const tokens = extraerTokens(mensaje)

  const contactosPorId = new Map<string, JsonRecord>()
  const oportunidadesPorId = new Map<string, JsonRecord>()

  for (const token of tokens) {
    // Sin caracteres especiales: el valor va dentro de una cláusula .or() de PostgREST.
    const patron = `%${token}%`
    const { data: contactos, error: errorContactos } = await supabase
      .from('contactos')
      .select('*')
      .or(
        `nombre.ilike.${patron},empresa.ilike.${patron},correo.ilike.${patron}`,
      )
      .limit(5)
    if (errorContactos) throw new Error(errorContactos.message)
    for (const c of (contactos ?? []) as JsonRecord[]) {
      contactosPorId.set(String(c.id), c)
    }

    const { data: oportunidades, error: errorOportunidades } = await supabase
      .from('oportunidades')
      .select('*')
      .ilike('nombre', patron)
      .limit(5)
    if (errorOportunidades) throw new Error(errorOportunidades.message)
    for (const o of (oportunidades ?? []) as JsonRecord[]) {
      oportunidadesPorId.set(String(o.id), o)
    }
  }

  const contactos = [...contactosPorId.values()]
  const oportunidades = [...oportunidadesPorId.values()]

  // Últimas 5 conversaciones (contexto general), con sus mensajes.
  const { data: conversacionesData, error: errorConversaciones } = await supabase
    .from('conversaciones')
    .select('*')
    .order('fecha_ultimo_mensaje', { ascending: false })
    .limit(5)
  if (errorConversaciones) throw new Error(errorConversaciones.message)
  const conversaciones = (conversacionesData ?? []) as JsonRecord[]

  const mensajesPorConversacion = new Map<string, JsonRecord[]>()
  if (conversaciones.length > 0) {
    const { data: mensajesData, error: errorMensajes } = await supabase
      .from('mensajes')
      .select('*')
      .in('conversacion_id', conversaciones.map((c) => c.id))
      .order('fecha', { ascending: true })
    if (errorMensajes) throw new Error(errorMensajes.message)
    for (const msg of (mensajesData ?? []) as JsonRecord[]) {
      const clave = String(msg.conversacion_id)
      const lista = mensajesPorConversacion.get(clave) ?? []
      lista.push(msg)
      mensajesPorConversacion.set(clave, lista)
    }
  }

  // Nombres de contactos para conversaciones/oportunidades no coincidentes.
  const nombresContacto = new Map<string, string>()
  for (const c of contactos) nombresContacto.set(String(c.id), textoSeguro(c.nombre))
  const idsFaltantes = new Set<string>()
  for (const conv of conversaciones) {
    const cid = String(conv.contacto_id ?? '')
    if (cid && !nombresContacto.has(cid)) idsFaltantes.add(cid)
  }
  for (const op of oportunidades) {
    const cid = String(op.contacto_id ?? '')
    if (cid && !nombresContacto.has(cid)) idsFaltantes.add(cid)
  }
  if (idsFaltantes.size > 0) {
    const { data: extra, error: errorExtra } = await supabase
      .from('contactos')
      .select('id, nombre, empresa')
      .in('id', [...idsFaltantes])
    if (errorExtra) throw new Error(errorExtra.message)
    for (const c of (extra ?? []) as JsonRecord[]) {
      nombresContacto.set(String(c.id), textoSeguro(c.nombre))
    }
  }

  // Totales generales (para preguntas tipo "¿cuántos contactos hay?").
  const [countContactos, countAbiertas, countPendientes, countResueltas, activasRes] =
    await Promise.all([
      supabase.from('contactos').select('id', { count: 'exact', head: true }),
      supabase.from('conversaciones').select('id', { count: 'exact', head: true }).eq('estado', 'Abierta'),
      supabase.from('conversaciones').select('id', { count: 'exact', head: true }).eq('estado', 'Pendiente'),
      supabase.from('conversaciones').select('id', { count: 'exact', head: true }).eq('estado', 'Resuelta'),
      supabase.from('oportunidades').select('valor, etapa').not('etapa', 'in', '("Ganado","Perdido")'),
    ])
  const filasActivas = (activasRes.data ?? []) as JsonRecord[]

  return {
    contactos,
    oportunidades,
    conversaciones,
    mensajesPorConversacion,
    nombresContacto,
    tokens,
    totales: {
      contactos: countContactos.count ?? 0,
      conversacionesAbiertas: countAbiertas.count ?? 0,
      conversacionesPendientes: countPendientes.count ?? 0,
      conversacionesResueltas: countResueltas.count ?? 0,
      oportunidadesActivas: filasActivas.length,
      valorOportunidadesActivas: filasActivas.reduce(
        (suma, f) => suma + Number(f.valor ?? 0),
        0,
      ),
    },
  }
}

function construirContexto(ctx: ContextoCrm): string {
  const lineas: string[] = []
  lineas.push(
    `RESUMEN GENERAL: contactos=${ctx.totales.contactos}, ` +
      `conversaciones abiertas=${ctx.totales.conversacionesAbiertas}, ` +
      `pendientes=${ctx.totales.conversacionesPendientes}, ` +
      `resueltas=${ctx.totales.conversacionesResueltas}, ` +
      `oportunidades activas=${ctx.totales.oportunidadesActivas} ` +
      `(valor $${ctx.totales.valorOportunidadesActivas} MXN)`,
  )
  lineas.push('')

  lineas.push(`CONTACTOS QUE COINCIDEN (${ctx.contactos.length}):`)
  if (ctx.contactos.length === 0) lineas.push('- (ninguno)')
  for (const c of ctx.contactos) {
    lineas.push(
      `- ${truncar(c.nombre, 80)} | empresa: ${truncar(c.empresa, 60) || '(sin empresa)'} | ` +
        `correo: ${truncar(c.correo, 80)} | teléfono: ${truncar(c.telefono, 40) || '(sin teléfono)'} | ` +
        `canal de origen: ${truncar(c.canal_origen, 40)} | fecha de registro: ${truncar(c.fecha_registro, 30)}`,
    )
  }

  lineas.push('')
  lineas.push(`OPORTUNIDADES QUE COINCIDEN (${ctx.oportunidades.length}):`)
  if (ctx.oportunidades.length === 0) lineas.push('- (ninguna)')
  for (const o of ctx.oportunidades) {
    const nombreContacto = ctx.nombresContacto.get(String(o.contacto_id)) ?? '(desconocido)'
    lineas.push(
      `- ${truncar(o.nombre, 80)} | valor: ${o.valor ?? 0} | etapa: ${truncar(o.etapa, 40)} | ` +
        `contacto: ${truncar(nombreContacto, 80)} | notas: ${truncar(o.notas, 120) || '(sin notas)'}`,
    )
  }

  lineas.push('')
  lineas.push(`ÚLTIMAS ${ctx.conversaciones.length} CONVERSACIONES:`)
  if (ctx.conversaciones.length === 0) lineas.push('- (ninguna)')
  for (const conv of ctx.conversaciones) {
    const nombreContacto = ctx.nombresContacto.get(String(conv.contacto_id)) ?? '(desconocido)'
    lineas.push(
      `- [${truncar(conv.canal, 20)} · ${truncar(conv.estado, 20)}] ${truncar(nombreContacto, 80)}` +
        ` (último mensaje: ${truncar(conv.fecha_ultimo_mensaje, 30)}):`,
    )
    const mensajes = ctx.mensajesPorConversacion.get(String(conv.id)) ?? []
    const recientes = mensajes.slice(-3)
    if (recientes.length === 0) lineas.push('  - (sin mensajes)')
    for (const msg of recientes) {
      lineas.push(`  - ${truncar(msg.autor, 10)}: ${truncar(msg.contenido, 200)}`)
    }
  }

  return lineas.join('\n')
}

function esRelevanteConv(ctx: ContextoCrm, conv: JsonRecord): boolean {
  if (ctx.tokens.length === 0) return false
  const nombreContacto = (ctx.nombresContacto.get(String(conv.contacto_id)) ?? '').toLowerCase()
  if (ctx.tokens.some((t) => nombreContacto.includes(t))) return true
  const mensajes = ctx.mensajesPorConversacion.get(String(conv.id)) ?? []
  return mensajes.some((msg) =>
    ctx.tokens.some((t) => textoSeguro(msg.contenido).toLowerCase().includes(t)),
  )
}

/** Respuesta local grounded: solo resume lo encontrado, sin inventar. */
function responderLocal(ctx: ContextoCrm, mensaje: string): string {
  const convsRelevantes = ctx.conversaciones.filter((c) => esRelevanteConv(ctx, c))

  // Preguntas de conteo/resumen: responder con los totales reales de la BD.
  if (/cu[aá]nt|resumen|total|estad[ií]stica|como va|estado del negocio/i.test(mensaje)) {
    return (
      `Según los datos del CRM: tienes ${ctx.totales.contactos} contactos registrados, ` +
      `${ctx.totales.conversacionesAbiertas} conversaciones abiertas, ` +
      `${ctx.totales.conversacionesPendientes} pendientes y ` +
      `${ctx.totales.conversacionesResueltas} resueltas. ` +
      `En oportunidades hay ${ctx.totales.oportunidadesActivas} activas por un valor de ` +
      `$${ctx.totales.valorOportunidadesActivas.toLocaleString('es-MX')} MXN.`
    )
  }

  if (
    ctx.contactos.length === 0 &&
    ctx.oportunidades.length === 0 &&
    convsRelevantes.length === 0
  ) {
    return (
      `No hay datos en el CRM sobre "${truncar(mensaje, 120)}". ` +
      'Prueba con el nombre de un contacto, una empresa o una oportunidad.'
    )
  }

  const lineas: string[] = ['Según los datos del CRM:']
  if (ctx.contactos.length > 0) {
    lineas.push('', 'Contactos encontrados:')
    for (const c of ctx.contactos) {
      lineas.push(
        `- ${truncar(c.nombre, 80)}${c.empresa ? ` (${truncar(c.empresa, 60)})` : ''}` +
          ` — correo: ${truncar(c.correo, 80)}` +
          `${c.telefono ? `, teléfono: ${truncar(c.telefono, 40)}` : ''}` +
          `${c.canal_origen ? `, canal: ${truncar(c.canal_origen, 40)}` : ''}`,
      )
    }
  }
  if (ctx.oportunidades.length > 0) {
    lineas.push('', 'Oportunidades encontradas:')
    for (const o of ctx.oportunidades) {
      const nombreContacto = ctx.nombresContacto.get(String(o.contacto_id))
      lineas.push(
        `- ${truncar(o.nombre, 80)}: valor ${o.valor ?? 0}, etapa ${truncar(o.etapa, 40)}` +
          `${nombreContacto ? `, contacto: ${truncar(nombreContacto, 80)}` : ''}`,
      )
    }
  }
  if (convsRelevantes.length > 0) {
    lineas.push('', 'Conversaciones relacionadas (últimas 5 revisadas):')
    for (const conv of convsRelevantes) {
      const nombreContacto = ctx.nombresContacto.get(String(conv.contacto_id)) ?? '(desconocido)'
      const mensajes = ctx.mensajesPorConversacion.get(String(conv.id)) ?? []
      const ultimo = mensajes[mensajes.length - 1]
      lineas.push(
        `- [${truncar(conv.canal, 20)} · ${truncar(conv.estado, 20)}] ${truncar(nombreContacto, 80)}` +
          (ultimo ? `: ${truncar(ultimo.autor, 10)}: ${truncar(ultimo.contenido, 160)}` : ''),
      )
    }
  }
  return lineas.join('\n')
}

async function responderConClaude(
  mensaje: string,
  contexto: string,
  apiKey: string,
): Promise<string | null> {
  try {
    const resp = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'x-api-key': apiKey,
        'anthropic-version': '2023-06-01',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model: Deno.env.get('CHATBOT_MODEL_CLAUDE') || 'claude-sonnet-4-5',
        max_tokens: 500,
        system: SYSTEM_ESTRICTO,
        messages: [
          { role: 'user', content: `Pregunta: ${mensaje}\n\nDATOS DEL CRM:\n${contexto}` },
        ],
      }),
    })
    if (!resp.ok) {
      console.error(`Anthropic respondió ${resp.status}:`, await resp.text())
      return null
    }
    const datos = (await resp.json()) as JsonRecord
    const partes = Array.isArray(datos.content)
      ? datos.content
          .filter((p: JsonRecord) => p?.type === 'text')
          .map((p: JsonRecord) => textoSeguro(p.text))
          .filter((t: string) => t.length > 0)
      : []
    return partes.length > 0 ? partes.join('\n') : null
  } catch (error) {
    console.error('Error llamando a Anthropic:', error)
    return null
  }
}

async function responderConOpenAI(
  mensaje: string,
  contexto: string,
  apiKey: string,
): Promise<string | null> {
  try {
    const resp = await fetch('https://api.openai.com/v1/chat/completions', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model: Deno.env.get('CHATBOT_MODEL_OPENAI') || 'gpt-4o-mini',
        max_tokens: 500,
        temperature: 0,
        messages: [
          { role: 'system', content: SYSTEM_ESTRICTO },
          {
            role: 'user',
            content: `Pregunta: ${mensaje}\n\nDATOS DEL CRM:\n${contexto}`,
          },
        ],
      }),
    })
    if (!resp.ok) {
      console.error(`OpenAI respondió ${resp.status}:`, await resp.text())
      return null
    }
    const datos = (await resp.json()) as JsonRecord
    const texto = textoSeguro(datos.choices?.[0]?.message?.content)
    return texto || null
  } catch (error) {
    console.error('Error llamando a OpenAI:', error)
    return null
  }
}

Deno.serve(async (req: Request) => {
  const cors = manejarCors(req)
  if (cors) return cors
  if (req.method !== 'POST') return respuestaJson({ error: 'Método no permitido' }, 405)

  const body = await leerJson(req)
  const mensaje = textoSeguro(body?.mensaje)
  if (!mensaje) return respuestaJson({ error: 'mensaje es obligatorio' }, 400)

  try {
    const supabase = crearClienteAdmin()
    const ctx = await recuperarContexto(supabase, mensaje)
    const contexto = construirContexto(ctx)
    const coincidencias = {
      contactos: ctx.contactos.length,
      conversaciones: ctx.conversaciones.length,
      oportunidades: ctx.oportunidades.length,
    }
    const contextoUsado =
      ctx.contactos.length + ctx.oportunidades.length + ctx.conversaciones.length

    const anthropicKey = Deno.env.get('ANTHROPIC_API_KEY')
    if (anthropicKey) {
      const respuesta = await responderConClaude(mensaje, contexto, anthropicKey)
      if (respuesta) {
        return respuestaJson(
          { respuesta, fuente: 'claude', contextoUsado, coincidencias },
          200,
        )
      }
    }

    const openaiKey = Deno.env.get('OPENAI_API_KEY')
    if (openaiKey) {
      const respuesta = await responderConOpenAI(mensaje, contexto, openaiKey)
      if (respuesta) {
        return respuestaJson(
          { respuesta, fuente: 'openai', contextoUsado, coincidencias },
          200,
        )
      }
    }

    return respuestaJson(
      {
        respuesta: responderLocal(ctx, mensaje),
        fuente: 'local',
        contextoUsado,
        coincidencias,
      },
      200,
    )
  } catch (error) {
    console.error('Error en chatbot:', error)
    return respuestaJson(
      { error: error instanceof Error ? error.message : 'Error interno' },
      500,
    )
  }
})
