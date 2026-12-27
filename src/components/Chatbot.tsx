import { useEffect, useRef, useState } from 'react'
import { obtenerSupabase } from '../services/supabase'
import type { CRMData } from '../types'
import './Chatbot.css'

interface Coincidencias {
  contactos: number
  conversaciones: number
  oportunidades: number
}

interface MensajeChat {
  autor: 'usuario' | 'asistente'
  texto: string
  fuente?: string
  coincidencias?: Coincidencias
}

const SUGERENCIAS = [
  '¿Cuántos contactos tengo?',
  'Oportunidades en negociación',
  'Conversaciones abiertas recientes',
  'Resumen del negocio',
] as const

const MENSAJES_BIENVENIDA: MensajeChat[] = [
  {
    autor: 'asistente',
    texto:
      'Hola. Soy el asistente de este CRM y respondo únicamente con la información guardada aquí (contactos, conversaciones y oportunidades). Si un dato no está en el CRM, te lo diré en lugar de inventarlo.',
    fuente: 'modo local',
  },
  {
    autor: 'asistente',
    texto:
      'Puedes preguntarme, por ejemplo, cuántos contactos tienes, qué oportunidades están en negociación, qué conversaciones abiertas son recientes, o buscar a una persona/empresa por nombre.',
    fuente: 'modo local',
  },
]

