// Entrada desde n8n (demo). Auth: header x-webhook-secret == env WEBHOOK_SECRET.
// POST {tipo:'mensaje'|'contacto'|'oportunidad', canal?, contacto:{nombre, correo?,
// telefono?, idExterno?}, mensaje?, oportunidad:{nombre, valor, etapa?, notas?}}
// Secretos leídos: SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY (plataforma), WEBHOOK_SECRET.
import {
  buscarOCrearContacto,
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

const TIPOS_VALIDOS = ['mensaje', 'contacto', 'oportunidad']

Deno.serve(async (req: Request) => {
  const cors = manejarCors(req)
  if (cors) return cors
  if (req.method !== 'POST') return respuestaJson({ error: 'Método no permitido' }, 405)

  const secretoEnv = Deno.env.get('WEBHOOK_SECRET')
  if (!secretoEnv) {
    return respuestaJson({ error: 'WEBHOOK_SECRET no configurada' }, 503)
  }
  if (req.headers.get('x-webhook-secret') !== secretoEnv) {
    return respuestaJson({ error: 'No autorizado' }, 401)
  }

  const body = await leerJson(req)
  if (!body) return respuestaJson({ error: 'JSON inválido' }, 400)

  const tipo = textoSeguro(body.tipo)
  if (!TIPOS_VALIDOS.includes(tipo)) {
    return respuestaJson(
      { error: "tipo debe ser 'mensaje', 'contacto' u 'oportunidad'" },
      400,
    )
  }

  const canal = normalizarCanal(body.canal ?? 'Web')
  const contactoInput = (body.contacto ?? {}) as Record<string, any>
  const nombreContacto = textoSeguro(contactoInput.nombre)
  const correoContacto = textoSeguro(contactoInput.correo) || undefined
  const telefonoContacto = textoSeguro(contactoInput.telefono) || undefined
  const idExterno =
    textoSeguro(contactoInput.idExterno) ||
    correoContacto ||
    `${canal}-${crypto.randomUUID()}`

  if (!nombreContacto && !textoSeguro(contactoInput.idExterno) && tipo !== 'mensaje') {
    return respuestaJson({ error: 'contacto.nombre es obligatorio' }, 400)
  }
  if (tipo === 'mensaje' && !nombreContacto && !textoSeguro(contactoInput.idExterno) && !correoContacto) {
    return respuestaJson(
      { error: 'contacto.nombre, contacto.idExterno o contacto.correo es obligatorio' },
      400,
    )
  }

  // Validar el resto del payload ANTES de crear/buscar el contacto.
  const mensajeTexto = tipo === 'mensaje' ? textoSeguro(body.mensaje) : ''
  if (tipo === 'mensaje' && !mensajeTexto) {
    return respuestaJson({ error: 'mensaje es obligatorio' }, 400)
  }

  let nombreOportunidad = ''
  let valorOportunidad = 0
  let etapaOportunidad = ''
  let notasOportunidad = ''
  if (tipo === 'oportunidad') {
    const oportunidadInput = (body.oportunidad ?? {}) as Record<string, any>
    nombreOportunidad = textoSeguro(oportunidadInput.nombre)
    if (!nombreOportunidad) {
      return respuestaJson({ error: 'oportunidad.nombre es obligatorio' }, 400)
    }
    valorOportunidad = Number(oportunidadInput.valor ?? 0)
    if (!Number.isFinite(valorOportunidad) || valorOportunidad < 0) {
      return respuestaJson({ error: 'oportunidad.valor debe ser un número >= 0' }, 400)
    }
    etapaOportunidad = textoSeguro(oportunidadInput.etapa)
    if (etapaOportunidad && !(ETAPAS_VALIDAS as readonly string[]).includes(etapaOportunidad)) {
      return respuestaJson(
        { error: `oportunidad.etapa debe ser una de: ${ETAPAS_VALIDAS.join(', ')}` },
        400,
      )
    }
    notasOportunidad = textoSeguro(oportunidadInput.notas)
  }

  const supabase = crearClienteAdmin()
  try {
    const contacto = await buscarOCrearContacto(supabase, {
      canal,
      idExterno,
      nombre: nombreContacto || undefined,
      correo: correoContacto,
      telefono: telefonoContacto,
    })

    let resultado: Record<string, unknown> = { ok: true, tipo, contactoId: contacto.id }

    if (tipo === 'contacto') {
      resultado = { ...resultado, contacto }
    } else if (tipo === 'mensaje') {
      const conversacion = await guardarMensajeEnConversacion(supabase, {
        contacto,
        canal,
        texto: mensajeTexto,
        autor: 'contacto',
      })
      resultado = { ...resultado, canal, conversacionId: conversacion.id }
    } else {
      // tipo === 'oportunidad' (validado arriba)
      const { data: creada, error } = await supabase
        .from('oportunidades')
        .insert({
          id: crypto.randomUUID(),
          nombre: nombreOportunidad,
          contacto_id: contacto.id,
          valor: valorOportunidad,
          etapa: etapaOportunidad || 'Nuevo prospecto',
          notas: notasOportunidad,
          fecha_creacion: new Date().toISOString(),
        })
        .select('*')
        .single()
      if (error) throw new Error(error.message)
      resultado = { ...resultado, oportunidadId: creada.id, oportunidad: creada }
    }

    await registrarEvento(supabase, 'n8n', tipo, body)
    return respuestaJson(resultado, 200)
  } catch (error) {
    console.error('Error en n8n-webhook:', error)
    return respuestaJson(
      { error: error instanceof Error ? error.message : 'Error interno' },
      500,
    )
  }
})
