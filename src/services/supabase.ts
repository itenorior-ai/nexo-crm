import { createClient } from '@supabase/supabase-js'
import type { SupabaseClient } from '@supabase/supabase-js'
import type {
  Contact,
  Conversation,
  CRMData,
  Message,
  ModoControl,
  Opportunity,
} from '../types'

/**
 * Persistencia en Supabase (PostgreSQL en la nube).
 *
 * La configuración (URL y clave pública "anon") viene de variables de
 * entorno VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY (ver .env.example).
 * La clave anon es pública por diseño: quien protege los datos es RLS.
 * En esta fase demo las políticas RLS permiten acceso anónimo total
 * (ver supabase/migrations); en producción deben limitarse a usuarios
 * autenticados.
 *
 * Si no hay configuración, la app sigue usando localStorage
 * (ver services/storage.ts).
 */

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined
const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined

export function haySupabaseConfigurado(): boolean {
  return Boolean(url && anonKey)
}

let cliente: SupabaseClient | null = null

export function obtenerSupabase(): SupabaseClient | null {
  if (!haySupabaseConfigurado()) return null
  if (!cliente) cliente = createClient(url as string, anonKey as string)
  return cliente
}

// ---------- Tipos de fila tal como viven en PostgreSQL (snake_case) ----------

interface ContactoRow extends Omit<Contact, 'canalOrigen' | 'fechaRegistro'> {
  canal_origen: Contact['canalOrigen']
  fecha_registro: string
}
interface ConversacionRow
  extends Omit<
    Conversation,
    | 'contactoId'
    | 'mensajes'
    | 'fechaUltimoMensaje'
    | 'modoControl'
    | 'motivoEscalamiento'
    | 'categoria'
    | 'resumenIA'
    | 'asignadoA'
  > {
  contacto_id: string
  fecha_ultimo_mensaje: string
  modo_control?: string
  motivo_escalamiento?: string
  categoria?: string
  resumen_ia?: string
  asignado_a?: string
}
interface MensajeRow extends Omit<Message, 'fecha' | 'esBorrador'> {
  conversacion_id: string
  fecha: string
  es_borrador?: boolean
}
interface OportunidadRow extends Omit<Opportunity, 'contactoId' | 'fechaCreacion'> {
  contacto_id: string
  fecha_creacion: string
  valor: number
}

function comoEtiquetas(valor: unknown): string[] {
  return Array.isArray(valor) ? valor.map(String) : []
}

function errorDeSupabase(contexto: string, message: string): Error {
  return new Error(`${contexto}: ${message}`)
}

/**
 * Lee todo el CRM desde Supabase y lo reconstruye como CRMData.
 * Devuelve null si la base está vacía (primer uso: la app siembra datos).
 */
