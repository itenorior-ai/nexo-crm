// Webhook de Telegram (demo): recibe updates, guarda contacto+mensaje y acusa recibo.
// Secretos leídos: SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY (plataforma),
// TELEGRAM_SECRET_TOKEN (opcional), TELEGRAM_BOT_TOKEN (opcional, para responder).
import {
  buscarOCrearContacto,
  crearClienteAdmin,
  guardarMensajeEnConversacion,
  leerJson,
  manejarCors,
  registrarEvento,
  respuestaJson,
  textoSeguro,
} from '../_shared/crm.ts'

Deno.serve(async (req: Request) => {
  const cors = manejarCors(req)
  if (cors) return cors
  if (req.method !== 'POST') return respuestaJson({ error: 'Método no permitido' }, 405)

  const secretoEnv = Deno.env.get('TELEGRAM_SECRET_TOKEN')
  const secretoHeader = req.headers.get('x-telegram-bot-api-secret-token')
  if (secretoEnv && secretoHeader !== secretoEnv) {
    return respuestaJson({ error: 'No autorizado' }, 401)
  }

  const supabase = crearClienteAdmin()
  const body = await leerJson(req)
  if (!body) {
    // Update ilegible: responder 200 para que Telegram no reintente en bucle.
    return respuestaJson({ ok: true }, 200)
  }

  const mensajeTelegram = body.message ?? {}
  const chat = mensajeTelegram.chat ?? {}
  const chatId = chat.id !== undefined && chat.id !== null ? String(chat.id) : ''
  const texto = textoSeguro(mensajeTelegram.text)

  await registrarEvento(
    supabase,
    'Telegram',
    texto ? 'mensaje' : 'update_sin_texto',
    body,
  )

  if (!chatId || !texto) return respuestaJson({ ok: true }, 200)

  try {
    const nombre =
      textoSeguro(chat.first_name) ||
      textoSeguro(chat.username) ||
      `Telegram ${chatId}`

    const contacto = await buscarOCrearContacto(supabase, {
      canal: 'Telegram',
      idExterno: chatId,
      nombre,
    })
    const conversacion = await guardarMensajeEnConversacion(supabase, {
      contacto,
      canal: 'Telegram',
      texto,
      autor: 'contacto',
    })

    const botToken = Deno.env.get('TELEGRAM_BOT_TOKEN')
    if (botToken) {
      try {
        await fetch(`https://api.telegram.org/bot${botToken}/sendMessage`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            chat_id: chat.id,
            text: 'Recibido. Un agente te atenderá pronto. (Nexo CRM demo)',
          }),
        })
      } catch (error) {
        console.error('No se pudo responder por Telegram:', error)
      }
    }

    return respuestaJson(
      { ok: true, contactoId: contacto.id, conversacionId: conversacion.id },
      200,
    )
  } catch (error) {
    console.error('Error en telegram-webhook:', error)
    return respuestaJson(
      { error: error instanceof Error ? error.message : 'Error interno' },
      500,
    )
  }
})
