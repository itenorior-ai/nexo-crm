// API REST del CRM (demo). Auth: header x-api-key == env CRM_API_KEY.
// Rutas tras /crm-api:
//   GET    /contactos | GET /contactos/:id | POST /contactos
//   PATCH  /contactos/:id | DELETE /contactos/:id
//   GET    /conversaciones | GET /conversaciones/:id | POST /conversaciones/mensaje
//   GET    /oportunidades | POST /oportunidades | PATCH /oportunidades/:id
//   GET    /resumen
// Secretos leídos: SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY (plataforma), CRM_API_KEY.
import {
  crearClienteAdmin,
  ETAPAS_VALIDAS,
  guardarMensajeEnConversacion,
  leerJson,
  manejarCors,
  normalizarCanal,
  registrarEvento,
  respuestaJson,
  textoSeguro,
} from '../_shared/crm.ts'
import type { JsonRecord } from '../_shared/crm.ts'
import type { SupabaseClient } from 'jsr:@supabase/supabase-js@2'

function errorJson(mensaje: string, status: number): Response {
  return respuestaJson({ error: mensaje }, status)
}

function esNoEncontrado(error: { code?: string } | null): boolean {
  return error?.code === 'PGRST116'
}

function errorDeSupabase(
  error: { message: string; code?: string } | null,
  statusPorDefecto = 500,
): Response {
  if (!error) return errorJson('Error interno', statusPorDefecto)
  if (error.code === '23505') return errorJson('Ya existe un registro con ese id', 409)
  if (error.code === '23503') return errorJson('Referencia inválida (contacto inexistente)', 400)
  return errorJson(error.message, statusPorDefecto)
}

/** Extrae segmentos tras '/crm-api' del pathname. */
function segmentosDeRuta(req: Request): string[] {
  const pathname = new URL(req.url).pathname
  const indice = pathname.indexOf('/crm-api')
  const resto = indice >= 0 ? pathname.slice(indice + '/crm-api'.length) : pathname
  return resto.split('/').filter((s) => s.length > 0).map(decodeURIComponent)
}

function esObjetoPlano(valor: unknown): boolean {
  return typeof valor === 'object' && valor !== null && !Array.isArray(valor)
}

/** Construye el objeto de inserción de un contacto desde el body. */
function filaContactoDesdeBody(body: JsonRecord): JsonRecord {
  return {
    id: textoSeguro(body.id) || crypto.randomUUID(),
    nombre: textoSeguro(body.nombre),
    correo: textoSeguro(body.correo),
    telefono: textoSeguro(body.telefono),
    empresa: typeof body.empresa === 'string' ? body.empresa.trim() : '',
    canal_origen: normalizarCanal(body.canal_origen ?? body.canalOrigen ?? 'Web'),
    canal_ids: esObjetoPlano(body.canal_ids) ? body.canal_ids : {},
    etiquetas: Array.isArray(body.etiquetas) ? body.etiquetas.map(String) : [],
    notas: typeof body.notas === 'string' ? body.notas : '',
    fecha_registro: textoSeguro(body.fecha_registro) || new Date().toISOString(),
  }
}

/** Extrae solo campos permitidos de un PATCH de contacto. */
function parcheContactoDesdeBody(body: JsonRecord): JsonRecord | string {
  const parche: JsonRecord = {}

  if (body.nombre !== undefined) {
    const valor = textoSeguro(body.nombre)
    if (!valor) return 'nombre no puede estar vacío'
    parche.nombre = valor
  }
  if (body.correo !== undefined) {
    const valor = textoSeguro(body.correo)
    if (!valor) return 'correo no puede estar vacío'
    parche.correo = valor
  }
  if (body.telefono !== undefined) parche.telefono = textoSeguro(body.telefono)
  if (body.empresa !== undefined) {
    parche.empresa = typeof body.empresa === 'string' ? body.empresa.trim() : ''
  }
  const canal = body.canal_origen ?? body.canalOrigen
  if (canal !== undefined) parche.canal_origen = normalizarCanal(canal)
  if (body.etiquetas !== undefined) {
    if (!Array.isArray(body.etiquetas)) return 'etiquetas debe ser un array'
    parche.etiquetas = body.etiquetas.map(String)
  }
  if (body.notas !== undefined) {
    parche.notas = typeof body.notas === 'string' ? body.notas : String(body.notas ?? '')
  }
  if (body.canal_ids !== undefined) {
    if (!esObjetoPlano(body.canal_ids)) return 'canal_ids debe ser un objeto'
    parche.canal_ids = body.canal_ids
  }
  if (body.fecha_registro !== undefined) {
    const valor = textoSeguro(body.fecha_registro)
    if (valor) parche.fecha_registro = valor
  }
  return parche
}

