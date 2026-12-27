// Webhook de Telegram (demo): recibe updates, guarda contacto+mensaje y acusa recibo.
// Secretos leídos: SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY (plataforma),
// TELEGRAM_SECRET_TOKEN (opcional), TELEGRAM_BOT_TOKEN (opcional, para responder),
// más las claves IA vía _shared/ia.ts: OPENROUTER_API_KEY / OPENROUTER_MODEL,
// ANTHROPIC_API_KEY / CHATBOT_MODEL_CLAUDE, OPENAI_API_KEY / CHATBOT_MODEL_OPENAI.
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
import { clasificarMensaje, ejecutarIA } from '../_shared/ia.ts'

const SYSTEM_TELEGRAM =
  'Eres el asistente de Nexo CRM. Responde breve y amable al cliente por Telegram, ' +
  'sin inventar precios, productos ni compromisos. Di que un asesor revisará su mensaje si no sabes la respuesta. ' +
  'Usa la conversación previa para no repetir saludos ni volver a preguntar lo que ya te dijeron. ' +
  'Si piden una cotización, pregunta de uno en uno lo que falte: qué necesita, cantidad y para cuándo.'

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
  // Fotos, audios, etc. se anotan para que el mensaje no desaparezca.
  const adjunto = (
    [['photo', 'Foto'], ['voice', 'Nota de voz'], ['audio', 'Audio'], ['video', 'Video'],
     ['document', 'Documento'], ['sticker', 'Sticker'], ['location', 'Ubicación'], ['contact', 'Contacto']] as const
  ).find(([clave]) => mensajeTelegram[clave])
  const texto =
    textoSeguro(mensajeTelegram.text) ||
    (adjunto
      ? `[${adjunto[1]} recibido en Telegram] ${textoSeguro(mensajeTelegram.caption)}`.trim()
      : '')

  // Telegram reintenta si no recibe respuesta a tiempo: no procesar dos veces.
  if (body.update_id !== undefined) {
    const { data: repetido } = await supabase
      .from('webhook_eventos')
      .select('id')
      .eq('canal', 'Telegram')
      .eq('payload->>update_id', String(body.update_id))
      .limit(1)
    if (repetido?.length) return respuestaJson({ ok: true, repetido: true }, 200)
  }

  await registrarEvento(
    supabase,
    'Telegram',
    texto ? 'mensaje' : 'update_sin_texto',
    body,
  )

  if (!chatId || !texto) return respuestaJson({ ok: true }, 200)

  try {
    const nombre =
      [textoSeguro(chat.first_name), textoSeguro(chat.last_name)].filter(Boolean).join(' ') ||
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

    // Clasificación local por palabras clave (best-effort: si falla, se loguea).
    const categoria = clasificarMensaje(texto)
    try {
      // Un "ok, gracias" (Otros) no debe borrar una categoría útil ya asignada.
      let cambio = supabase.from('conversaciones').update({ categoria }).eq('id', conversacion.id)
      if (categoria === 'Otros') cambio = cambio.eq('categoria', '')
      const { error: errorCategoria } = await cambio
      if (errorCategoria) {
        console.error('No se pudo guardar la categoría IA:', errorCategoria.message)
      }
    } catch (error) {
      console.error('No se pudo guardar la categoría IA:', error)
    }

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
      // Quejas y urgencias pasan a una persona: la IA no las atiende sola.
      const escalar = categoria === 'Quejas' || categoria === 'Urgencias'
      if (botToken && modo === 'autonomo') {
        // Muestra "escribiendo…" en Telegram mientras se genera la respuesta.
        await fetch(`https://api.telegram.org/bot${botToken}/sendChatAction`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ chat_id: chat.id, action: 'typing' }),
        }).catch(() => undefined)
      }

      let textoRespuesta: string
      if (texto === '/start') {
        textoRespuesta = `Hola ${nombre}, bienvenido a Nexo CRM. Cuéntanos en qué podemos ayudarte.`
      } else if (escalar) {
        textoRespuesta = `${nombre}, lamentamos la situación. Ya avisamos a una persona del equipo para que te atienda.`
      } else {
        // Últimos mensajes realmente enviados o recibidos (incluye el actual).
        const { data: previos } = await supabase
          .from('mensajes')
          .select('autor, contenido')
          .eq('conversacion_id', conversacion.id)
          .eq('es_borrador', false)
          .order('fecha', { ascending: false })
          .limit(10)
        const historial = (previos ?? [])
          .reverse()
          .map((m) => `${m.autor === 'agente' ? 'Asistente' : nombre}: ${m.contenido}`)
          .join('\n')
        const resultadoIA = await ejecutarIA({
          system: SYSTEM_TELEGRAM,
          mensaje: `Conversación hasta ahora:\n${historial}\n\nEscribe solo tu siguiente respuesta al cliente.`,
          agenteNombre: 'Recepción',
          conversacionId: conversacion.id,
        })
        textoRespuesta =
          resultadoIA?.texto?.trim() ||
          `Hola ${nombre}, gracias por tu mensaje. Lo recibimos en Nexo CRM y un asesor lo revisará en breve.`
      }

      // La IA tarda: si alguien tomó el control entretanto, no se envía nada.
      const { data: vigente } = await supabase
        .from('conversaciones')
        .select('modo_control')
        .eq('id', conversacion.id)
        .maybeSingle()
      if ((vigente?.modo_control ?? 'humano') === 'humano') {
        await registrarEvento(supabase, 'Telegram', 'envio_cancelado_control_humano', {
          conversacionId: conversacion.id,
        })
        return respuestaJson({ ok: true, conversacionId: conversacion.id, contactoId: contacto.id, respuestaAutomatica: 'ninguna' }, 200)
      }
      const esBorrador = modo === 'copiloto' || vigente?.modo_control === 'copiloto'
      const { error: errorBorrador } = await supabase.from('mensajes').insert({
        id: crypto.randomUUID(),
        conversacion_id: conversacion.id,
        autor: 'agente',
        contenido: textoRespuesta,
        fecha: new Date().toISOString(),
        es_borrador: esBorrador,
      })
      if (errorBorrador) console.error('No se pudo guardar la respuesta IA:', errorBorrador.message)
      await supabase
        .from('conversaciones')
        .update({
          fecha_ultimo_mensaje: new Date().toISOString(),
          ...(escalar
            ? {
                modo_control: 'humano',
                prioridad: 'Alta',
                motivo_escalamiento: `Escalada automática: ${categoria}`,
                escalada_en: new Date().toISOString(),
              }
            : {}),
        })
        .eq('id', conversacion.id)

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
            // Telegram explica el fallo; si el grupo migró, da el nuevo chat_id.
            const resultado = await r.json().catch(() => null)
            await registrarEvento(supabase, 'Telegram', r.ok ? 'respuesta_automatica_enviada' : 'error_envio_autonomo', {
              conversacionId: conversacion.id,
              updateId: body.update_id,
              statusTelegram: r.status,
              messageId: resultado?.result?.message_id,
              error: resultado?.description,
              nuevoChatId: resultado?.parameters?.migrate_to_chat_id,
            })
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
        categoria,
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
