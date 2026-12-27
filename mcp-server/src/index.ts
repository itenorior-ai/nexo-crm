#!/usr/bin/env node
/**
 * Servidor MCP (stdio) del CRM.
 *
 * Expone las tablas de Supabase (contactos, conversaciones, mensajes,
 * oportunidades, configuraciones) como herramientas para clientes MCP
 * como Claude Code, Claude Desktop o ChatGPT.
 *
 * Variables de entorno:
 * - SUPABASE_URL (requerida)
 * - SUPABASE_SERVICE_ROLE_KEY (preferida: acceso total, solo lado servidor)
 *   o SUPABASE_ANON_KEY (respaldo)
 * - CRM_API_KEY (opcional; no es necesaria si se usa Supabase directo)
 *
 * Si falta la configuración, el servidor igualmente arranca y responde
 * al handshake MCP (initialize / tools/list): solo las herramientas
 * devuelven un texto de error claro. Nunca se escribe en stdout nada
 * que no sea el protocolo MCP; los avisos van a stderr.
 */
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js'
import { createClient } from '@supabase/supabase-js'
import type { SupabaseClient } from '@supabase/supabase-js'
import { z } from 'zod'

// ---------------------------------------------------------------------------
// Configuración (perezosa: no impedir nunca el arranque / handshake)
// ---------------------------------------------------------------------------

const CONFIG_ERROR =
  'Configura SUPABASE_URL y SUPABASE_SERVICE_ROLE_KEY (o SUPABASE_ANON_KEY) en el entorno del servidor MCP.'

const SUPABASE_URL = process.env.SUPABASE_URL?.trim() ?? ''
const SUPABASE_KEY =
  process.env.SUPABASE_SERVICE_ROLE_KEY?.trim() ||
  process.env.SUPABASE_ANON_KEY?.trim() ||
  ''
// Opcional: no se necesita cuando el servidor habla directo con Supabase,
// pero se acepta para futuras integraciones vía API del CRM.
const CRM_API_KEY = process.env.CRM_API_KEY?.trim() ?? ''
void CRM_API_KEY

let cliente: SupabaseClient | null = null

function obtenerSupabase(): SupabaseClient | null {
  if (!SUPABASE_URL || !SUPABASE_KEY) return null
  if (!cliente) {
    cliente = createClient(SUPABASE_URL, SUPABASE_KEY, {
      auth: { persistSession: false, autoRefreshToken: false },
    })
  }
  return cliente
}

if (!SUPABASE_URL || !SUPABASE_KEY) {
  console.error(`[crm-mcp] Advertencia: ${CONFIG_ERROR}`)
}

// ---------------------------------------------------------------------------
// Constantes de dominio (mismas que la app: src/types/index.ts)
// ---------------------------------------------------------------------------

const ESTADOS_CONVERSACION = ['Abierta', 'Pendiente', 'Resuelta'] as const
const ETAPAS_OPORTUNIDAD = [
  'Nuevo prospecto',
  'Contactado',
  'Calificado',
  'Cotización',
  'En negociación',
  'Ganado',
  'Perdido',
] as const

// ---------------------------------------------------------------------------
// Utilidades de respuesta y de consulta
// ---------------------------------------------------------------------------

type ResultadoTool = {
  content: { type: 'text'; text: string }[]
  isError?: boolean
}

function exito(datos: unknown): ResultadoTool {
  return { content: [{ type: 'text', text: JSON.stringify(datos) }] }
}

function fallo(mensaje: string): ResultadoTool {
  return {
    content: [{ type: 'text', text: JSON.stringify({ error: mensaje }) }],
    isError: true,
  }
}

function falloConfig(): ResultadoTool {
  return {
    content: [{ type: 'text', text: CONFIG_ERROR }],
    isError: true,
  }
}

/** Escapa comodines de ILIKE y caracteres que romperían un filtro `.or(...)`. */
function escaparPatron(valor: string): string {
  return valor
    .replace(/\\/g, '\\\\')
    .replace(/%/g, '\\%')
    .replace(/_/g, '\\_')
    .replace(/[,()]/g, ' ')
    .trim()
}

