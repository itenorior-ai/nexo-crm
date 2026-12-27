// Enviar respuesta a una conversación del CRM. POST {conversacionId, texto}.
// Valida al usuario con el JWT de la petición (el gateway debe desplegar
// esta función CON verificación de JWT, sin --no-verify-jwt), exige
// membresía en el workspace de la conversación y bloquea el rol
// 'analista' (solo lectura). Guarda el mensaje en el CRM y, si el canal
// tiene envío saliente configurado (Telegram/WhatsApp), lo entrega;
// si no, lo deja guardado y lo dice honestamente en `detalle`.
// Secretos leídos: SUPABASE_URL, SUPABASE_ANON_KEY, SUPABASE_SERVICE_ROLE_KEY
// (plataforma), TELEGRAM_BOT_TOKEN (opcional), META_ACCESS_TOKEN (opcional).
import { createClient } from 'jsr:@supabase/supabase-js@2'
import {
  crearClienteAdmin,
  leerJson,
  manejarCors,
  registrarEvento,
  respuestaJson,
  textoSeguro,
} from '../_shared/crm.ts'
import type { JsonRecord } from '../_shared/crm.ts'

const WORKSPACE_DEMO = '11111111-1111-1111-1111-111111111111'

/** Id externo del contacto en un canal, desde contactos.canal_ids. */
function canalIdDe(contacto: JsonRecord | null, canal: string): string {
  if (!contacto) return ''
  const canalIds =
    typeof contacto.canal_ids === 'object' && contacto.canal_ids !== null
      ? (contacto.canal_ids as JsonRecord)
      : {}
  const valor = canalIds[canal]
  return valor !== undefined && valor !== null ? String(valor).trim() : ''
}

