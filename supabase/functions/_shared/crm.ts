// Helpers compartidos de Nexo CRM para Edge Functions (Deno).
// Cliente admin con service_role: úsalo SOLO en functions (server-side).
import { createClient } from 'jsr:@supabase/supabase-js@2'
import type { SupabaseClient } from 'jsr:@supabase/supabase-js@2'

// Registro JSON dinámico (payloads de proveedores externos).
export type JsonRecord = Record<string, any>

export const CANALES_VALIDOS = [
  'WhatsApp',
  'Instagram',
  'Facebook',
  'Telegram',
  'Correo electrónico',
  'Web',
] as const

export const ETAPAS_VALIDAS = [
  'Nuevo prospecto',
  'Contactado',
  'Calificado',
  'Cotización',
  'En negociación',
  'Ganado',
  'Perdido',
] as const

export const CORS_HEADERS: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers':
    'authorization, apikey, content-type, x-api-key, x-webhook-secret',
  'Access-Control-Allow-Methods': 'GET, POST, PATCH, DELETE, OPTIONS',
}

const ALIAS_CANALES: Record<string, string> = {
  telegram: 'Telegram',
  whatsapp: 'WhatsApp',
  instagram: 'Instagram',
  facebook: 'Facebook',
  web: 'Web',
  correo: 'Correo electrónico',
  'correo electrónico': 'Correo electrónico',
  'correo electronico': 'Correo electrónico',
  email: 'Correo electrónico',
  mail: 'Correo electrónico',
}

/** Devuelve un canal válido; cualquier alias/valor desconocido cae a 'Web'. */
export function normalizarCanal(canal: unknown): string {
  if (typeof canal !== 'string') return 'Web'
  const limpio = canal.trim()
  if ((CANALES_VALIDOS as readonly string[]).includes(limpio)) return limpio
  return ALIAS_CANALES[limpio.toLowerCase()] ?? 'Web'
}

export function crearClienteAdmin(): SupabaseClient {
  return createClient(
    Deno.env.get('SUPABASE_URL')!,
    Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,
    { auth: { persistSession: false, autoRefreshToken: false } },
  )
}

export function respuestaJson(datos: unknown, status = 200): Response {
  return new Response(JSON.stringify(datos), {
    status,
    headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' },
  })
}

/** Devuelve Response 204 si es preflight OPTIONS; null en caso contrario. */
export function manejarCors(req: Request): Response | null {
  if (req.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: CORS_HEADERS })
  }
  return null
}

/** Lee el cuerpo JSON; devuelve null si no es JSON válido. */
export async function leerJson(req: Request): Promise<JsonRecord | null> {
  try {
    const datos = await req.json()
    if (typeof datos !== 'object' || datos === null || Array.isArray(datos)) return null
    return datos as JsonRecord
  } catch {
    return null
  }
}

export function textoSeguro(valor: unknown): string {
  return typeof valor === 'string' ? valor.trim() : ''
}

/** Inserta un evento en webhook_eventos. Nunca lanza. */
export async function registrarEvento(
  supabase: SupabaseClient,
  canal: string,
  tipo: string,
  payload: unknown,
): Promise<void> {
  try {
    await supabase.from('webhook_eventos').insert({
      canal,
      tipo,
      payload: (payload ?? {}) as JsonRecord,
    })
  } catch (error) {
    console.error('No se pudo registrar webhook_evento:', error)
  }
}

export interface ParamsBuscarOCrearContacto {
  canal: string
  idExterno: string
  nombre?: string | null
  correo?: string | null
  telefono?: string | null
  empresa?: string | null
}

/**
 * Busca un contacto por canal_ids[canal] == idExterno (contains de PostgREST).
 * Si no existe, lo crea (con correo placeholder si no hay correo real).
 * Devuelve la fila del contacto.
 */
