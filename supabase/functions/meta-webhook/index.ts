// Webhook de Facebook/Instagram (Meta, demo): verificación GET + mensajes entrantes.
// Canal: ?canal=facebook|instagram tiene prioridad; si no, object/entry 'instagram'
// => Instagram, en cualquier otro caso Facebook.
// Secretos leídos: SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY (plataforma),
// META_VERIFY_TOKEN (verificación), META_ACCESS_TOKEN (opcional, para acuse Graph).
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

function detectarCanal(req: Request, body: Record<string, any>): string {
  const canalParam = textoSeguro(new URL(req.url).searchParams.get('canal')).toLowerCase()
  if (canalParam === 'instagram') return 'Instagram'
  if (canalParam === 'facebook') return 'Facebook'

  if (textoSeguro(body.object).toLowerCase() === 'instagram') return 'Instagram'
  const entries = Array.isArray(body.entry) ? body.entry : []
  for (const entry of entries) {
    if (textoSeguro(entry?.object).toLowerCase() === 'instagram') return 'Instagram'
    if (/instagram/i.test(textoSeguro(entry?.id))) return 'Instagram'
  }
  return 'Facebook'
}

interface MensajeMeta {
  idExterno: string
  texto: string
}

function extraerMensajes(body: Record<string, any>): MensajeMeta[] {
  const salida: MensajeMeta[] = []
  const entries = Array.isArray(body.entry) ? body.entry : []

  for (const entry of entries) {
    // Formato Messenger/Instagram: entry[].messaging[] {sender:{id}, message:{text}}
    const messaging = Array.isArray(entry?.messaging) ? entry.messaging : []
    for (const evento of messaging) {
      const senderId = evento?.sender?.id
      const texto = textoSeguro(evento?.message?.text)
      if (senderId !== undefined && senderId !== null && texto) {
        salida.push({ idExterno: String(senderId), texto })
      }
    }

    // Fallback changes[] (p. ej. value.messages[] o value.message.text).
    const changes = Array.isArray(entry?.changes) ? entry.changes : []
    for (const change of changes) {
      const value = change?.value ?? {}
      const mensajes = Array.isArray(value.messages) ? value.messages : []
      for (const msg of mensajes) {
        const from = msg?.from ?? msg?.sender?.id
        const texto = textoSeguro(msg?.text?.body) || textoSeguro(msg?.message?.text)
        if (from !== undefined && from !== null && texto) {
          salida.push({ idExterno: String(from), texto })
        }
      }
      const textoDirecto = textoSeguro(value?.message?.text)
      const senderDirecto = value?.sender?.id
      if (senderDirecto !== undefined && senderDirecto !== null && textoDirecto) {
        salida.push({ idExterno: String(senderDirecto), texto: textoDirecto })
      }
    }
  }
  return salida
}

Deno.serve(async (req: Request) => {
  const cors = manejarCors(req)
  if (cors) return cors
  if (req.method === 'GET') return verificarMeta(req)
  if (req.method !== 'POST') return respuestaJson({ error: 'Método no permitido' }, 405)

  const body = await leerJson(req)
  if (!body) return respuestaJson({ error: 'JSON inválido' }, 400)

  const canal = detectarCanal(req, body)
  const supabase = crearClienteAdmin()
  await registrarEvento(supabase, canal, 'mensaje', body)

  try {
    const mensajes = extraerMensajes(body)
    let ultimoContactoId: string | undefined
    let ultimaConversacionId: string | undefined

    for (const msg of mensajes) {
      const contacto = await buscarOCrearContacto(supabase, {
        canal,
        idExterno: msg.idExterno,
      })
      const conversacion = await guardarMensajeEnConversacion(supabase, {
        contacto,
        canal,
        texto: msg.texto,
        autor: 'contacto',
      })
      ultimoContactoId = contacto.id
      ultimaConversacionId = conversacion.id

      const accessToken = Deno.env.get('META_ACCESS_TOKEN')
      if (accessToken) {
        try {
          await fetch('https://graph.facebook.com/v21.0/me/messages', {
            method: 'POST',
            headers: {
              Authorization: `Bearer ${accessToken}`,
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({
              recipient: { id: msg.idExterno },
              message: { text: TEXTO_ACUSE },
            }),
          })
        } catch (error) {
          console.error('No se pudo enviar acuse de Meta:', error)
        }
      }
    }

    return respuestaJson(
      {
        ok: true,
        canal,
        procesados: mensajes.length,
        contactoId: ultimoContactoId,
        conversacionId: ultimaConversacionId,
      },
      200,
    )
  } catch (error) {
    console.error('Error en meta-webhook:', error)
    return respuestaJson(
      { error: error instanceof Error ? error.message : 'Error interno' },
      500,
    )
  }
})