Deno.serve(async (req: Request) => {
  const cors = manejarCors(req)
  if (cors) return cors
  if (req.method !== 'POST') return respuestaJson({ error: 'Método no permitido' }, 405)

  // Usuario autenticado: cliente anon con el Authorization de la petición.
  const clienteUsuario = createClient(
    Deno.env.get('SUPABASE_URL')!,
    Deno.env.get('SUPABASE_ANON_KEY')!,
    {
      global: {
        headers: { Authorization: req.headers.get('Authorization') ?? '' },
      },
    },
  )
  const { data: datosUsuario, error: errorUsuario } = await clienteUsuario.auth.getUser()
  if (errorUsuario || !datosUsuario?.user) {
    return respuestaJson({ error: 'No autorizado' }, 401)
  }
  const user = datosUsuario.user

  const supabase = crearClienteAdmin()
  const body = await leerJson(req)
  const conversacionId = textoSeguro(body?.conversacionId)
  if (!conversacionId) {
    return respuestaJson({ error: 'conversacionId es obligatorio' }, 400)
  }

  try {
    const { data: conversacion, error: errorConv } = await supabase
      .from('conversaciones')
      .select('*')
      .eq('id', conversacionId)
      .maybeSingle()
    if (errorConv) {
      console.error('No se pudo leer la conversación en enviar-respuesta:', errorConv.message)
      return respuestaJson({ error: errorConv.message }, 500)
    }
    if (!conversacion) {
      return respuestaJson({ error: 'Conversación no encontrada' }, 404)
    }
    const conv = conversacion as JsonRecord
    const canal = textoSeguro(conv.canal) || 'Web'
    const workspaceId = textoSeguro(conv.workspace_id) || WORKSPACE_DEMO

    // Membresía en el workspace de la conversación (no en otro).
    const { data: membresia, error: errorMembresia } = await supabase
      .from('workspace_miembros')
      .select('*')
      .eq('usuario_id', user.id)
      .eq('workspace_id', workspaceId)
      .maybeSingle()
    if (errorMembresia) {
      console.error('No se pudo verificar la membresía en enviar-respuesta:', errorMembresia.message)
      return respuestaJson({ error: errorMembresia.message }, 500)
    }
    if (!membresia) {
      return respuestaJson({ error: 'No eres miembro de este workspace' }, 403)
    }
    if (textoSeguro((membresia as JsonRecord).rol) === 'analista') {
      return respuestaJson({ error: 'Tu rol es de solo lectura' }, 403)
    }

    const texto = textoSeguro(body?.texto)
    if (!texto) {
      return respuestaJson({ error: 'texto es obligatorio' }, 400)
    }

    const ahora = new Date().toISOString()
    const { data: mensaje, error: errorMensaje } = await supabase
      .from('mensajes')
      .insert({
        id: crypto.randomUUID(),
        conversacion_id: conversacionId,
        autor: 'agente',
        contenido: texto,
        fecha: ahora,
        es_borrador: false,
      })
      .select('*')
      .single()
    if (errorMensaje || !mensaje) {
      console.error('No se pudo guardar la respuesta en enviar-respuesta:', errorMensaje?.message)
      return respuestaJson(
        { error: errorMensaje?.message ?? 'No se pudo guardar el mensaje' },
        500,
      )
    }

    // La conversación queda como la más reciente (best-effort).
    const { error: errorFecha } = await supabase
      .from('conversaciones')
      .update({ fecha_ultimo_mensaje: ahora })
      .eq('id', conversacionId)
    if (errorFecha) {
      console.error('No se pudo actualizar fecha_ultimo_mensaje:', errorFecha.message)
    }

    // --- Envío por el canal de la conversación (si está configurado) ---
    let enviado = false
    let detalle = ''

    if (canal === 'Telegram') {
      const { data: contacto } = await supabase
        .from('contactos')
        .select('*')
        .eq('id', conv.contacto_id)
        .maybeSingle()
      const chatId = canalIdDe((contacto as JsonRecord | null) ?? null, 'Telegram')
      const botToken = (Deno.env.get('TELEGRAM_BOT_TOKEN') ?? '').trim()
      if (!chatId) {
        detalle = 'Guardado en el CRM; el contacto no tiene canal_ids.Telegram.'
      } else if (!botToken) {
        detalle = 'Guardado en el CRM; falta TELEGRAM_BOT_TOKEN para enviar por Telegram.'
      } else {
        try {
          const r = await fetch(`https://api.telegram.org/bot${botToken}/sendMessage`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ chat_id: chatId, text: texto }),
          })
          if (r.ok) {
            enviado = true
            detalle = 'Enviado por Telegram'
          } else {
            detalle = `Telegram rechazó el envío (${r.status})`
          }
        } catch (error) {
          console.error('No se pudo enviar por Telegram en enviar-respuesta:', error)
          detalle = 'Guardado en el CRM; error de red al intentar enviar por Telegram.'
        }
      }
    } else if (canal === 'WhatsApp') {
      const { data: contacto } = await supabase
        .from('contactos')
        .select('*')
        .eq('id', conv.contacto_id)
        .maybeSingle()
      const waId = canalIdDe((contacto as JsonRecord | null) ?? null, 'WhatsApp')

      const { data: configWa } = await supabase
        .from('configuraciones')
        .select('valor')
        .eq('clave', 'whatsapp')
        .maybeSingle()
      const valorWa =
        typeof (configWa as JsonRecord | null)?.valor === 'object' &&
        (configWa as JsonRecord | null)?.valor !== null
          ? ((configWa as JsonRecord).valor as JsonRecord)
          : {}
      const phoneNumberId = textoSeguro(valorWa.phoneNumberId)
      const metaToken = (Deno.env.get('META_ACCESS_TOKEN') ?? '').trim()

      const faltantes: string[] = []
      if (!phoneNumberId) {
        faltantes.push('phoneNumberId de WhatsApp en configuraciones (clave whatsapp)')
      }
      if (!metaToken) faltantes.push('el secreto META_ACCESS_TOKEN')
      if (!waId) faltantes.push('canal_ids.WhatsApp del contacto')

      if (faltantes.length > 0) {
        detalle =
          'Guardado en el CRM; no se pudo enviar por WhatsApp: falta ' +
          faltantes.join(', ') +
          '.'
      } else {
        try {
          const r = await fetch(
            `https://graph.facebook.com/v21.0/${phoneNumberId}/messages`,
            {
              method: 'POST',
              headers: {
                Authorization: `Bearer ${metaToken}`,
                'Content-Type': 'application/json',
              },
              body: JSON.stringify({
                messaging_product: 'whatsapp',
                to: waId,
                text: { body: texto },
              }),
            },
          )
          if (r.ok) {
            enviado = true
            detalle = 'Enviado por WhatsApp'
          } else {
            detalle = `WhatsApp rechazó el envío (${r.status})`
          }
        } catch (error) {
          console.error('No se pudo enviar por WhatsApp en enviar-respuesta:', error)
          detalle = 'Guardado en el CRM; error de red al intentar enviar por WhatsApp.'
        }
      }
    } else {
      detalle =
        `Guardado en el CRM; el canal ${canal} no tiene envío saliente configurado.`
    }

    await registrarEvento(supabase, canal, enviado ? 'respuesta_enviada' : 'respuesta_no_entregada', {
      conversacionId,
      mensajeId: (mensaje as JsonRecord).id,
      enviado,
      detalle,
    })

    return respuestaJson({ ok: true, mensaje, enviado, detalle, canal }, 201)
  } catch (error) {
    console.error('Error en enviar-respuesta:', error)
    return respuestaJson(
      { error: error instanceof Error ? error.message : 'Error interno' },
      500,
    )
  }
})