export async function buscarOCrearContacto(
  supabase: SupabaseClient,
  params: ParamsBuscarOCrearContacto,
): Promise<JsonRecord> {
  const canal = normalizarCanal(params.canal)
  const idExterno = String(params.idExterno ?? '').trim()
  if (!idExterno) throw new Error('idExterno es obligatorio para buscar el contacto')

  const { data: encontrados, error: errorBusqueda } = await supabase
    .from('contactos')
    .select('*')
    .contains('canal_ids', { [canal]: idExterno })
    .limit(1)
  if (errorBusqueda) throw new Error(errorBusqueda.message)
  if (encontrados && encontrados.length > 0) return encontrados[0] as JsonRecord

  // Fallback por correo: evita duplicados si ya existe un contacto con ese correo.
  const correo = textoSeguro(params.correo)
  if (correo) {
    const { data: porCorreo, error: errorCorreo } = await supabase
      .from('contactos')
      .select('*')
      .eq('correo', correo)
      .limit(1)
    if (errorCorreo) throw new Error(errorCorreo.message)
    if (porCorreo && porCorreo.length > 0) {
      const existente = porCorreo[0] as JsonRecord
      const canalIds = {
        ...(typeof existente.canal_ids === 'object' && existente.canal_ids !== null
          ? (existente.canal_ids as JsonRecord)
          : {}),
        [canal]: idExterno,
      }
      const { data: actualizado, error: errorUpdate } = await supabase
        .from('contactos')
        .update({ canal_ids: canalIds })
        .eq('id', existente.id)
        .select('*')
        .single()
      if (!errorUpdate && actualizado) return actualizado as JsonRecord
      return { ...existente, canal_ids: canalIds }
    }
  }

  const nombre = textoSeguro(params.nombre) || `Contacto ${idExterno}`
  const correoFinal = correo || `${canal}-${idExterno}@ejemplo.com`

  const { data: creado, error: errorCreacion } = await supabase
    .from('contactos')
    .insert({
      id: crypto.randomUUID(),
      nombre,
      correo: correoFinal,
      telefono: textoSeguro(params.telefono),
      empresa: textoSeguro(params.empresa),
      canal_origen: canal,
      canal_ids: { [canal]: idExterno },
      etiquetas: [],
      notas: '',
      fecha_registro: new Date().toISOString(),
    })
    .select('*')
    .single()
  if (errorCreacion) throw new Error(errorCreacion.message)
  return creado as JsonRecord
}

export interface ParamsGuardarMensaje {
  contacto: JsonRecord | string
  canal: string
  texto: string
  autor: 'contacto' | 'agente'
  esBorrador?: boolean
}

/**
 * Guarda un mensaje en la conversación Abierta/Pendiente más reciente del
 * contacto en ese canal (crea la conversación si no hay ninguna), inserta el
 * mensaje y actualiza fecha_ultimo_mensaje. Devuelve la conversación,
 * con `mensajes: [mensajeInsertado]` como extra práctico.
 */
export async function guardarMensajeEnConversacion(
  supabase: SupabaseClient,
  params: ParamsGuardarMensaje,
): Promise<JsonRecord> {
  const canal = normalizarCanal(params.canal)
  const contactoId = typeof params.contacto === 'string' ? params.contacto : params.contacto.id
  if (!contactoId) throw new Error('contacto.id es obligatorio para guardar el mensaje')
  const texto = params.texto
  if (!texto || !texto.trim()) throw new Error('texto es obligatorio para guardar el mensaje')
  const autor = params.autor === 'agente' ? 'agente' : 'contacto'
  const ahora = new Date().toISOString()

  const { data: abiertas, error: errorConv } = await supabase
    .from('conversaciones')
    .select('*')
    .eq('contacto_id', contactoId)
    .eq('canal', canal)
    .in('estado', ['Abierta', 'Pendiente'])
    .order('fecha_ultimo_mensaje', { ascending: false })
    .limit(1)
  if (errorConv) throw new Error(errorConv.message)

  let conversacion: JsonRecord
  if (abiertas && abiertas.length > 0) {
    conversacion = abiertas[0] as JsonRecord
  } else {
    const { data: creada, error: errorCrear } = await supabase
      .from('conversaciones')
      .insert({
        id: crypto.randomUUID(),
        contacto_id: contactoId,
        canal,
        fecha_ultimo_mensaje: ahora,
        prioridad: 'Media',
        estado: 'Abierta',
        etiquetas: [],
      })
      .select('*')
      .single()
    if (errorCrear) throw new Error(errorCrear.message)
    conversacion = creada as JsonRecord
  }

  const { data: mensaje, error: errorMensaje } = await supabase
    .from('mensajes')
    .insert({
      id: crypto.randomUUID(),
      conversacion_id: conversacion.id,
      autor,
      contenido: texto,
      fecha: ahora,
      es_borrador: params.esBorrador ?? false,
    })
    .select('*')
    .single()
  if (errorMensaje) throw new Error(errorMensaje.message)

  const { error: errorFecha } = await supabase
    .from('conversaciones')
    .update({ fecha_ultimo_mensaje: ahora })
    .eq('id', conversacion.id)
  if (errorFecha) throw new Error(errorFecha.message)

  return { ...conversacion, fecha_ultimo_mensaje: ahora, mensajes: [mensaje as JsonRecord] }
}
