// Webhook de WhatsApp Business (Meta, demo): verificación GET + mensajes entrantes.
// Secretos leídos: SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY (plataforma),
// META_VERIFY_TOKEN (verificación), META_ACCESS_TOKEN (opcional, para acuse).
import {
  buscarOCrearContacto,
  CORS_HEADERS,
  crearClienteAdmin,
  guardarMensajeEnConversacion,
  leerJson,
  manejarCors,
  registrarEvento,
  respuestaJson,
  textoSeguro,
} from '../_shared/crm.ts'

const TEXTO_ACUSE = 'Recibido. Un agente te atenderá pronto. (Nexo CRM demo)'

function verificarMeta(req: Request): Response {
  const tokenEnv = Deno.env.get('META_VERIFY_TOKEN')
  if (!tokenEnv) {
    return respuestaJson({ error: 'META_VERIFY_TOKEN no configurada' }, 503)
  }
  const url = new URL(req.url)
  const mode = url.searchParams.get('hub.mode')
  const token = url.searchParams.get('hub.verify_token')
  const challenge = url.searchParams.get('hub.challenge') ?? ''
  if (mode === 'subscribe' && token === tokenEnv) {
    return new Response(challenge, {
      status: 200,
      headers: { ...CORS_HEADERS, 'Content-Type': 'text/plain' },
    })
  }
  return respuestaJson({ error: 'Verificación fallida' }, 403)
}

Deno.serve(async (req: Request) => {
  const cors = manejarCors(req)
  if (cors) return cors
  if (req.method === 'GET') return verificarMeta(req)
  if (req.method !== 'POST') return respuestaJson({ error: 'Método no permitido' }, 405)

  const body = await leerJson(req)
  if (!body) return respuestaJson({ error: 'JSON inválido' }, 400)

  const supabase = crearClienteAdmin()
  await registrarEvento(supabase, 'WhatsApp', 'mensaje', body)

  try {
    let procesados = 0
    let ultimoContactoId: string | undefined
    let ultimaConversacionId: string | undefined

    const entries = Array.isArray(body.entry) ? body.entry : []
    for (const entry of entries) {
      const changes = Array.isArray(entry?.changes) ? entry.changes : []
      for (const change of changes) {
        const value = change?.value ?? {}
        const phoneNumberId = value.metadata?.phone_number_id
        const contactosWa = Array.isArray(value.contacts) ? value.contacts : []
        const nombrePerfil = textoSeguro(contactosWa[0]?.profile?.name)
        const mensajes = Array.isArray(value.messages) ? value.messages : []

        for (const msg of mensajes) {
          const waId = msg?.from !== undefined && msg?.from !== null ? String(msg.from) : ''
          const texto = textoSeguro(msg?.text?.body)
          if (!waId || !texto) continue

          const contacto = await buscarOCrearContacto(supabase, {
            canal: 'WhatsApp',
            idExterno: waId,
            nombre: nombrePerfil || undefined,
          })
          const conversacion = await guardarMensajeEnConversacion(supabase, {
            contacto,
            canal: 'WhatsApp',
            texto,
            autor: 'contacto',
          })
          procesados += 1
          ultimoContactoId = contacto.id
          ultimaConversacionId = conversacion.id

          const accessToken = Deno.env.get('META_ACCESS_TOKEN')
          if (accessToken && phoneNumberId) {
            try {
              await fetch(`https://graph.facebook.com/v21.0/${phoneNumberId}/messages`, {
                method: 'POST',
                headers: {
                  Authorization: `Bearer ${accessToken}`,
                  'Content-Type': 'application/json',
                },
                body: JSON.stringify({
                  messaging_product: 'whatsapp',
                  recipient_type: 'individual',
                  to: waId,
                  type: 'text',
                  text: { body: TEXTO_ACUSE },
                }),
              })
            } catch (error) {
              console.error('No se pudo enviar acuse de WhatsApp:', error)
            }
          }
        }
      }
    }

    return respuestaJson(
      {
        ok: true,
        procesados,
        contactoId: ultimoContactoId,
        conversacionId: ultimaConversacionId,
      },
      200,
    )
  } catch (error) {
    console.error('Error en whatsapp-webhook:', error)
    return respuestaJson(
      { error: error instanceof Error ? error.message : 'Error interno' },
      500,
    )
  }
})