async function verificarContactoExiste(
  supabase: SupabaseClient,
  contactoId: string,
): Promise<boolean> {
  const { data, error } = await supabase
    .from('contactos')
    .select('id')
    .eq('id', contactoId)
    .maybeSingle()
  if (error) throw new Error(error.message)
  return Boolean(data)
}

async function listarConversaciones(supabase: SupabaseClient): Promise<Response> {
  const { data: conversaciones, error } = await supabase
    .from('conversaciones')
    .select('*')
    .order('fecha_ultimo_mensaje', { ascending: false })
  if (error) return errorDeSupabase(error)

  const lista = (conversaciones ?? []) as JsonRecord[]
  if (lista.length === 0) return respuestaJson([], 200)

  const { data: mensajes, error: errorMensajes } = await supabase
    .from('mensajes')
    .select('*')
    .in('conversacion_id', lista.map((c) => c.id))
    .order('fecha', { ascending: true })
  if (errorMensajes) return errorDeSupabase(errorMensajes)

  const porConversacion = new Map<string, JsonRecord[]>()
  for (const msg of (mensajes ?? []) as JsonRecord[]) {
    const clave = String(msg.conversacion_id)
    const actual = porConversacion.get(clave) ?? []
    actual.push(msg)
    porConversacion.set(clave, actual)
  }
  return respuestaJson(
    lista.map((c) => ({ ...c, mensajes: porConversacion.get(String(c.id)) ?? [] })),
    200,
  )
}

async function obtenerConversacion(
  supabase: SupabaseClient,
  id: string,
): Promise<Response> {
  const { data, error } = await supabase
    .from('conversaciones')
    .select('*, mensajes(*)')
    .eq('id', id)
    .single()
  if (error) {
    if (esNoEncontrado(error)) return errorJson('Conversación no encontrada', 404)
    return errorDeSupabase(error)
  }
  const conv = data as JsonRecord
  const mensajes = (Array.isArray(conv.mensajes) ? conv.mensajes : []) as JsonRecord[]
  mensajes.sort((a, b) => String(a.fecha).localeCompare(String(b.fecha)))
  return respuestaJson({ ...conv, mensajes }, 200)
}

async function resumen(supabase: SupabaseClient): Promise<Response> {
  const [contactosRes, conversacionesRes, activasRes, mensajesRes, oportunidadesRes] =
    await Promise.all([
      supabase.from('contactos').select('id', { count: 'exact', head: true }),
      supabase.from('conversaciones').select('id', { count: 'exact', head: true }),
      supabase
        .from('conversaciones')
        .select('id', { count: 'exact', head: true })
        .in('estado', ['Abierta', 'Pendiente']),
      supabase.from('mensajes').select('id', { count: 'exact', head: true }),
      supabase.from('oportunidades').select('valor, etapa'),
    ])

  const fallo =
    contactosRes.error ?? conversacionesRes.error ?? activasRes.error ??
    mensajesRes.error ?? oportunidadesRes.error
  if (fallo) return errorDeSupabase(fallo)

  const oportunidades = (oportunidadesRes.data ?? []) as JsonRecord[]
  let valorActivas = 0
  let valorTotal = 0
  let activas = 0
  for (const op of oportunidades) {
    const valor = Number(op.valor ?? 0)
    valorTotal += valor
    if (op.etapa !== 'Ganado' && op.etapa !== 'Perdido') {
      activas += 1
      valorActivas += valor
    }
  }

  return respuestaJson(
    {
      contactos: contactosRes.count ?? 0,
      conversaciones: conversacionesRes.count ?? 0,
      conversaciones_activas: activasRes.count ?? 0,
      mensajes: mensajesRes.count ?? 0,
      oportunidades: oportunidades.length,
      oportunidades_activas: activas,
      valor_oportunidades_activas: valorActivas,
      valor_oportunidades_total: valorTotal,
    },
    200,
  )
}