function limitar(valor: number | undefined, defecto: number, maximo = 200): number {
  if (valor === undefined || !Number.isFinite(valor)) return defecto
  return Math.min(maximo, Math.max(1, Math.floor(valor)))
}

/** Join manual: ids de contacto -> nombre (evita depender de FKs/constraints). */
async function nombresDeContactos(
  supabase: SupabaseClient,
  ids: string[],
): Promise<Map<string, string>> {
  const unicos = [...new Set(ids.filter(Boolean))]
  const mapa = new Map<string, string>()
  if (unicos.length === 0) return mapa
  const { data } = await supabase.from('contactos').select('id, nombre').in('id', unicos)
  for (const fila of data ?? []) {
    mapa.set(fila.id as string, fila.nombre as string)
  }
  return mapa
}

// ---------------------------------------------------------------------------
// Servidor MCP
// ---------------------------------------------------------------------------

const server = new McpServer({ name: 'crm-mcp-server', version: '1.0.0' })

// 1) -----------------------------------------------------------------------
server.registerTool(
  'listar_contactos',
  {
    description:
      'Lista contactos del CRM. Si se indica búsqueda, busca por nombre, correo o empresa (sin distinguir mayúsculas).',
    inputSchema: {
      busqueda: z
        .string()
        .optional()
        .describe('Texto a buscar en nombre, correo o empresa'),
      canal: z
        .string()
        .optional()
        .describe('Filtrar por canal de origen, p. ej. WhatsApp, Instagram, Web'),
      limite: z.number().int().positive().optional().default(50).describe('Máximo de resultados (por defecto 50)'),
    },
  },
  async ({ busqueda, canal, limite }) => {
    const supabase = obtenerSupabase()
    if (!supabase) return falloConfig()

    let consulta = supabase
      .from('contactos')
      .select('*')
      .order('fecha_registro', { ascending: false })
      .limit(limitar(limite, 50))

    if (canal) consulta = consulta.eq('canal_origen', canal)
    if (busqueda) {
      const patron = escaparPatron(busqueda)
      consulta = consulta.or(
        `nombre.ilike.%${patron}%,correo.ilike.%${patron}%,empresa.ilike.%${patron}%`,
      )
    }

    const { data, error } = await consulta
    if (error) return fallo(`No se pudieron listar los contactos: ${error.message}`)
    return exito(data ?? [])
  },
)

// 2) -----------------------------------------------------------------------
server.registerTool(
  'crear_contacto',
  {
    description:
      'Crea un contacto nuevo. Valida antes que no exista otro contacto con el mismo correo (sin distinguir mayúsculas) y devuelve un error claro si ya existe.',
    inputSchema: {
      nombre: z.string().trim().min(1).describe('Nombre completo del contacto'),
      correo: z.string().trim().email().describe('Correo electrónico (único)'),
      empresa: z.string().trim().min(1).describe('Empresa u organización'),
      telefono: z.string().optional().describe('Teléfono (opcional)'),
      canalOrigen: z
        .string()
        .optional()
        .describe('Canal de origen: WhatsApp, Instagram, Facebook, Telegram, Correo electrónico o Web'),
      etiquetas: z.array(z.string()).optional().describe('Etiquetas (opcional)'),
      notas: z.string().optional().describe('Notas libres (opcional)'),
    },
  },
  async ({ nombre, correo, empresa, telefono, canalOrigen, etiquetas, notas }) => {
    const supabase = obtenerSupabase()
    if (!supabase) return falloConfig()

    const { data: existentes, error: errorBusqueda } = await supabase
      .from('contactos')
      .select('id, nombre, correo')
      .ilike('correo', escaparPatron(correo))
      .limit(1)
    if (errorBusqueda) {
      return fallo(`No se pudo verificar si el correo ya existe: ${errorBusqueda.message}`)
    }
    const duplicado = existentes?.[0]
    if (duplicado) {
      return fallo(
        `Ya existe un contacto con el correo ${correo} (${String(duplicado.nombre)}, id: ${String(duplicado.id)}). No se creó un duplicado.`,
      )
    }

    const { data, error } = await supabase
      .from('contactos')
      .insert({
        id: crypto.randomUUID(),
        nombre,
        correo,
        empresa,
        telefono: telefono ?? '',
        canal_origen: canalOrigen ?? 'Web',
        etiquetas: etiquetas ?? [],
        notas: notas ?? '',
        fecha_registro: new Date().toISOString(),
      })
      .select()
      .single()
    if (error) return fallo(`No se pudo crear el contacto: ${error.message}`)
    return exito(data)
  },
)

