import { useMemo, useState, type FormEvent } from 'react'
import { CANALES, ESTADOS_CONVERSACION, MODOS_CONTROL, PRIORIDADES } from '../types'
import type {
  Canal,
  Conversation,
  CRMData,
  EstadoConversacion,
  Message,
  ModoControl,
  Prioridad,
} from '../types'
import { generarId } from '../services/storage'
import { obtenerSupabase } from '../services/supabase'

type FiltroEstado = 'Todos' | EstadoConversacion
type FiltroCanal = 'Todos' | Canal

const ETIQUETAS_MODO_CONTROL: Record<ModoControl, string> = {
  humano: 'Humano',
  copiloto: 'Copiloto',
  autonomo: 'Autónomo',
}

const AYUDAS_MODO_CONTROL: Record<ModoControl, string> = {
  humano: 'La IA no responde automáticamente en esta conversación.',
  copiloto: 'La IA guarda borradores; nada se envía sin aprobación.',
  autonomo: 'La IA puede responder dentro de los límites configurados.',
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

export default function Conversations({
  datos,
  onNueva,
  onActualizar,
}: {
  datos: CRMData
  onNueva: (c: Conversation) => void
  onActualizar: (c: Conversation) => void
}) {
  const [busqueda, setBusqueda] = useState('')
  const [filtroEstado, setFiltroEstado] = useState<FiltroEstado>('Todos')
  const [filtroCanal, setFiltroCanal] = useState<FiltroCanal>('Todos')
  const [seleccionadaId, setSeleccionadaId] = useState<string | null>(null)
  const [respuesta, setRespuesta] = useState('')
  const [errorRespuesta, setErrorRespuesta] = useState('')
  const [mensajeEnvio, setMensajeEnvio] = useState('')
  const [enviandoRespuesta, setEnviandoRespuesta] = useState(false)

  const [mostrarFormulario, setMostrarFormulario] = useState(false)
  const [nuevoContactoId, setNuevoContactoId] = useState('')
  const [nuevoCanal, setNuevoCanal] = useState<Canal>('WhatsApp')
  const [nuevaPrioridad, setNuevaPrioridad] = useState<Prioridad>('Media')
  const [nuevasEtiquetas, setNuevasEtiquetas] = useState('')
  const [nuevoMensaje, setNuevoMensaje] = useState('')
  const [errorFormulario, setErrorFormulario] = useState('')
  const [exitoFormulario, setExitoFormulario] = useState('')

  const contactoPorId = useMemo(
    () => new Map(datos.contactos.map((c) => [c.id, c])),
    [datos.contactos],
  )

  const filtradas = useMemo(() => {
    const termino = busqueda.trim().toLowerCase()
    return [...datos.conversaciones]
      .filter((conv) => {
        if (filtroEstado !== 'Todos' && conv.estado !== filtroEstado) return false
        if (filtroCanal !== 'Todos' && conv.canal !== filtroCanal) return false
        if (termino) {
          const contacto = contactoPorId.get(conv.contactoId)
          const nombre = contacto?.nombre.toLowerCase() ?? ''
          const empresa = contacto?.empresa.toLowerCase() ?? ''
          if (!nombre.includes(termino) && !empresa.includes(termino)) return false
        }
        return true
      })
      .sort(
        (a, b) =>
          new Date(b.fechaUltimoMensaje).getTime() -
          new Date(a.fechaUltimoMensaje).getTime(),
      )
  }, [datos.conversaciones, busqueda, filtroEstado, filtroCanal, contactoPorId])

  const seleccionada =
    filtradas.find((c) => c.id === seleccionadaId) ?? filtradas[0] ?? null
  const contactoSeleccionado = seleccionada
    ? (contactoPorId.get(seleccionada.contactoId) ?? null)
    : null
  const modoControlActual: ModoControl = seleccionada?.modoControl ?? 'humano'

  // Fija el chat abierto: si llega un mensaje y cambia el orden de la lista,
  // la respuesta no debe irse a otra persona.
  if (seleccionada && seleccionada.id !== seleccionadaId) setSeleccionadaId(seleccionada.id)

  async function enviarRespuesta(e: FormEvent) {
    e.preventDefault()
    if (!seleccionada || enviandoRespuesta) return
    const contenido = respuesta.trim()
    if (!contenido) {
      setErrorRespuesta('Escribe una respuesta antes de enviar.')
      return
    }
    setErrorRespuesta('')
    setMensajeEnvio('')
    setEnviandoRespuesta(true)
    try {
      // 1) Intento de entrega real vía Edge Function enviar-respuesta.
      let entregadoPorServidor = false
      const supabase = obtenerSupabase()
      const supabaseUrl = import.meta.env.VITE_SUPABASE_URL as string | undefined
      const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined
      if (supabase && supabaseUrl && anonKey) {
        try {
          const { data } = await supabase.auth.getSession()
          const accessToken = data.session?.access_token
          if (accessToken) {
            const res = await fetch(`${supabaseUrl}/functions/v1/enviar-respuesta`, {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                apikey: anonKey,
                Authorization: `Bearer ${accessToken}`,
              },
              body: JSON.stringify({ conversacionId: seleccionada.id, texto: contenido }),
            })
            if (!res.ok) throw new Error(`HTTP ${res.status}`)
            const respuestaServidor = (await res.json()) as {
              ok?: unknown
              mensaje?: {
                id?: unknown
                autor?: unknown
                contenido?: unknown
                fecha?: unknown
                es_borrador?: unknown
                esBorrador?: unknown
              }
              detalle?: unknown
            }
            const mensajeServidor = respuestaServidor?.mensaje
            if (mensajeServidor && typeof mensajeServidor.contenido === 'string') {
              const mensaje: Message = {
                id:
                  typeof mensajeServidor.id === 'string' && mensajeServidor.id
                    ? mensajeServidor.id
                    : generarId(),
                autor:
                  mensajeServidor.autor === 'contacto' ? 'contacto' : 'agente',
                contenido: mensajeServidor.contenido,
                fecha:
                  typeof mensajeServidor.fecha === 'string' && mensajeServidor.fecha
                    ? mensajeServidor.fecha
                    : new Date().toISOString(),
                esBorrador: Boolean(
                  mensajeServidor.es_borrador ?? mensajeServidor.esBorrador ?? false,
                ),
              }
              // Omitir esBorrador cuando es false para no alterar la forma local habitual.
              if (!mensaje.esBorrador) delete mensaje.esBorrador
              onActualizar({
                ...seleccionada,
                mensajes: [...seleccionada.mensajes, mensaje],
                fechaUltimoMensaje: mensaje.fecha,
              })
              setMensajeEnvio(
                typeof respuestaServidor.detalle === 'string' && respuestaServidor.detalle
                  ? respuestaServidor.detalle
                  : 'Mensaje enviado al canal.',
              )
              entregadoPorServidor = true
            }
          }
        } catch {
          // Sin sesión / falla de red o del servidor: se conserva el flujo local.
          entregadoPorServidor = false
        }
      }

      // 2) Respaldo local: comportamiento anterior cuando no hubo entrega real.
      if (!entregadoPorServidor) {
        const msg: Message = {
          id: generarId(),
          autor: 'agente',
          contenido,
          fecha: new Date().toISOString(),
        }
        onActualizar({
          ...seleccionada,
          mensajes: [...seleccionada.mensajes, msg],
          fechaUltimoMensaje: msg.fecha,
        })
        setMensajeEnvio(
          'Guardado en el CRM; no se pudo confirmar el envío al canal.',
        )
      }
      setRespuesta('')
      setErrorRespuesta('')
    } finally {
      setEnviandoRespuesta(false)
    }
  }

  function crearConversacion(e: FormEvent) {
    e.preventDefault()
    if (!nuevoContactoId) {
      setErrorFormulario('Selecciona un contacto.')
      setExitoFormulario('')
      return
    }
    if (!nuevoMensaje.trim()) {
      setErrorFormulario('El mensaje inicial es obligatorio.')
      setExitoFormulario('')
      return
    }
    const ahora = new Date().toISOString()
    const mensaje: Message = {
      id: generarId(),
      autor: 'contacto',
      contenido: nuevoMensaje.trim(),
      fecha: ahora,
    }
    const etiquetas = nuevasEtiquetas
      .split(',')
      .map((etiqueta) => etiqueta.trim())
      .filter((etiqueta) => etiqueta.length > 0)
    const conversacion: Conversation = {
      id: generarId(),
      contactoId: nuevoContactoId,
      canal: nuevoCanal,
      mensajes: [mensaje],
      fechaUltimoMensaje: ahora,
      prioridad: nuevaPrioridad,
      estado: 'Abierta',
      etiquetas,
      modoControl: 'humano',
    }
    onNueva(conversacion)
    setSeleccionadaId(conversacion.id)
    setNuevoContactoId('')
    setNuevoCanal('WhatsApp')
    setNuevaPrioridad('Media')
    setNuevasEtiquetas('')
    setNuevoMensaje('')
    setErrorFormulario('')
    setExitoFormulario('Conversación creada correctamente.')
    setMostrarFormulario(false)
  }

  return (
    <section className="panel">
      <h2 className="panel-title">Conversaciones</h2>

      <button
        type="button"
        className="btn btn-primary"
        onClick={() => {
          setMostrarFormulario((previo) => !previo)
          setErrorFormulario('')
        }}
      >
        Nueva conversación
      </button>

      {exitoFormulario && <p className="mensaje-exito">{exitoFormulario}</p>}

      {mostrarFormulario && (
        <form onSubmit={crearConversacion}>
          <h3>Nueva conversación</h3>
          {errorFormulario && <p className="mensaje-error">{errorFormulario}</p>}
          <div className="form-grid">
            <div className="field">
              <label htmlFor="conv-nuevo-contacto">Contacto</label>
              <select
                id="conv-nuevo-contacto"
                value={nuevoContactoId}
                onChange={(e) => setNuevoContactoId(e.target.value)}
              >
                <option value="">Selecciona un contacto</option>
                {datos.contactos.map((contacto) => (
                  <option key={contacto.id} value={contacto.id}>
                    {contacto.nombre}
                  </option>
                ))}
              </select>
            </div>
            <div className="field">
              <label htmlFor="conv-nuevo-canal">Canal</label>
              <select
                id="conv-nuevo-canal"
                value={nuevoCanal}
                onChange={(e) => setNuevoCanal(e.target.value as Canal)}
              >
                {CANALES.map((canal) => (
                  <option key={canal} value={canal}>
                    {canal}
                  </option>
                ))}
              </select>
            </div>
            <div className="field">
              <label htmlFor="conv-nueva-prioridad">Prioridad</label>
              <select
                id="conv-nueva-prioridad"
                value={nuevaPrioridad}
                onChange={(e) => setNuevaPrioridad(e.target.value as Prioridad)}
              >
                {PRIORIDADES.map((prioridad) => (
                  <option key={prioridad} value={prioridad}>
                    {prioridad}
                  </option>
                ))}
              </select>
            </div>
            <div className="field">
              <label htmlFor="conv-nuevas-etiquetas">Etiquetas</label>
              <input
                id="conv-nuevas-etiquetas"
                type="text"
                value={nuevasEtiquetas}
                onChange={(e) => setNuevasEtiquetas(e.target.value)}
                placeholder="Ej. ventas, seguimiento"
              />
            </div>
            <div className="field">
              <label htmlFor="conv-nuevo-mensaje">Mensaje inicial</label>
              <textarea
                id="conv-nuevo-mensaje"
                value={nuevoMensaje}
                onChange={(e) => setNuevoMensaje(e.target.value)}
                placeholder="Escribe el mensaje inicial"
                rows={3}
              />
            </div>
          </div>
          <button type="submit" className="btn btn-primary">
            Crear conversación
          </button>
          <button
            type="button"
            className="btn btn-secondary"
            onClick={() => {
              setMostrarFormulario(false)
              setErrorFormulario('')
            }}
          >
            Cancelar
          </button>
        </form>
      )}

      <div className="conv-layout">
        <aside className="conv-list">
          <div className="field">
            <label htmlFor="conv-buscar">Buscar</label>
            <input
              id="conv-buscar"
              type="search"
              value={busqueda}
              onChange={(e) => setBusqueda(e.target.value)}
              placeholder="Buscar por nombre o empresa"
            />
          </div>
          <div className="field">
            <label htmlFor="conv-filtro-estado">Estado</label>
            <select
              id="conv-filtro-estado"
              value={filtroEstado}
              onChange={(e) => setFiltroEstado(e.target.value as FiltroEstado)}
            >
              <option value="Todos">Todos</option>
              {ESTADOS_CONVERSACION.map((estado) => (
                <option key={estado} value={estado}>
                  {estado}
                </option>
              ))}
            </select>
          </div>
          <div className="field">
            <label htmlFor="conv-filtro-canal">Canal</label>
            <select
              id="conv-filtro-canal"
              value={filtroCanal}
              onChange={(e) => setFiltroCanal(e.target.value as FiltroCanal)}
            >
              <option value="Todos">Todos</option>
              {CANALES.map((canal) => (
                <option key={canal} value={canal}>
                  {canal}
                </option>
              ))}
            </select>
          </div>

          {filtradas.length === 0 ? (
            <p>No hay conversaciones</p>
          ) : (
            filtradas.map((conv) => {
              const contacto = contactoPorId.get(conv.contactoId)
              const ultimoMensaje =
                conv.mensajes[conv.mensajes.length - 1]?.contenido ?? 'Sin mensajes'
              const activa = seleccionada?.id === conv.id
              return (
                <button
                  key={conv.id}
                  type="button"
                  className={activa ? 'conv-item conv-item-activo' : 'conv-item'}
                  aria-pressed={activa}
                  onClick={() => {
                    setSeleccionadaId(conv.id)
                    setErrorRespuesta('')
                    setMensajeEnvio('')
                  }}
                >
                  <span className="conv-item-nombre">
                    {contacto ? contacto.nombre : 'Contacto no encontrado'}
                  </span>
                  <span className="badge">{conv.canal}</span>
                  <span className="conv-item-preview">{ultimoMensaje}</span>
                  <span className="conv-item-fecha">
                    {formatearFecha(conv.fechaUltimoMensaje)}
                  </span>
                  <span className="badge">{conv.estado}</span>
                  <span className="badge">{conv.prioridad}</span>
                </button>
              )
            })
          )}
        </aside>

        <section className="conv-detail">
          {seleccionada ? (
            <>
              <h3>
                {contactoSeleccionado
                  ? contactoSeleccionado.nombre
                  : 'Conversación'}
              </h3>
              <span className="badge">{seleccionada.canal}</span>

              <div className="conv-mensajes">
                {seleccionada.mensajes.length === 0 ? (
                  <p>No hay mensajes en esta conversación.</p>
                ) : (
                  seleccionada.mensajes.map((mensaje) => (
                    <div
                      key={mensaje.id}
                      className={`conv-mensaje conv-mensaje-${mensaje.autor}`}
                      style={
                        mensaje.esBorrador
                          ? { borderStyle: 'dashed', opacity: 0.85 }
                          : undefined
                      }
                    >
                      <span className="badge">
                        {mensaje.autor === 'agente'
                          ? 'Agente'
                          : (contactoSeleccionado?.nombre ?? 'Contacto')}
                      </span>
                      {mensaje.esBorrador && (
                        <span className="badge">Borrador IA · no enviado</span>
                      )}
                      <p>{mensaje.contenido}</p>
                      <small>{formatearFecha(mensaje.fecha)}</small>
                      {mensaje.esBorrador && (
                        <button
                          type="button"
                          className="btn btn-secondary btn-small"
                          onClick={() => {
                            setRespuesta(mensaje.contenido)
                            onActualizar({
                              ...seleccionada,
                              mensajes: seleccionada.mensajes.filter((m) => m.id !== mensaje.id),
                            })
                          }}
                        >
                          Revisar y enviar
                        </button>
                      )}
                    </div>
                  ))
                )}
              </div>

              <div className="form-grid">
                <div className="field">
                  <label htmlFor="conv-prioridad">Prioridad</label>
                  <select
                    id="conv-prioridad"
                    value={seleccionada.prioridad}
                    onChange={(e) =>
                      onActualizar({
                        ...seleccionada,
                        prioridad: e.target.value as Prioridad,
                      })
                    }
                  >
                    {PRIORIDADES.map((prioridad) => (
                      <option key={prioridad} value={prioridad}>
                        {prioridad}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="field">
                  <label htmlFor="conv-estado">Estado</label>
                  <select
                    id="conv-estado"
                    value={seleccionada.estado}
                    onChange={(e) =>
                      onActualizar({
                        ...seleccionada,
                        estado: e.target.value as EstadoConversacion,
                      })
                    }
                  >
                    {ESTADOS_CONVERSACION.map((estado) => (
                      <option key={estado} value={estado}>
                        {estado}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="field">
                  <label htmlFor="conv-modo-control">Modo IA</label>
                  <select
                    id="conv-modo-control"
                    value={modoControlActual}
                    onChange={(e) => {
                      const valor = e.target.value as ModoControl
                      onActualizar({
                        ...seleccionada,
                        modoControl: valor,
                        motivoEscalamiento:
                          valor === 'humano'
                            ? seleccionada.motivoEscalamiento || 'Control humano'
                            : seleccionada.motivoEscalamiento ?? '',
                      })
                    }}
                  >
                    {MODOS_CONTROL.map((modo) => (
                      <option key={modo} value={modo}>
                        {ETIQUETAS_MODO_CONTROL[modo]}
                      </option>
                    ))}
                  </select>
                  <small>{AYUDAS_MODO_CONTROL[modoControlActual]}</small>
                </div>
              </div>

              {modoControlActual !== 'humano' && (
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={() =>
                    onActualizar({
                      ...seleccionada,
                      modoControl: 'humano',
                      motivoEscalamiento:
                        'Control humano tomado desde la bandeja',
                    })
                  }
                >
                  Tomar control humano
                </button>
              )}
              {seleccionada.motivoEscalamiento?.trim() && (
                <p>
                  <small>Motivo: {seleccionada.motivoEscalamiento}</small>
                </p>
              )}

              <form onSubmit={enviarRespuesta}>
                <div className="field">
                  <label htmlFor="conv-respuesta">Respuesta</label>
                  <textarea
                    id="conv-respuesta"
                    value={respuesta}
                    onChange={(e) => setRespuesta(e.target.value)}
                    placeholder="Escribe tu respuesta"
                    rows={3}
                  />
                </div>
                {errorRespuesta && (
                  <p className="mensaje-error">{errorRespuesta}</p>
                )}
                {mensajeEnvio && (
                  <p className="mensaje-exito" role="status">
                    {mensajeEnvio}
                  </p>
                )}
                <p>
                  {seleccionada.canal === 'Telegram'
                    ? 'Se enviará al cliente por Telegram.'
                    : 'Se guarda en el CRM; este canal aún no tiene envío real conectado.'}
                </p>
                <button
                  type="submit"
                  className="btn btn-primary"
                  disabled={enviandoRespuesta}
                >
                  {enviandoRespuesta ? 'Enviando…' : 'Enviar respuesta'}
                </button>
              </form>
            </>
          ) : (
            <p>No hay conversaciones</p>
          )}
        </section>

        <aside className="conv-info">
          <h3>Información del contacto</h3>
          {contactoSeleccionado ? (
            <>
              <p>
                <strong>Nombre:</strong> {contactoSeleccionado.nombre}
              </p>
              <p>
                <strong>Correo:</strong> {contactoSeleccionado.correo}
              </p>
              <p>
                <strong>Teléfono:</strong> {contactoSeleccionado.telefono}
              </p>
              <p>
                <strong>Empresa:</strong> {contactoSeleccionado.empresa}
              </p>
              <p>
                <strong>Canal de origen:</strong> {contactoSeleccionado.canalOrigen}
              </p>
              <p>
                <strong>Etiquetas:</strong>{' '}
                {contactoSeleccionado.etiquetas.length > 0
                  ? contactoSeleccionado.etiquetas.map((etiqueta) => (
                      <span key={etiqueta} className="badge">
                        {etiqueta}
                      </span>
                    ))
                  : 'Sin etiquetas'}
              </p>
            </>
          ) : (
            <p>No hay contacto asociado</p>
          )}
        </aside>
      </div>
    </section>
  )
}