function normalizar(texto: string): string {
  return texto
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[¿?¡!.,;:]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

function formatearMoneda(valor: number): string {
  return new Intl.NumberFormat('es-MX', {
    style: 'currency',
    currency: 'MXN',
  }).format(valor)
}

function formatearFecha(fecha: string): string {
  const d = new Date(fecha)
  if (Number.isNaN(d.getTime())) return fecha
  return new Intl.DateTimeFormat('es-MX', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(d)
}

const PALABRAS_VACIAS = new Set([
  'que',
  'de',
  'del',
  'la',
  'el',
  'los',
  'las',
  'un',
  'una',
  'unos',
  'unas',
  'en',
  'con',
  'por',
  'para',
  'sobre',
  'cuando',
  'donde',
  'cuanto',
  'cuantos',
  'cuanta',
  'cuantas',
  'tengo',
  'tienes',
  'hay',
  'esta',
  'estan',
  'este',
  'esta',
  'esto',
  'eso',
  'como',
  'cual',
  'cuales',
  'dime',
  'busca',
  'buscar',
  'encuentra',
  'muestrame',
  'contacto',
  'contactos',
  'oportunidad',
  'oportunidades',
  'conversacion',
  'conversaciones',
  'cliente',
  'clientes',
  'empresa',
  'negocio',
  'datos',
  'info',
  'informacion',
  'reciente',
  'recientes',
  'abierta',
  'abiertas',
  'resumen',
])

function nombreDeContacto(datos: CRMData, contactoId: string): string {
  const contacto = datos.contactos.find((c) => c.id === contactoId)
  return contacto ? contacto.nombre : contactoId
}

function resumenDelNegocio(datos: CRMData): string {
  const abiertas = datos.conversaciones.filter((c) => c.estado === 'Abierta').length
  const pendientes = datos.conversaciones.filter((c) => c.estado === 'Pendiente').length
  const resueltas = datos.conversaciones.filter((c) => c.estado === 'Resuelta').length
  const activas = datos.oportunidades.filter((o) => o.etapa !== 'Ganado' && o.etapa !== 'Perdido')
  const valorActivas = activas.reduce((total, o) => total + o.valor, 0)
  const porEtapa = (etapa: string) => datos.oportunidades.filter((o) => o.etapa === etapa).length

  return [
    'Resumen del negocio (según los datos guardados en el CRM):',
    `• Contactos registrados: ${datos.contactos.length}.`,
    `• Conversaciones: ${datos.conversaciones.length} en total (${abiertas} abiertas, ${pendientes} pendientes, ${resueltas} resueltas).`,
    `• Oportunidades: ${datos.oportunidades.length} en total; ${activas.length} activas por un valor de ${formatearMoneda(valorActivas)}.`,
    `• Pipeline: ${porEtapa('Nuevo prospecto')} en nuevo prospecto, ${porEtapa('Contactado')} en contactado, ${porEtapa('En negociación')} en negociación, ${porEtapa('Ganado')} ganadas y ${porEtapa('Perdido')} perdidas.`,
  ].join('\n')
}

function buscarPorNombre(datos: CRMData, preguntaNormalizada: string): string | null {
  const palabras = preguntaNormalizada
    .split(' ')
    .map((p) => p.trim())
    .filter((p) => p.length >= 3 && !PALABRAS_VACIAS.has(p))

  if (palabras.length === 0) return null

  const coincide = (texto: string) => {
    const t = normalizar(texto)
    return palabras.some((p) => t.includes(p))
  }

  const contactos = datos.contactos.filter(
    (c) => coincide(c.nombre) || coincide(c.empresa) || coincide(c.correo) || coincide(c.telefono),
  )
  const oportunidades = datos.oportunidades.filter((o) => {
    if (coincide(o.nombre)) return true
    const contacto = datos.contactos.find((c) => c.id === o.contactoId)
    if (!contacto) return false
    return contactos.some((c) => c.id === o.contactoId)
  })
  const conversaciones = datos.conversaciones.filter((conv) => {
    if (contactos.some((c) => c.id === conv.contactoId)) return true
    return conv.mensajes.some((m) => coincide(m.contenido))
  })

  if (contactos.length === 0 && oportunidades.length === 0 && conversaciones.length === 0) {
    return null
  }

  const lineas: string[] = []

  for (const c of contactos.slice(0, 5)) {
    lineas.push(`Contacto: ${c.nombre}${c.empresa ? ` (${c.empresa})` : ''}`)
    if (c.correo) lineas.push(`• Correo: ${c.correo}`)
    if (c.telefono) lineas.push(`• Teléfono: ${c.telefono}`)
    if (c.canalOrigen) lineas.push(`• Canal de origen: ${c.canalOrigen}`)
    if (c.etiquetas.length > 0) lineas.push(`• Etiquetas: ${c.etiquetas.join(', ')}`)
    if (c.notas) lineas.push(`• Notas: ${c.notas}`)
    lineas.push(`• Registrado el ${formatearFecha(c.fechaRegistro)}.`)
  }

  for (const o of oportunidades.slice(0, 5)) {
    lineas.push(
      `Oportunidad: ${o.nombre} — ${nombreDeContacto(datos, o.contactoId)}, etapa ${o.etapa}, valor ${formatearMoneda(o.valor)}.`,
    )
    if (o.notas) lineas.push(`• Notas: ${o.notas}`)
  }

  for (const conv of conversaciones.slice(0, 5)) {
    const ultimo = conv.mensajes[conv.mensajes.length - 1]
    lineas.push(
      `Conversación con ${nombreDeContacto(datos, conv.contactoId)} (${conv.canal}, ${conv.estado}, prioridad ${conv.prioridad}; último mensaje ${formatearFecha(conv.fechaUltimoMensaje)}).`,
    )
    if (ultimo) lineas.push(`• Último mensaje (${ultimo.autor}): ${ultimo.contenido}`)
  }

  return lineas.join('\n')
}

function responderLocal(pregunta: string, datos: CRMData): string {
  const q = normalizar(pregunta)

  if (q.includes('resumen')) {
    return resumenDelNegocio(datos)
  }

  if (q.includes('cuantos contactos') || (q.includes('contactos') && (q.includes('tengo') || q.includes('cuantos') || q.includes('total')))) {
    const total = datos.contactos.length
    if (total === 0) return 'No hay contactos registrados en el CRM todavía.'
    const nombres = datos.contactos.slice(0, 5).map((c) => c.nombre).join(', ')
    return `Tienes ${total} ${total === 1 ? 'contacto registrado' : 'contactos registrados'} en el CRM${total > 0 ? ` (por ejemplo: ${nombres}${total > 5 ? ', …' : ''})` : ''}.`
  }

  if (q.includes('conversaciones') && (q.includes('abierta') || q.includes('abiertas'))) {
    const abiertas = [...datos.conversaciones]
      .filter((c) => c.estado === 'Abierta')
      .sort(
        (a, b) =>
          new Date(b.fechaUltimoMensaje).getTime() - new Date(a.fechaUltimoMensaje).getTime(),
      )
    if (abiertas.length === 0) return 'No hay conversaciones abiertas registradas en el CRM.'
    const detalle = abiertas
      .slice(0, 5)
      .map(
        (c) =>
          `• ${nombreDeContacto(datos, c.contactoId)} — ${c.canal}, prioridad ${c.prioridad}, último mensaje ${formatearFecha(c.fechaUltimoMensaje)}.`,
      )
      .join('\n')
    return `Hay ${abiertas.length} ${abiertas.length === 1 ? 'conversación abierta' : 'conversaciones abiertas'}:\n${detalle}`
  }

  if (q.includes('conversaciones') && (q.includes('reciente') || q.includes('recientes'))) {
    const recientes = [...datos.conversaciones]
      .sort(
        (a, b) =>
          new Date(b.fechaUltimoMensaje).getTime() - new Date(a.fechaUltimoMensaje).getTime(),
      )
      .slice(0, 5)
    if (recientes.length === 0) return 'No hay conversaciones registradas en el CRM todavía.'
    const detalle = recientes
      .map(
        (c) =>
          `• ${nombreDeContacto(datos, c.contactoId)} — ${c.canal}, ${c.estado}, último mensaje ${formatearFecha(c.fechaUltimoMensaje)}.`,
      )
      .join('\n')
    return `Conversaciones recientes:\n${detalle}`
  }

  if (q.includes('oportunidades') && q.includes('negociacion')) {
    const enNegociacion = datos.oportunidades.filter((o) => o.etapa === 'En negociación')
    if (enNegociacion.length === 0) return 'No hay oportunidades en negociación registradas en el CRM.'
    const detalle = enNegociacion
      .map(
        (o) =>
          `• ${o.nombre} — ${nombreDeContacto(datos, o.contactoId)}, valor ${formatearMoneda(o.valor)} (creada el ${formatearFecha(o.fechaCreacion)}).`,
      )
      .join('\n')
    return `Hay ${enNegociacion.length} ${enNegociacion.length === 1 ? 'oportunidad en negociación' : 'oportunidades en negociación'}:\n${detalle}`
  }

  if (
    q.includes('oportunidades') &&
    (q.includes('cuantas') || q.includes('cuantos') || q.includes('valor') || q.includes('activas') || q.includes('total'))
  ) {
    const activas = datos.oportunidades.filter((o) => o.etapa !== 'Ganado' && o.etapa !== 'Perdido')
    const valor = activas.reduce((total, o) => total + o.valor, 0)
    return `Hay ${datos.oportunidades.length} oportunidades en total; ${activas.length} están activas, con un valor estimado de ${formatearMoneda(valor)}.`
  }

  // Etapa concreta del pipeline mencionada en la pregunta.
  const etapas: { clave: string; etiqueta: string }[] = [
    { clave: 'nuevo prospecto', etiqueta: 'Nuevo prospecto' },
    { clave: 'contactado', etiqueta: 'Contactado' },
    { clave: 'negociacion', etiqueta: 'En negociación' },
    { clave: 'ganado', etiqueta: 'Ganado' },
    { clave: 'perdido', etiqueta: 'Perdido' },
  ]
  for (const etapa of etapas) {
    if (q.includes(etapa.clave) && q.includes('oportunidad')) {
      const lista = datos.oportunidades.filter((o) => o.etapa === etapa.etiqueta)
      if (lista.length === 0) {
        return `No hay oportunidades en la etapa «${etapa.etiqueta}» registradas en el CRM.`
      }
      const detalle = lista
        .slice(0, 5)
        .map(
          (o) =>
            `• ${o.nombre} — ${nombreDeContacto(datos, o.contactoId)}, valor ${formatearMoneda(o.valor)}.`,
        )
        .join('\n')
      return `Oportunidades en «${etapa.etiqueta}» (${lista.length}):\n${detalle}`
    }
  }

  if (q.includes('conversaciones') && (q.includes('cuantas') || q.includes('cuantos') || q.includes('total'))) {
    return `Hay ${datos.conversaciones.length} conversaciones registradas en el CRM (${datos.conversaciones.filter((c) => c.estado === 'Abierta').length} abiertas, ${datos.conversaciones.filter((c) => c.estado === 'Pendiente').length} pendientes y ${datos.conversaciones.filter((c) => c.estado === 'Resuelta').length} resueltas).`
  }

  const porNombre = buscarPorNombre(datos, q)
  if (porNombre) return porNombre

  return 'No encontré datos en el CRM sobre eso. Solo puedo responder con la información guardada aquí (contactos, conversaciones y oportunidades). Prueba preguntar por un nombre o empresa, o usa una de las sugerencias rápidas.'
}

function etiquetaFuente(fuente: string | undefined): string {
  if (!fuente) return 'vía servidor'
  const f = fuente.toLowerCase()
  if (f.includes('openrouter')) return 'vía OpenRouter'
  if (f.includes('claude')) return 'vía Claude'
  if (f.includes('chatgpt') || f.includes('openai') || f.includes('gpt')) return 'vía ChatGPT'
  if (f.includes('local')) return 'modo local'
  return fuente
}

function extraerCoincidencias(valor: unknown): Coincidencias | undefined {
  if (!valor || typeof valor !== 'object') return undefined
  const registro = valor as Record<string, unknown>
  const numero = (v: unknown): number =>
    typeof v === 'number' && Number.isFinite(v) && v > 0 ? Math.trunc(v) : 0
  const coincidencias: Coincidencias = {
    contactos: numero(registro.contactos),
    conversaciones: numero(registro.conversaciones),
    oportunidades: numero(registro.oportunidades),
  }
  if (coincidencias.contactos === 0 && coincidencias.conversaciones === 0 && coincidencias.oportunidades === 0) {
    return undefined
  }
  return coincidencias
}

function textoCoincidencias(coincidencias: Coincidencias | undefined): string | null {
  if (!coincidencias) return null
  const partes: string[] = []
  if (coincidencias.contactos > 0) {
    partes.push(`${coincidencias.contactos} contacto${coincidencias.contactos === 1 ? '' : 's'}`)
  }
  if (coincidencias.oportunidades > 0) {
    partes.push(`${coincidencias.oportunidades} oportunidad${coincidencias.oportunidades === 1 ? '' : 'es'}`)
  }
  if (coincidencias.conversaciones > 0) {
    partes.push(`${coincidencias.conversaciones} conversación${coincidencias.conversaciones === 1 ? '' : 'es'}`)
  }
  if (partes.length === 0) return null
  return `Basado en: ${partes.join(' · ')}`
}

export default function Chatbot({ datos, agentes }: { datos: CRMData; agentes?: { id: string; nombre: string }[] }) {
  const [mensajes, setMensajes] = useState<MensajeChat[]>(MENSAJES_BIENVENIDA)
  const [borrador, setBorrador] = useState('')
  const [agenteId, setAgenteId] = useState('')
  const [enviando, setEnviando] = useState(false)
  const [avisoError, setAvisoError] = useState<string | null>(null)
  const finRef = useRef<HTMLDivElement | null>(null)

  useEffect(() => {
    finRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' })
  }, [mensajes, enviando])

  function limpiarConversacion() {
    setMensajes(MENSAJES_BIENVENIDA)
    setAvisoError(null)
  }

  async function enviar(textoCrudo: string) {
    const texto = textoCrudo.trim()
    if (!texto || enviando) return

    setMensajes((prev) => [...prev, { autor: 'usuario', texto }])
    setBorrador('')
    setEnviando(true)
    setAvisoError(null)

    const supabaseUrl = import.meta.env.VITE_SUPABASE_URL as string | undefined
    const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined

    let respuesta: string | null = null
    let fuente: string | undefined
    let coincidencias: Coincidencias | undefined

    if (supabaseUrl && anonKey) {
      try {
        // La función exige una sesión válida: se envía el token del usuario.
        const sesion = await obtenerSupabase()?.auth.getSession()
        const token = sesion?.data.session?.access_token ?? anonKey
        const res = await fetch(`${supabaseUrl}/functions/v1/chatbot`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            apikey: anonKey,
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify(agenteId ? { mensaje: texto, agenteId } : { mensaje: texto }),
        })
        if (!res.ok) throw new Error(`HTTP ${res.status}`)
        const data = (await res.json()) as { respuesta?: unknown; fuente?: unknown; coincidencias?: unknown }
        if (typeof data.respuesta === 'string' && data.respuesta.trim().length > 0) {
          respuesta = data.respuesta
          fuente = typeof data.fuente === 'string' ? data.fuente : undefined
          coincidencias = extraerCoincidencias(data.coincidencias)
        } else {
          throw new Error('Respuesta sin contenido')
        }
      } catch (e) {
        const detalle = e instanceof Error ? e.message : 'error desconocido'
        setAvisoError(
          `No se pudo contactar al chatbot en Supabase (${detalle}). Te respondo con los datos locales del CRM.`,
        )
        respuesta = null
      }
    }

    if (!respuesta) {
      respuesta = responderLocal(texto, datos)
      fuente = 'local'
    }

    setMensajes((prev) => [
      ...prev,
      { autor: 'asistente', texto: respuesta as string, fuente: etiquetaFuente(fuente), coincidencias },
    ])
    setEnviando(false)
  }

  function alEnviarFormulario(e: React.FormEvent) {
    e.preventDefault()
    void enviar(borrador)
  }

  return (
    <section className="panel chat-panel" aria-labelledby="chat-titulo">
      <div className="chat-cabecera">
        <div>
          <h2 id="chat-titulo" className="panel-title chat-titulo">
            Chatbot del CRM
          </h2>
          <p className="chat-aviso" role="note">
            El chatbot responde únicamente con la información guardada en este CRM. Las claves de IA (si existen) viven en Supabase, nunca en esta página.
          </p>
        </div>
        <button type="button" className="btn btn-small chat-limpiar" onClick={limpiarConversacion}>
          Limpiar conversación
        </button>
      </div>

      <div className="chat-sugerencias" aria-label="Preguntas frecuentes">
        {SUGERENCIAS.map((sugerencia) => (
          <button
            key={sugerencia}
            type="button"
            className="btn btn-small chat-chip"
            disabled={enviando}
            onClick={() => void enviar(sugerencia)}
          >
            {sugerencia}
          </button>
        ))}
      </div>

      {agentes && agentes.length > 0 && (
        <label className="chat-field chat-agente-field">
          <span className="chat-field-etiqueta">Agente</span>
          <select
            className="chat-agente-select"
            value={agenteId}
            onChange={(e) => setAgenteId(e.target.value)}
            disabled={enviando}
            aria-label="Agente"
          >
            <option value="">Agente: Automático (sistema)</option>
            {agentes.map((agente) => (
              <option key={agente.id} value={agente.id}>
                {agente.nombre}
              </option>
            ))}
          </select>
        </label>
      )}

      {avisoError && (
        <p className="chat-error" role="alert">
          {avisoError}
        </p>
      )}

      <div className="chat-historial" aria-live="polite">
        {mensajes.map((mensaje, indice) => (
          <div
            key={`${indice}-${mensaje.autor}`}
            className={`chat-mensaje ${mensaje.autor === 'usuario' ? 'chat-mensaje-usuario' : 'chat-mensaje-asistente'}`}
          >
            <span className="chat-autor">
              {mensaje.autor === 'usuario' ? 'Tú' : 'Chatbot'}
              {mensaje.autor === 'asistente' && mensaje.fuente ? (
                <span className="chat-fuente">{mensaje.fuente}</span>
              ) : null}
            </span>
            <p className="chat-texto">{mensaje.texto}</p>
            {mensaje.autor === 'asistente' && textoCoincidencias(mensaje.coincidencias) ? (
              <div className="chat-chips">
                <span className="chat-chip-ref">{textoCoincidencias(mensaje.coincidencias)}</span>
              </div>
            ) : null}
          </div>
        ))}
        {enviando && (
          <p className="chat-escribiendo" role="status">
            Escribiendo…
          </p>
        )}
        <div ref={finRef} />
      </div>

      <form className="chat-formulario" onSubmit={alEnviarFormulario}>
        <label className="chat-field">
          <span className="chat-field-etiqueta">Tu mensaje</span>
          <input
            type="text"
            value={borrador}
            onChange={(e) => setBorrador(e.target.value)}
            placeholder="Pregunta por contactos, oportunidades o conversaciones…"
            disabled={enviando}
            autoComplete="off"
          />
        </label>
        <button type="submit" className="btn btn-primary chat-enviar" disabled={enviando || borrador.trim().length === 0}>
          Enviar
        </button>
      </form>
    </section>
  )
}
