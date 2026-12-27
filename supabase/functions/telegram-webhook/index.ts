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

/**
 * Genera la respuesta automática SOLO si el modo lo permite (lo decide el
 * llamador). Usa Claude/OpenAI si hay clave en Secrets; si no, plantilla
 * local con el nombre del contacto. Nunca inventa datos comerciales.
 */
async function generarRespuestaIA(nombreContacto: string, textoCliente: string): Promise<string> {
  const anthropicKey = Deno.env.get('ANTHROPIC_API_KEY')
  const openaiKey = Deno.env.get('OPENAI_API_KEY')
  const system =
    'Eres el asistente de Nexo CRM. Responde breve y amable al cliente por Telegram, ' +
    'sin inventar precios, productos ni compromisos. Di que un asesor revisará su mensaje si no sabes la respuesta.'
  try {
    if (anthropicKey) {
      const r = await fetch('https://api.anthropic.com/v1/messages', {
        method: 'POST',
        headers: {
          'x-api-key': anthropicKey,
          'anthropic-version': '2023-06-01',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          model: Deno.env.get('CHATBOT_MODEL_CLAUDE') || 'claude-sonnet-4-5',
          max_tokens: 400,
          system,
          messages: [{ role: 'user', content: `Cliente (${nombreContacto}): ${textoCliente}` }],
        }),
      })
      if (r.ok) {
        const j = await r.json()
        const texto = (j.content ?? []).map((b: { text?: string }) => b.text ?? '').join('').trim()
        if (texto) return texto
      }
    } else if (openaiKey) {
      const r = await fetch('https://api.openai.com/v1/chat/completions', {
        method: 'POST',
        headers: { Authorization: `Bearer ${openaiKey}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model: Deno.env.get('CHATBOT_MODEL_OPENAI') || 'gpt-4o-mini',
          temperature: 0,
          messages: [
            { role: 'system', content: system },
            { role: 'user', content: `Cliente (${nombreContacto}): ${textoCliente}` },
          ],
        }),
      })
      if (r.ok) {
        const j = await r.json()
        const texto = j.choices?.[0]?.message?.content?.trim()
        if (texto) return texto
      }
    }
  } catch (error) {
    console.error('Proveedor IA no disponible en telegram-webhook:', error)
  }
  return `Hola ${nombreContacto}, gracias por tu mensaje. Lo recibimos en Nexo CRM y un asesor lo revisará en breve.`
}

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

    // --- Control humano (HITL) EN SERVIDOR ---
    // Se relee el modo ACTUAL desde la BD (nunca de un caché del cliente):
    // si un humano tomó el control, una ejecución pendiente jamás envía.
    const { data: convActual } = await supabase
      .from('conversaciones')
      .select('modo_control')
      .eq('id', conversacion.id)
      .maybeSingle()
    const modo = (convActual?.modo_control as string | undefined) ?? 'humano'
    const botToken = Deno.env.get('TELEGRAM_BOT_TOKEN')
    let respuestaAutomatica: string = 'ninguna'

    if (modo === 'humano') {
      await registrarEvento(supabase, 'Telegram', 'sin_respuesta_control_humano', {
        conversacionId: conversacion.id,
      })
    } else {
      const textoRespuesta = await generarRespuestaIA(nombre, texto)
      const esBorrador = modo === 'copiloto'
      const { error: errorBorrador } = await supabase.from('mensajes').insert({
        id: crypto.randomUUID(),
        conversacion_id: conversacion.id,
        autor: 'agente',
        contenido: textoRespuesta,
        fecha: new Date().toISOString(),
        es_borrador: esBorrador,
      })
      if (errorBorrador) console.error('No se pudo guardar la respuesta IA:', errorBorrador.message)

      if (esBorrador) {
        respuestaAutomatica = 'borrador'
      } else {
        respuestaAutomatica = 'enviada'
        if (botToken) {
          try {
            const r = await fetch(`https://api.telegram.org/bot${botToken}/sendMessage`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ chat_id: chat.id, text: textoRespuesta }),
            })
            if (!r.ok) {
              await registrarEvento(supabase, 'Telegram', 'error_envio_autonomo', {
                conversacionId: conversacion.id,
                statusTelegram: r.status,
              })
            }
          } catch (error) {
            console.error('No se pudo responder por Telegram:', error)
          }
        }
      }
    }

    return respuestaJson(
      {
        ok: true,
        contactoId: contacto.id,
        conversacionId: conversacion.id,
        modoControl: modo,
        respuestaAutomatica,
      },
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