export async function cargarDesdeSupabase(): Promise<CRMData | null> {
  const supabase = obtenerSupabase()
  if (!supabase) throw new Error('Supabase no está configurado (faltan VITE_SUPABASE_URL o VITE_SUPABASE_ANON_KEY).')

  const [contactosRes, conversacionesRes, mensajesRes, oportunidadesRes] = await Promise.all([
    supabase.from('contactos').select('*'),
    supabase.from('conversaciones').select('*'),
    supabase.from('mensajes').select('*').order('fecha', { ascending: true }),
    supabase.from('oportunidades').select('*'),
  ])

  const fallo =
    contactosRes.error ?? conversacionesRes.error ?? mensajesRes.error ?? oportunidadesRes.error
  if (fallo) throw errorDeSupabase('No se pudo leer Supabase', fallo.message)

  const contactosRows = (contactosRes.data ?? []) as unknown as ContactoRow[]
  const conversacionesRows = (conversacionesRes.data ?? []) as unknown as ConversacionRow[]
  const mensajesRows = (mensajesRes.data ?? []) as unknown as MensajeRow[]
  const oportunidadesRows = (oportunidadesRes.data ?? []) as unknown as OportunidadRow[]

  if (
    contactosRows.length === 0 &&
    conversacionesRows.length === 0 &&
    mensajesRows.length === 0 &&
    oportunidadesRows.length === 0
  ) {
    return null
  }

  const mensajesPorConversacion = new Map<string, Message[]>()
  for (const fila of mensajesRows) {
    const lista = mensajesPorConversacion.get(fila.conversacion_id) ?? []
    lista.push({
      id: fila.id,
      autor: fila.autor,
      contenido: fila.contenido,
      fecha: fila.fecha,
      esBorrador: Boolean(fila.es_borrador),
    })
    mensajesPorConversacion.set(fila.conversacion_id, lista)
  }

  return {
    contactos: contactosRows.map((f) => ({
      id: f.id,
      nombre: f.nombre,
      correo: f.correo,
      telefono: f.telefono ?? '',
      empresa: f.empresa,
      canalOrigen: f.canal_origen,
      etiquetas: comoEtiquetas(f.etiquetas),
      notas: f.notas ?? '',
      fechaRegistro: f.fecha_registro,
    })),
    conversaciones: conversacionesRows.map((f) => ({
      id: f.id,
      contactoId: f.contacto_id,
      canal: f.canal,
      mensajes: mensajesPorConversacion.get(f.id) ?? [],
      fechaUltimoMensaje: f.fecha_ultimo_mensaje,
      prioridad: f.prioridad,
      estado: f.estado,
      etiquetas: comoEtiquetas(f.etiquetas),
      modoControl:
        f.modo_control === 'copiloto' || f.modo_control === 'autonomo'
          ? (f.modo_control as ModoControl)
          : 'humano',
      motivoEscalamiento: f.motivo_escalamiento ?? '',
      categoria: f.categoria ?? '',
      resumenIA: f.resumen_ia ?? '',
      asignadoA: f.asignado_a ?? '',
    })),
    oportunidades: oportunidadesRows.map((f) => ({
      id: f.id,
      nombre: f.nombre,
      contactoId: f.contacto_id,
      valor: Number(f.valor ?? 0),
      etapa: f.etapa,
      notas: f.notas ?? '',
      fechaCreacion: f.fecha_creacion,
    })),
  }
}