// 3) -----------------------------------------------------------------------
server.registerTool(
  'obtener_contacto',
  {
    description:
      'Obtiene un contacto por id, junto con sus conteos y las listas de sus conversaciones (con el último mensaje de cada una) y sus oportunidades.',
    inputSchema: {
      id: z.string().min(1).describe('Id del contacto'),
    },
  },
  async ({ id }) => {
    const supabase = obtenerSupabase()
    if (!supabase) return falloConfig()

    const { data: contacto, error: errorContacto } = await supabase
      .from('contactos')
      .select('*')
      .eq('id', id)
      .maybeSingle()
    if (errorContacto) return fallo(`No se pudo obtener el contacto: ${errorContacto.message}`)
    if (!contacto) return fallo(`No se encontró un contacto con id ${id}.`)

    const [conversacionesRes, oportunidadesRes] = await Promise.all([
      supabase
        .from('conversaciones')
        .select('*')
        .eq('contacto_id', id)
        .order('fecha_ultimo_mensaje', { ascending: false }),
      supabase
        .from('oportunidades')
        .select('*')
        .eq('contacto_id', id)
        .order('fecha_creacion', { ascending: false }),
    ])
    if (conversacionesRes.error) {
      return fallo(`No se pudieron obtener las conversaciones: ${conversacionesRes.error.message}`)
    }
    if (oportunidadesRes.error) {
      return fallo(`No se pudieron obtener las oportunidades: ${oportunidadesRes.error.message}`)
    }

    const conversacionesConUltimo = await Promise.all(
      (conversacionesRes.data ?? []).map(async (conv) => {
        const { data: mensajes } = await supabase
          .from('mensajes')
          .select('*')
          .eq('conversacion_id', conv.id as string)
          .order('fecha', { ascending: false })
          .limit(1)
        return { ...conv, ultimo_mensaje: mensajes?.[0] ?? null }
      }),
    )

    return exito({
      contacto,
      conteos: {
        conversaciones: conversacionesConUltimo.length,
        oportunidades: (oportunidadesRes.data ?? []).length,
      },
      conversaciones: conversacionesConUltimo,
      oportunidades: oportunidadesRes.data ?? [],
    })
  },
)

// 4) -----------------------------------------------------------------------
server.registerTool(
  'listar_conversaciones',
  {
    description:
      'Lista conversaciones ordenadas por fecha del último mensaje (más recientes primero), con el nombre del contacto de cada una.',
    inputSchema: {
      estado: z
        .string()
        .optional()
        .describe('Filtrar por estado: Abierta, Pendiente o Resuelta'),
      canal: z.string().optional().describe('Filtrar por canal, p. ej. WhatsApp o Instagram'),
      limite: z.number().int().positive().optional().default(20).describe('Máximo de resultados (por defecto 20)'),
    },
  },
  async ({ estado, canal, limite }) => {
    const supabase = obtenerSupabase()
    if (!supabase) return falloConfig()

    let consulta = supabase
      .from('conversaciones')
      .select('*')
      .order('fecha_ultimo_mensaje', { ascending: false })
      .limit(limitar(limite, 20))

    if (estado) consulta = consulta.eq('estado', estado)
    if (canal) consulta = consulta.eq('canal', canal)

    const { data, error } = await consulta
    if (error) return fallo(`No se pudieron listar las conversaciones: ${error.message}`)

    const conversaciones = data ?? []
    const nombres = await nombresDeContactos(
      supabase,
      conversaciones.map((c) => c.contacto_id as string),
    )
    return exito(
      conversaciones.map((conv) => ({
        ...conv,
        contacto_nombre: nombres.get(conv.contacto_id as string) ?? null,
      })),
    )
  },
)

