// Chatbot grounded en el CRM (demo). POST {mensaje:string, agenteId?:string}.
// Recupera coincidencias del CRM y responde SOLO con esos datos vía la
// cadena IA compartida (_shared/ia.ts: OpenRouter -> Claude -> ChatGPT),
// o plantilla local si ejecutarIA devuelve null. Si viene agenteId y el
// agente existe, sus instrucciones se suman al system sin quitar la
// restricción de responder solo con el contexto del CRM. Nunca afirma
// enviar mensajes a canales.
// Secretos leídos: SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY (plataforma) y,
// vía _shared/ia.ts, OPENROUTER_API_KEY / OPENROUTER_MODEL,
// ANTHROPIC_API_KEY / CHATBOT_MODEL_CLAUDE, OPENAI_API_KEY / CHATBOT_MODEL_OPENAI.
import {
  crearClienteAdmin,
  leerJson,
  manejarCors,
  respuestaJson,
  textoSeguro,
} from '../_shared/crm.ts'
import { ejecutarIA } from '../_shared/ia.ts'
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
    porEtapa: Record<string, number>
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
      supabase.from('oportunidades').select('valor, etapa'),
    ])
  const filas = (activasRes.data ?? []) as JsonRecord[]
  const filasActivas = filas.filter((f) => f.etapa !== 'Ganado' && f.etapa !== 'Perdido')
  const porEtapa: Record<string, number> = {}
  for (const f of filas) porEtapa[String(f.etapa)] = (porEtapa[String(f.etapa)] ?? 0) + 1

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
      porEtapa,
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
  lineas.push(
    `OPORTUNIDADES POR ETAPA (todas; una etapa que no aparece tiene 0): ${
      Object.entries(ctx.totales.porEtapa).map(([etapa, n]) => `${etapa}=${n}`).join(', ') || 'ninguna'
    }`,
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

async function estaAutorizado(req: Request): Promise<boolean> {
  const apiKey = Deno.env.get('CRM_API_KEY')
  if (apiKey && req.headers.get('x-api-key') === apiKey) return true

  const token = (req.headers.get('Authorization') ?? '').replace(/^Bearer /i, '')
  if (!token) return false
  const admin = crearClienteAdmin()
  const { data, error } = await admin.auth.getUser(token)
  if (error || !data.user) return false
  const { data: miembro } = await admin
    .from('workspace_miembros')
    .select('usuario_id')
    .eq('usuario_id', data.user.id)
    .limit(1)
  return Boolean(miembro?.length)
}

Deno.serve(async (req: Request) => {
  const cors = manejarCors(req)
  if (cors) return cors
  if (req.method !== 'POST') return respuestaJson({ error: 'Método no permitido' }, 405)

  // El chatbot lee con service_role: solo responde a un miembro con sesión
  // o a una integración con la clave de la API (la anon key es pública).
  if (!(await estaAutorizado(req))) return respuestaJson({ error: 'No autorizado' }, 401)

  const body = await leerJson(req)
  const mensaje = textoSeguro(body?.mensaje)
  if (!mensaje) return respuestaJson({ error: 'mensaje es obligatorio' }, 400)
  const agenteIdSolicitado = textoSeguro(body?.agenteId)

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

    // Agente opcional (body.agenteId): si existe en agentes, sus
    // instrucciones se suman al system SIN quitar la restricción estricta
    // de responder solo con el contexto del CRM, su nombre va al run y su
    // modelo (si no está vacío) se usa como modelo forzado. Si no existe
    // o la tabla aún no está disponible, se sigue sin agente.
    let agente: JsonRecord | null = null
    if (agenteIdSolicitado) {
      try {
        const { data, error: errorAgente } = await supabase
          .from('agentes')
          .select('*')
          .eq('id', agenteIdSolicitado)
          .maybeSingle()
        if (errorAgente) {
          console.error('No se pudo buscar el agente en chatbot:', errorAgente.message)
        } else if (data) {
          agente = data as JsonRecord
        }
      } catch (error) {
        console.error('No se pudo buscar el agente en chatbot:', error)
      }
    }

    const nombreAgente = agente ? textoSeguro(agente.nombre) : ''
    const instruccionesAgente = agente ? textoSeguro(agente.instrucciones) : ''
    const system = instruccionesAgente
      ? SYSTEM_ESTRICTO +
        (nombreAgente
          ? `\n\nInstrucciones del agente ${nombreAgente}: ${instruccionesAgente}`
          : `\n\nInstrucciones del agente: ${instruccionesAgente}`)
      : SYSTEM_ESTRICTO
    const modeloForzado = agente ? textoSeguro(agente.modelo) : ''

    const resultado = await ejecutarIA({
      system,
      mensaje: `Pregunta: ${mensaje}\n\nDATOS DEL CRM:\n${contexto}`,
      agenteNombre: nombreAgente || undefined,
      agenteId: agente?.id ? String(agente.id) : null,
      conversacionId: null,
      ...(modeloForzado ? { modeloForzado } : {}),
    })
    if (resultado) {
      return respuestaJson(
        {
          respuesta: resultado.texto,
          fuente: resultado.proveedor,
          contextoUsado,
          coincidencias,
        },
        200,
      )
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