async function ejecutarGuardado(datos: CRMData): Promise<void> {
  const supabase = obtenerSupabase()
  if (!supabase) throw new Error('Supabase no está configurado.')

  // 1) Borrados: filas que ya no están en el estado actual (hijas primero).
  const idsActuales = {
    contactos: new Set(datos.contactos.map((c) => c.id)),
    conversaciones: new Set(datos.conversaciones.map((c) => c.id)),
    mensajes: new Set<string>(),
    oportunidades: new Set(datos.oportunidades.map((o) => o.id)),
  }
  for (const conv of datos.conversaciones) {
    for (const msg of conv.mensajes) idsActuales.mensajes.add(msg.id)
  }

  const tablas: { nombre: 'contactos' | 'conversaciones' | 'mensajes' | 'oportunidades'; vigentes: Set<string> }[] = [
    { nombre: 'mensajes', vigentes: idsActuales.mensajes },
    { nombre: 'oportunidades', vigentes: idsActuales.oportunidades },
    { nombre: 'conversaciones', vigentes: idsActuales.conversaciones },
    { nombre: 'contactos', vigentes: idsActuales.contactos },
  ]
  for (const tabla of tablas) {
    const { data, error } = await supabase.from(tabla.nombre).select('id')
    if (error) throw errorDeSupabase('No se pudo leer Supabase al guardar', error.message)
    const aBorrar = ((data ?? []) as { id: string }[])
      .map((r) => r.id)
      .filter((id) => !tabla.vigentes.has(id))
    if (aBorrar.length > 0) {
      const { error: errorBorrado } = await supabase.from(tabla.nombre).delete().in('id', aBorrar)
      if (errorBorrado) throw errorDeSupabase(`No se pudo borrar en ${tabla.nombre}`, errorBorrado.message)
    }
  }

  // 2) Upserts: padres primero para respetar las claves foráneas.
  const filasContactos = datos.contactos.map((c) => ({
    id: c.id, nombre: c.nombre, correo: c.correo, telefono: c.telefono,
    empresa: c.empresa, canal_origen: c.canalOrigen, etiquetas: c.etiquetas,
    notas: c.notas, fecha_registro: c.fechaRegistro,
  }))
  const filasConversaciones = datos.conversaciones.map((c) => ({
    id: c.id, contacto_id: c.contactoId, canal: c.canal,
    fecha_ultimo_mensaje: c.fechaUltimoMensaje, prioridad: c.prioridad,
    estado: c.estado, etiquetas: c.etiquetas,
    modo_control: c.modoControl ?? 'humano',
    motivo_escalamiento: c.motivoEscalamiento ?? '',
    categoria: c.categoria ?? '',
    resumen_ia: c.resumenIA ?? '',
    asignado_a: c.asignadoA ?? '',
  }))
  const filasMensajes = datos.conversaciones.flatMap((c) =>
    c.mensajes.map((m) => ({
      id: m.id, conversacion_id: c.id, autor: m.autor, contenido: m.contenido, fecha: m.fecha,
      es_borrador: m.esBorrador ?? false,
    })),
  )
  const filasOportunidades = datos.oportunidades.map((o) => ({
    id: o.id, nombre: o.nombre, contacto_id: o.contactoId, valor: o.valor,
    etapa: o.etapa, notas: o.notas, fecha_creacion: o.fechaCreacion,
  }))

  const upserts: { nombre: string; filas: Record<string, unknown>[] }[] = [
    { nombre: 'contactos', filas: filasContactos },
    { nombre: 'conversaciones', filas: filasConversaciones },
    { nombre: 'mensajes', filas: filasMensajes },
    { nombre: 'oportunidades', filas: filasOportunidades },
  ]
  for (const { nombre, filas } of upserts) {
    if (filas.length === 0) continue
    const { error } = await supabase.from(nombre).upsert(filas)
    if (error) throw errorDeSupabase(`No se pudo guardar en ${nombre}`, error.message)
  }
}

// Cola simple: los guardados nunca se solapan (evita condiciones de carrera).
let cola: Promise<void> = Promise.resolve()

export function guardarEnSupabase(datos: CRMData): Promise<void> {
  cola = cola.then(
    () => ejecutarGuardado(datos),
    () => ejecutarGuardado(datos),
  )
  return cola
}

// ---------- Configuraciones (sección Integraciones) ----------

export interface ConfiguracionCanal {
  habilitado: boolean
  nota?: string
}

/** Lee la tabla `configuraciones` (clave -> valor jsonb). */
export async function cargarConfiguraciones(): Promise<
  Record<string, ConfiguracionCanal>
> {
  const supabase = obtenerSupabase()
  if (!supabase) return {}
  const { data, error } = await supabase.from('configuraciones').select('clave, valor')
  if (error) throw errorDeSupabase('No se pudieron leer las configuraciones', error.message)
  const resultado: Record<string, ConfiguracionCanal> = {}
  for (const fila of (data ?? []) as { clave: string; valor: ConfiguracionCanal }[]) {
    resultado[fila.clave] = {
      habilitado: Boolean(fila.valor?.habilitado),
      nota: fila.valor?.nota,
    }
  }
  return resultado
}

/** Guarda una configuración puntual (upsert por clave). */
export async function guardarConfiguracion(
  clave: string,
  valor: ConfiguracionCanal,
): Promise<void> {
  const supabase = obtenerSupabase()
  if (!supabase) throw new Error('Supabase no está configurado.')
  const { error } = await supabase.from('configuraciones').upsert({
    clave,
    valor,
    actualizado_en: new Date().toISOString(),
  })
  if (error) throw errorDeSupabase('No se pudo guardar la configuración', error.message)
}