// 5) -----------------------------------------------------------------------
server.registerTool(
  'leer_conversacion',
  {
    description:
      'Lee una conversación completa: la conversación, sus mensajes en orden cronológico y el contacto asociado.',
    inputSchema: {
      id: z.string().min(1).describe('Id de la conversación'),
    },
  },
  async ({ id }) => {
    const supabase = obtenerSupabase()
    if (!supabase) return falloConfig()

    const { data: conversacion, error: errorConv } = await supabase
      .from('conversaciones')
      .select('*')
      .eq('id', id)
      .maybeSingle()
    if (errorConv) return fallo(`No se pudo obtener la conversación: ${errorConv.message}`)
    if (!conversacion) return fallo(`No se encontró una conversación con id ${id}.`)

    const [mensajesRes, contactoRes] = await Promise.all([
      supabase
        .from('mensajes')
        .select('*')
        .eq('conversacion_id', id)
        .order('fecha', { ascending: true }),
      supabase.from('contactos').select('*').eq('id', conversacion.contacto_id as string).maybeSingle(),
    ])
    if (mensajesRes.error) return fallo(`No se pudieron obtener los mensajes: ${mensajesRes.error.message}`)
    if (contactoRes.error) return fallo(`No se pudo obtener el contacto: ${contactoRes.error.message}`)

    return exito({
      conversacion,
      mensajes: mensajesRes.data ?? [],
      contacto: contactoRes.data ?? null,
    })
  },
)

// 6) -----------------------------------------------------------------------
server.registerTool(
  'responder_conversacion',
  {
    description:
      'Guarda una respuesta del agente en una conversación (autor: agente) y actualiza la fecha del último mensaje. Aclaración: la respuesta queda guardada en el CRM; el envío al canal real (WhatsApp, Instagram, etc.) depende de los webhooks/integraciones de cada canal, no de esta herramienta.',
    inputSchema: {
      id: z.string().min(1).describe('Id de la conversación a responder'),
      texto: z.string().trim().min(1).describe('Texto de la respuesta'),
    },
  },
  async ({ id, texto }) => {
    const supabase = obtenerSupabase()
    if (!supabase) return falloConfig()

    const { data: conversacion, error: errorConv } = await supabase
      .from('conversaciones')
      .select('id')
      .eq('id', id)
      .maybeSingle()
    if (errorConv) return fallo(`No se pudo verificar la conversación: ${errorConv.message}`)
    if (!conversacion) return fallo(`No se encontró una conversación con id ${id}.`)

    const fecha = new Date().toISOString()
    const { data: mensaje, error: errorMensaje } = await supabase
      .from('mensajes')
      .insert({
        id: crypto.randomUUID(),
        conversacion_id: id,
        autor: 'agente',
        contenido: texto,
        fecha,
      })
      .select()
      .single()
    if (errorMensaje) return fallo(`No se pudo guardar la respuesta: ${errorMensaje.message}`)

    const { error: errorActualizacion } = await supabase
      .from('conversaciones')
      .update({ fecha_ultimo_mensaje: fecha })
      .eq('id', id)
    if (errorActualizacion) {
      return fallo(
        `La respuesta se guardó (id: ${String(mensaje.id)}), pero no se pudo actualizar la fecha del último mensaje: ${errorActualizacion.message}`,
      )
    }

    return exito(mensaje)
  },
)

