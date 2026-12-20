// Webhook del widget web (demo): POST {nombre, correo?, telefono?, mensaje, sessionId?}.
// Secretos leídos: SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY (plataforma).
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

  const body = await leerJson(req)
  if (!body) return respuestaJson({ error: 'JSON inválido' }, 400)

  const nombre = textoSeguro(body.nombre)
  const mensaje = textoSeguro(body.mensaje)
  if (!nombre || !mensaje) {
    return respuestaJson({ error: 'nombre y mensaje son obligatorios' }, 400)
  }

  const correo = textoSeguro(body.correo) || undefined
  const telefono = textoSeguro(body.telefono) || undefined
  const sessionId = textoSeguro(body.sessionId)
  const idExterno = sessionId || correo || `web-${crypto.randomUUID()}`

  const supabase = crearClienteAdmin()
  try {
    const contacto = await buscarOCrearContacto(supabase, {
      canal: 'Web',
      idExterno,
      nombre,
      correo,
      telefono,
    })
    const conversacion = await guardarMensajeEnConversacion(supabase, {
      contacto,
      canal: 'Web',
      texto: mensaje,
      autor: 'contacto',
    })
    await registrarEvento(supabase, 'Web', 'mensaje', body)

    return respuestaJson(
      { ok: true, conversacionId: conversacion.id, contactoId: contacto.id },
      200,
    )
  } catch (error) {
    console.error('Error en web-webhook:', error)
    return respuestaJson(
      { error: error instanceof Error ? error.message : 'Error interno' },
      500,
    )
  }
})