Deno.serve(async (req: Request) => {
  const cors = manejarCors(req)
  if (cors) return cors

  const apiKeyEnv = Deno.env.get('CRM_API_KEY')
  if (!apiKeyEnv) return errorJson('CRM_API_KEY no configurada', 503)
  if (req.headers.get('x-api-key') !== apiKeyEnv) return errorJson('No autorizado', 401)

  const supabase = crearClienteAdmin()
  const segmentos = segmentosDeRuta(req)
  const metodo = req.method

  try {
    // GET /crm-api (raíz informativa)
    if (segmentos.length === 0) {
      if (metodo !== 'GET') return errorJson('Método no permitido', 405)
      return respuestaJson(
        {
          ok: true,
          servicio: 'crm-api',
          rutas: [
            'GET /contactos',
            'GET /contactos/:id',
            'POST /contactos',
            'PATCH /contactos/:id',
            'DELETE /contactos/:id',
            'GET /conversaciones',
            'GET /conversaciones/:id',
            'POST /conversaciones/mensaje',
            'GET /oportunidades',
            'POST /oportunidades',
            'PATCH /oportunidades/:id',
            'GET /resumen',
          ],
        },
        200,
      )
    }

    const [recurso, param] = segmentos

    // ---------- CONTACTOS ----------
    if (recurso === 'contactos' && segmentos.length === 1) {
      if (metodo === 'GET') {
        let consulta = supabase
          .from('contactos')
          .select('*')
          .order('fecha_registro', { ascending: false })
        const canalOrigen = textoSeguro(new URL(req.url).searchParams.get('canal_origen'))
        if (canalOrigen) consulta = consulta.eq('canal_origen', normalizarCanal(canalOrigen))
        const { data, error } = await consulta
        if (error) return errorDeSupabase(error)
        return respuestaJson(data ?? [], 200)
      }
      if (metodo === 'POST') {
        const body = await leerJson(req)
        if (!body) return errorJson('JSON inválido', 400)
        if (!textoSeguro(body.nombre) || !textoSeguro(body.correo)) {
          return errorJson('nombre y correo son obligatorios', 400)
        }
        const { data, error } = await supabase
          .from('contactos')
          .insert(filaContactoDesdeBody(body))
          .select('*')
          .single()
        if (error) return errorDeSupabase(error, 400)
        return respuestaJson(data, 201)
      }
      return errorJson('Método no permitido', 405)
    }

    if (recurso === 'contactos' && segmentos.length === 2) {
      const id = param
      if (metodo === 'GET') {
        const { data, error } = await supabase
          .from('contactos')
          .select('*')
          .eq('id', id)
          .single()
        if (error) {
          if (esNoEncontrado(error)) return errorJson('Contacto no encontrado', 404)
          return errorDeSupabase(error)
        }
        return respuestaJson(data, 200)
      }
      if (metodo === 'PATCH') {
        const body = await leerJson(req)
        if (!body) return errorJson('JSON inválido', 400)
        const parche = parcheContactoDesdeBody(body)
        if (typeof parche === 'string') return errorJson(parche, 400)
        if (Object.keys(parche).length === 0) {
          return errorJson('Sin campos válidos para actualizar', 400)
        }
        const { data, error } = await supabase
          .from('contactos')
          .update(parche)
          .eq('id', id)
          .select('*')
          .single()
        if (error) {
          if (esNoEncontrado(error)) return errorJson('Contacto no encontrado', 404)
          return errorDeSupabase(error, 400)
        }
        return respuestaJson(data, 200)
      }
      if (metodo === 'DELETE') {
        const { data, error } = await supabase
          .from('contactos')
          .delete()
          .eq('id', id)
          .select('id')
        if (error) return errorDeSupabase(error)
        if (!data || data.length === 0) return errorJson('Contacto no encontrado', 404)
        return respuestaJson({ ok: true, eliminado: id }, 200)
      }
      return errorJson('Método no permitido', 405)
    }

    // ---------- CONVERSACIONES ----------
    if (recurso === 'conversaciones' && segmentos.length === 1) {
      if (metodo !== 'GET') return errorJson('Método no permitido', 405)
      return await listarConversaciones(supabase)
    }

    // POST /conversaciones/mensaje (antes que GET /conversaciones/:id)
    if (recurso === 'conversaciones' && segmentos.length === 2 && param === 'mensaje') {
      if (metodo !== 'POST') return errorJson('Método no permitido', 405)
      const body = await leerJson(req)
      if (!body) return errorJson('JSON inválido', 400)

      const contactoId = textoSeguro(body.contactoId) || textoSeguro(body.contacto_id)
      const texto = textoSeguro(body.texto)
      if (!contactoId) return errorJson('contactoId es obligatorio', 400)
      if (!texto) return errorJson('texto es obligatorio', 400)

      const autorRaw = textoSeguro(body.autor) || 'agente'
      if (autorRaw !== 'contacto' && autorRaw !== 'agente') {
        return errorJson("autor debe ser 'contacto' o 'agente'", 400)
      }
      const canal = normalizarCanal(body.canal ?? 'Web')

      const { data: contacto, error: errorContacto } = await supabase
        .from('contactos')
        .select('*')
        .eq('id', contactoId)
        .single()
      if (errorContacto) {
        if (esNoEncontrado(errorContacto)) return errorJson('Contacto no encontrado', 404)
        return errorDeSupabase(errorContacto)
      }

      const conversacion = await guardarMensajeEnConversacion(supabase, {
        contacto: contacto as JsonRecord,
        canal,
        texto,
        autor: autorRaw,
      })
      const mensajeInsertado = Array.isArray(conversacion.mensajes)
        ? conversacion.mensajes[0]
        : undefined
      const { mensajes: _ignorados, ...conversacionSinMensajes } = conversacion

      // Entrega al canal: si es respuesta del agente por Telegram, se envía
      // con el bot (el token solo existe en el servidor).
      let enviadoTelegram = false
      if (autorRaw === 'agente' && canal === 'Telegram') {
        const botToken = Deno.env.get('TELEGRAM_BOT_TOKEN')
        const chatId = (contacto.canal_ids as Record<string, string> | undefined)?.['Telegram']
        if (botToken && chatId) {
          try {
            const r = await fetch(`https://api.telegram.org/bot${botToken}/sendMessage`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ chat_id: chatId, text: texto }),
            })
            enviadoTelegram = r.ok
          } catch {
            enviadoTelegram = false
          }
        }
      }

      return respuestaJson(
        {
          ok: true,
          conversacionId: conversacion.id,
          conversacion: conversacionSinMensajes,
          mensaje: mensajeInsertado,
          enviadoTelegram,
        },
        201,
      )
    }

    // PATCH /conversaciones/:id — control humano (HITL): {modoControl, motivoEscalamiento?}
    if (recurso === 'conversaciones' && segmentos.length === 2 && metodo === 'PATCH') {
      const body = await leerJson(req)
      if (!body) return errorJson('JSON inválido', 400)
      const modo = textoSeguro(body.modoControl) || textoSeguro(body.modo_control)
      if (modo !== 'humano' && modo !== 'copiloto' && modo !== 'autonomo') {
        return errorJson("modoControl debe ser 'humano', 'copiloto' o 'autonomo'", 400)
      }
      const motivo = textoSeguro(body.motivoEscalamiento) || textoSeguro(body.motivo_escalamiento)
      const cambios: Record<string, unknown> = { modo_control: modo }
      if (motivo) cambios.motivo_escalamiento = motivo
      if (modo === 'humano') {
        cambios.escalada_en = new Date().toISOString()
        if (!motivo) cambios.motivo_escalamiento = 'Control humano tomado vía API'
      }
      const { data, error } = await supabase
        .from('conversaciones')
        .update(cambios)
        .eq('id', param)
        .select('*')
        .single()
      if (error) {
        if (esNoEncontrado(error)) return errorJson('Conversación no encontrada', 404)
        return errorDeSupabase(error)
      }
      return respuestaJson(data, 200)
    }

    // POST /conversaciones/:id/aprobar-borrador {mensajeId} — aprueba y envía (Telegram)
    if (recurso === 'conversaciones' && segmentos.length === 3 && segmentos[2] === 'aprobar-borrador') {
      if (metodo !== 'POST') return errorJson('Método no permitido', 405)
      const body = await leerJson(req)
      if (!body) return errorJson('JSON inválido', 400)
      const mensajeId = textoSeguro(body.mensajeId) || textoSeguro(body.mensaje_id)
      if (!mensajeId) return errorJson('mensajeId es obligatorio', 400)

      const { data: mensaje, error: errorMensaje } = await supabase
        .from('mensajes')
        .select('*')
        .eq('id', mensajeId)
        .single()
      if (errorMensaje) {
        if (esNoEncontrado(errorMensaje)) return errorJson('Mensaje no encontrado', 404)
        return errorDeSupabase(errorMensaje)
      }
      if (String(mensaje.conversacion_id) !== param) {
        return errorJson('El mensaje no pertenece a esta conversación', 400)
      }
      if (!mensaje.es_borrador) {
        return errorJson('El mensaje no es un borrador pendiente', 409)
      }

      const { data: conv } = await supabase
        .from('conversaciones')
        .select('canal, contacto_id')
        .eq('id', param)
        .single()
      const canal = textoSeguro(conv?.canal) || 'Web'

      const { data: actualizado, error: errorUpdate } = await supabase
        .from('mensajes')
        .update({ es_borrador: false })
        .eq('id', mensajeId)
        .select('*')
        .single()
      if (errorUpdate) return errorDeSupabase(errorUpdate)

      let enviado = false
      let detalle = 'Borrador aprobado en el CRM; sin envío al canal.'
      if (canal === 'Telegram') {
        const botToken = Deno.env.get('TELEGRAM_BOT_TOKEN')
        const { data: contacto } = await supabase
          .from('contactos')
          .select('canal_ids')
          .eq('id', String(conv?.contacto_id ?? ''))
          .maybeSingle()
        const chatId = (contacto?.canal_ids as Record<string, string> | undefined)?.['Telegram']
        if (botToken && chatId) {
          try {
            const r = await fetch(`https://api.telegram.org/bot${botToken}/sendMessage`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ chat_id: chatId, text: textoSeguro(mensaje.contenido) }),
            })
            enviado = r.ok
            detalle = enviado
              ? 'Borrador aprobado y enviado por Telegram.'
              : 'Borrador aprobado, pero Telegram rechazó el envío (chat no encontrado o bot sin acceso).'
          } catch {
            detalle = 'Borrador aprobado, pero falló la conexión con Telegram.'
          }
        } else {
          detalle = 'Borrador aprobado en el CRM; falta TELEGRAM_BOT_TOKEN o el chat_id del contacto para enviarlo.'
        }
      }

      await registrarEvento(supabase, canal, 'borrador_aprobado', {
        conversacionId: param,
        mensajeId,
        enviado,
      })
      return respuestaJson({ ok: true, mensaje: actualizado, enviado, detalle, canal }, 200)
    }

    if (recurso === 'conversaciones' && segmentos.length === 2) {
      if (metodo !== 'GET') return errorJson('Método no permitido', 405)
      return await obtenerConversacion(supabase, param)
    }

    // ---------- OPORTUNIDADES ----------
    if (recurso === 'oportunidades' && segmentos.length === 1) {
      if (metodo === 'GET') {
        const { data, error } = await supabase
          .from('oportunidades')
          .select('*')
          .order('fecha_creacion', { ascending: false })
        if (error) return errorDeSupabase(error)
        return respuestaJson(data ?? [], 200)
      }
      if (metodo === 'POST') {
        const body = await leerJson(req)
        if (!body) return errorJson('JSON inválido', 400)

        const nombre = textoSeguro(body.nombre)
        const contactoId = textoSeguro(body.contacto_id) || textoSeguro(body.contactoId)
        if (!nombre) return errorJson('nombre es obligatorio', 400)
        if (!contactoId) return errorJson('contacto_id es obligatorio', 400)

        const valor = Number(body.valor ?? 0)
        if (!Number.isFinite(valor) || valor < 0) {
          return errorJson('valor debe ser un número >= 0', 400)
        }
        const etapa = textoSeguro(body.etapa) || 'Nuevo prospecto'
        if (!(ETAPAS_VALIDAS as readonly string[]).includes(etapa)) {
          return errorJson(`etapa debe ser una de: ${ETAPAS_VALIDAS.join(', ')}`, 400)
        }
        if (!(await verificarContactoExiste(supabase, contactoId))) {
          return errorJson('El contacto indicado no existe', 400)
        }

        const { data, error } = await supabase
          .from('oportunidades')
          .insert({
            id: textoSeguro(body.id) || crypto.randomUUID(),
            nombre,
            contacto_id: contactoId,
            valor,
            etapa,
            notas: typeof body.notas === 'string' ? body.notas : '',
            fecha_creacion: textoSeguro(body.fecha_creacion) || new Date().toISOString(),
          })
          .select('*')
          .single()
        if (error) return errorDeSupabase(error, 400)
        return respuestaJson(data, 201)
      }
      return errorJson('Método no permitido', 405)
    }

    if (recurso === 'oportunidades' && segmentos.length === 2) {
      const id = param
      if (metodo === 'GET') {
        const { data, error } = await supabase
          .from('oportunidades')
          .select('*')
          .eq('id', id)
          .single()
        if (error) {
          if (esNoEncontrado(error)) return errorJson('Oportunidad no encontrada', 404)
          return errorDeSupabase(error)
        }
        return respuestaJson(data, 200)
      }
      if (metodo !== 'PATCH') return errorJson('Método no permitido', 405)

      const body = await leerJson(req)
      if (!body) return errorJson('JSON inválido', 400)

      const parche: JsonRecord = {}
      if (body.nombre !== undefined) {
        const valor = textoSeguro(body.nombre)
        if (!valor) return errorJson('nombre no puede estar vacío', 400)
        parche.nombre = valor
      }
      if (body.valor !== undefined) {
        const valor = Number(body.valor)
        if (!Number.isFinite(valor) || valor < 0) {
          return errorJson('valor debe ser un número >= 0', 400)
        }
        parche.valor = valor
      }
      if (body.etapa !== undefined) {
        const etapa = textoSeguro(body.etapa)
        if (!(ETAPAS_VALIDAS as readonly string[]).includes(etapa)) {
          return errorJson(`etapa debe ser una de: ${ETAPAS_VALIDAS.join(', ')}`, 400)
        }
        parche.etapa = etapa
      }
      if (body.notas !== undefined) {
        parche.notas = typeof body.notas === 'string' ? body.notas : String(body.notas ?? '')
      }
      const contactoId = textoSeguro(body.contacto_id) || textoSeguro(body.contactoId)
      if (contactoId) {
        if (!(await verificarContactoExiste(supabase, contactoId))) {
          return errorJson('El contacto indicado no existe', 400)
        }
        parche.contacto_id = contactoId
      }
      if (Object.keys(parche).length === 0) {
        return errorJson('Sin campos válidos para actualizar', 400)
      }

      const { data, error } = await supabase
        .from('oportunidades')
        .update(parche)
        .eq('id', id)
        .select('*')
        .single()
      if (error) {
        if (esNoEncontrado(error)) return errorJson('Oportunidad no encontrada', 404)
        return errorDeSupabase(error, 400)
      }
      return respuestaJson(data, 200)
    }

    // ---------- RESUMEN ----------
    if (recurso === 'resumen' && segmentos.length === 1) {
      if (metodo !== 'GET') return errorJson('Método no permitido', 405)
      return await resumen(supabase)
    }

    return errorJson('Ruta no encontrada', 404)
  } catch (error) {
    console.error('Error en crm-api:', error)
    return errorJson(error instanceof Error ? error.message : 'Error interno', 500)
  }
})