// 7) -----------------------------------------------------------------------
server.registerTool(
  'cambiar_estado_conversacion',
  {
    description: 'Cambia el estado de una conversación a Abierta, Pendiente o Resuelta.',
    inputSchema: {
      id: z.string().min(1).describe('Id de la conversación'),
      estado: z.enum(ESTADOS_CONVERSACION).describe('Nuevo estado'),
    },
  },
  async ({ id, estado }) => {
    const supabase = obtenerSupabase()
    if (!supabase) return falloConfig()

    const { data, error } = await supabase
      .from('conversaciones')
      .update({ estado })
      .eq('id', id)
      .select()
      .maybeSingle()
    if (error) return fallo(`No se pudo cambiar el estado: ${error.message}`)
    if (!data) return fallo(`No se encontró una conversación con id ${id}.`)
    return exito(data)
  },
)

// 8) -----------------------------------------------------------------------
server.registerTool(
  'listar_oportunidades',
  {
    description:
      'Lista oportunidades del CRM (por defecto las más recientes), con el nombre del contacto de cada una.',
    inputSchema: {
      etapa: z
        .string()
        .optional()
        .describe('Filtrar por etapa: Nuevo prospecto, Contactado, Calificado, Cotización, En negociación, Ganado o Perdido'),
      limite: z.number().int().positive().optional().default(50).describe('Máximo de resultados (por defecto 50)'),
    },
  },
  async ({ etapa, limite }) => {
    const supabase = obtenerSupabase()
    if (!supabase) return falloConfig()

    let consulta = supabase
      .from('oportunidades')
      .select('*')
      .order('fecha_creacion', { ascending: false })
      .limit(limitar(limite, 50))

    if (etapa) consulta = consulta.eq('etapa', etapa)

    const { data, error } = await consulta
    if (error) return fallo(`No se pudieron listar las oportunidades: ${error.message}`)

    const oportunidades = data ?? []
    const nombres = await nombresDeContactos(
      supabase,
      oportunidades.map((o) => o.contacto_id as string),
    )
    return exito(
      oportunidades.map((op) => ({
        ...op,
        contacto_nombre: nombres.get(op.contacto_id as string) ?? null,
      })),
    )
  },
)

// 9) -----------------------------------------------------------------------
server.registerTool(
  'crear_oportunidad',
  {
    description:
      'Crea una oportunidad para un contacto existente. El valor debe ser mayor que 0; si no se indica etapa, queda como Nuevo prospecto.',
    inputSchema: {
      nombre: z.string().trim().min(1).describe('Nombre de la oportunidad'),
      contactoId: z.string().min(1).describe('Id del contacto asociado'),
      valor: z.number().positive().describe('Valor estimado (debe ser > 0)'),
      etapa: z.enum(ETAPAS_OPORTUNIDAD).optional().describe('Etapa inicial (por defecto: Nuevo prospecto)'),
      notas: z.string().optional().describe('Notas libres (opcional)'),
    },
  },
  async ({ nombre, contactoId, valor, etapa, notas }) => {
    const supabase = obtenerSupabase()
    if (!supabase) return falloConfig()

    const { data: contacto, error: errorContacto } = await supabase
      .from('contactos')
      .select('id, nombre')
      .eq('id', contactoId)
      .maybeSingle()
    if (errorContacto) return fallo(`No se pudo verificar el contacto: ${errorContacto.message}`)
    if (!contacto) return fallo(`No se encontró un contacto con id ${contactoId}; no se creó la oportunidad.`)

    const { data, error } = await supabase
      .from('oportunidades')
      .insert({
        id: crypto.randomUUID(),
        nombre,
        contacto_id: contactoId,
        valor,
        etapa: etapa ?? 'Nuevo prospecto',
        notas: notas ?? '',
        fecha_creacion: new Date().toISOString(),
      })
      .select()
      .single()
    if (error) return fallo(`No se pudo crear la oportunidad: ${error.message}`)
    return exito({
      ...data,
      contacto_nombre: contacto.nombre as string,
    })
  },
)

// 10) ----------------------------------------------------------------------
server.registerTool(
  'cambiar_etapa_oportunidad',
  {
    description:
      'Mueve una oportunidad a otra etapa del pipeline: Nuevo prospecto, Contactado, Calificado, Cotización, En negociación, Ganado o Perdido.',
    inputSchema: {
      id: z.string().min(1).describe('Id de la oportunidad'),
      etapa: z.enum(ETAPAS_OPORTUNIDAD).describe('Nueva etapa'),
    },
  },
  async ({ id, etapa }) => {
    const supabase = obtenerSupabase()
    if (!supabase) return falloConfig()

    const { data, error } = await supabase
      .from('oportunidades')
      .update({ etapa })
      .eq('id', id)
      .select()
      .maybeSingle()
    if (error) return fallo(`No se pudo cambiar la etapa: ${error.message}`)
    if (!data) return fallo(`No se encontró una oportunidad con id ${id}.`)
    return exito(data)
  },
)

// 11) ----------------------------------------------------------------------
server.registerTool(
  'resumen_dashboard',
  {
    description:
      'Resumen general del CRM, con los mismos indicadores que el dashboard de la app: total de contactos, conversaciones por estado (Abierta/Pendiente/Resuelta), oportunidades activas y su valor total, y el pipeline por etapa.',
    inputSchema: {},
  },
  async () => {
    const supabase = obtenerSupabase()
    if (!supabase) return falloConfig()

    const contar = (tabla: string, columna?: string, valor?: string) => {
      let consulta = supabase.from(tabla).select('*', { count: 'exact', head: true })
      if (columna && valor) consulta = consulta.eq(columna, valor)
      return consulta
    }

    const [totalContactosRes, abiertasRes, pendientesRes, resueltasRes, oportunidadesRes] =
      await Promise.all([
        contar('contactos'),
        contar('conversaciones', 'estado', 'Abierta'),
        contar('conversaciones', 'estado', 'Pendiente'),
        contar('conversaciones', 'estado', 'Resuelta'),
        supabase.from('oportunidades').select('etapa, valor'),
      ])

    const errorConteo =
      totalContactosRes.error ?? abiertasRes.error ?? pendientesRes.error ?? resueltasRes.error
    if (errorConteo) return fallo(`No se pudo obtener el resumen: ${errorConteo.message}`)
    if (oportunidadesRes.error) {
      return fallo(`No se pudieron obtener las oportunidades: ${oportunidadesRes.error.message}`)
    }

    const oportunidades = (oportunidadesRes.data ?? []) as { etapa: string; valor: unknown }[]
    const activas = oportunidades.filter((o) => o.etapa !== 'Ganado' && o.etapa !== 'Perdido')
    const valorActivas = activas.reduce((total, o) => total + Number(o.valor ?? 0), 0)

    const pipeline = ETAPAS_OPORTUNIDAD.map((etapa) => {
      const deEtapa = oportunidades.filter((o) => o.etapa === etapa)
      return {
        etapa,
        conteo: deEtapa.length,
        valor_total: deEtapa.reduce((total, o) => total + Number(o.valor ?? 0), 0),
      }
    })

    return exito({
      total_contactos: totalContactosRes.count ?? 0,
      conversaciones_abiertas: abiertasRes.count ?? 0,
      conversaciones_pendientes: pendientesRes.count ?? 0,
      conversaciones_resueltas: resueltasRes.count ?? 0,
      total_conversaciones:
        (abiertasRes.count ?? 0) + (pendientesRes.count ?? 0) + (resueltasRes.count ?? 0),
      oportunidades_activas: activas.length,
      valor_oportunidades_activas: valorActivas,
      oportunidades_por_etapa: pipeline,
    })
  },
)

// 12) ----------------------------------------------------------------------
server.registerTool(
  'buscar_en_crm',
  {
    description:
      'Busca un texto en todo el CRM: contactos (nombre, empresa, correo), oportunidades (nombre) y mensajes (contenido). Devuelve las coincidencias agrupadas; útil para responder preguntas de negocio con contexto real.',
    inputSchema: {
      consulta: z.string().trim().min(1).describe('Texto a buscar en todo el CRM'),
    },
  },
  async ({ consulta: textoBuscado }) => {
    const supabase = obtenerSupabase()
    if (!supabase) return falloConfig()

    const patron = escaparPatron(textoBuscado)
    const [contactosRes, oportunidadesRes, mensajesRes] = await Promise.all([
      supabase
        .from('contactos')
        .select('*')
        .or(`nombre.ilike.%${patron}%,correo.ilike.%${patron}%,empresa.ilike.%${patron}%`)
        .limit(20),
      supabase
        .from('oportunidades')
        .select('*')
        .ilike('nombre', `%${patron}%`)
        .limit(20),
      supabase
        .from('mensajes')
        .select('*')
        .ilike('contenido', `%${patron}%`)
        .order('fecha', { ascending: false })
        .limit(20),
    ])

    if (contactosRes.error) return fallo(`No se pudieron buscar contactos: ${contactosRes.error.message}`)
    if (oportunidadesRes.error) return fallo(`No se pudieron buscar oportunidades: ${oportunidadesRes.error.message}`)
    if (mensajesRes.error) return fallo(`No se pudieron buscar mensajes: ${mensajesRes.error.message}`)

    // Adjunta el nombre del contacto a las oportunidades encontradas.
    const oportunidades = oportunidadesRes.data ?? []
    const nombres = await nombresDeContactos(
      supabase,
      oportunidades.map((o) => o.contacto_id as string),
    )

    return exito({
      consulta: textoBuscado,
      contactos: contactosRes.data ?? [],
      oportunidades: oportunidades.map((op) => ({
        ...op,
        contacto_nombre: nombres.get(op.contacto_id as string) ?? null,
      })),
      mensajes: mensajesRes.data ?? [],
    })
  },
)

// 13) ----------------------------------------------------------------------
server.registerTool(
  'listar_tareas',
  {
    description: 'Lista las tareas del CRM, ordenadas por vencimiento. Se puede filtrar por completadas.',
    inputSchema: {
      completada: z.boolean().optional().describe('true = solo completadas, false = solo pendientes'),
      limite: z.number().int().positive().optional().default(50).describe('Máximo de resultados'),
    },
  },
  async ({ completada, limite }) => {
    const supabase = obtenerSupabase()
    if (!supabase) return falloConfig()

    let consulta = supabase
      .from('tareas')
      .select('*')
      .order('vencimiento', { ascending: true, nullsFirst: false })
      .limit(limitar(limite, 50))
    if (completada !== undefined) consulta = consulta.eq('completada', completada)

    const { data, error } = await consulta
    if (error) return fallo(`No se pudieron listar las tareas: ${error.message}`)
    return exito(data ?? [])
  },
)

// 14) ----------------------------------------------------------------------
server.registerTool(
  'crear_tarea',
  {
    description: 'Crea una tarea o recordatorio, opcionalmente ligada a un contacto.',
    inputSchema: {
      titulo: z.string().trim().min(1).describe('Título de la tarea'),
      descripcion: z.string().optional(),
      contactoId: z.string().optional().describe('Id del contacto (opcional)'),
      prioridad: z.enum(['Baja', 'Media', 'Alta']).optional(),
      vencimiento: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().describe('YYYY-MM-DD'),
    },
  },
  async ({ titulo, descripcion, contactoId, prioridad, vencimiento }) => {
    const supabase = obtenerSupabase()
    if (!supabase) return falloConfig()

    const { data, error } = await supabase
      .from('tareas')
      .insert({
        titulo,
        descripcion: descripcion ?? '',
        contacto_id: contactoId ?? null,
        prioridad: prioridad ?? 'Media',
        vencimiento: vencimiento ?? null,
      })
      .select()
      .single()
    if (error) return fallo(`No se pudo crear la tarea: ${error.message}`)
    return exito(data)
  },
)

// ---------------------------------------------------------------------------
// Arranque por stdio
// ---------------------------------------------------------------------------

async function main(): Promise<void> {
  const transport = new StdioServerTransport()
  await server.connect(transport)
  console.error('[crm-mcp] Servidor MCP del CRM listo (transporte stdio).')
}

main().catch((error: unknown) => {
  console.error('[crm-mcp] Error al iniciar el servidor:', error)
  process.exit(1)
})
