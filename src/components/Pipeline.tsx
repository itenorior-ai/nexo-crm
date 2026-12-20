import { useState, type FormEvent } from 'react'
import { ETAPAS_OPORTUNIDAD } from '../types'
import type { CRMData, EtapaOportunidad, Opportunity } from '../types'
import { generarId } from '../services/storage'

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
  }).format(d)
}

export default function Pipeline({
  datos,
  onCrear,
  onEditar,
}: {
  datos: CRMData
  onCrear: (o: Opportunity) => void
  onEditar: (o: Opportunity) => void
}) {
  const [nombre, setNombre] = useState('')
  const [contactoId, setContactoId] = useState('')
  const [valor, setValor] = useState('')
  const [etapa, setEtapa] = useState<EtapaOportunidad>('Nuevo prospecto')
  const [notas, setNotas] = useState('')
  const [editando, setEditando] = useState<Opportunity | null>(null)
  const [error, setError] = useState('')
  const [exito, setExito] = useState('')

  const contactoPorId = new Map(datos.contactos.map((c) => [c.id, c]))

  function limpiarFormulario() {
    setNombre('')
    setContactoId('')
    setValor('')
    setEtapa('Nuevo prospecto')
    setNotas('')
    setEditando(null)
  }

  function cancelarEdicion() {
    limpiarFormulario()
    setError('')
    setExito('')
  }

  function iniciarEdicion(oportunidad: Opportunity) {
    setEditando(oportunidad)
    setNombre(oportunidad.nombre)
    setContactoId(oportunidad.contactoId)
    setValor(String(oportunidad.valor))
    setEtapa(oportunidad.etapa)
    setNotas(oportunidad.notas)
    setError('')
    setExito('')
  }

  function guardar(e: FormEvent) {
    e.preventDefault()
    if (!nombre.trim()) {
      setError('El nombre de la oportunidad es obligatorio.')
      setExito('')
      return
    }
    if (!contactoId) {
      setError('Selecciona un contacto.')
      setExito('')
      return
    }
    const valorNumerico = Number(valor)
    if (valor.trim() === '' || Number.isNaN(valorNumerico) || valorNumerico <= 0) {
      setError('El valor debe ser un número mayor que 0.')
      setExito('')
      return
    }

    if (editando) {
      onEditar({
        id: editando.id,
        nombre: nombre.trim(),
        contactoId,
        valor: valorNumerico,
        etapa,
        notas: notas.trim(),
        fechaCreacion: editando.fechaCreacion,
      })
    } else {
      onCrear({
        id: generarId(),
        nombre: nombre.trim(),
        contactoId,
        valor: valorNumerico,
        etapa,
        notas: notas.trim(),
        fechaCreacion: new Date().toISOString(),
      })
    }

    limpiarFormulario()
    setError('')
    setExito('Oportunidad guardada correctamente.')
  }

  return (
    <section className="panel">
      <h2 className="panel-title">Pipeline de oportunidades</h2>

      {exito && <p className="mensaje-exito">{exito}</p>}

      <button
        type="button"
        className="btn btn-primary"
        onClick={cancelarEdicion}
      >
        Nueva oportunidad
      </button>

      <form onSubmit={guardar}>
        <h3>{editando ? 'Editar oportunidad' : 'Nueva oportunidad'}</h3>
        {error && <p className="mensaje-error">{error}</p>}
        <div className="form-grid">
          <div className="field">
            <label htmlFor="opp-nombre">Nombre</label>
            <input
              id="opp-nombre"
              type="text"
              value={nombre}
              onChange={(e) => setNombre(e.target.value)}
              placeholder="Nombre de la oportunidad"
            />
          </div>
          <div className="field">
            <label htmlFor="opp-contacto">Contacto</label>
            <select
              id="opp-contacto"
              value={contactoId}
              onChange={(e) => setContactoId(e.target.value)}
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
            <label htmlFor="opp-valor">Valor</label>
            <input
              id="opp-valor"
              type="number"
              min="0"
              step="0.01"
              value={valor}
              onChange={(e) => setValor(e.target.value)}
              placeholder="0.00"
            />
          </div>
          <div className="field">
            <label htmlFor="opp-etapa">Etapa</label>
            <select
              id="opp-etapa"
              value={etapa}
              onChange={(e) => setEtapa(e.target.value as EtapaOportunidad)}
            >
              {ETAPAS_OPORTUNIDAD.map((etapaOpcion) => (
                <option key={etapaOpcion} value={etapaOpcion}>
                  {etapaOpcion}
                </option>
              ))}
            </select>
          </div>
          <div className="field">
            <label htmlFor="opp-notas">Notas</label>
            <textarea
              id="opp-notas"
              value={notas}
              onChange={(e) => setNotas(e.target.value)}
              placeholder="Notas de la oportunidad"
              rows={3}
            />
          </div>
        </div>
        <button type="submit" className="btn btn-primary">
          {editando ? 'Guardar cambios' : 'Crear oportunidad'}
        </button>
        {editando && (
          <button
            type="button"
            className="btn btn-secondary"
            onClick={cancelarEdicion}
          >
            Cancelar
          </button>
        )}
      </form>

      <div className="pipeline-board">
        {ETAPAS_OPORTUNIDAD.map((etapaColumna) => {
          const oportunidades = datos.oportunidades.filter(
            (opp) => opp.etapa === etapaColumna,
          )
          return (
            <div key={etapaColumna} className="pipeline-column">
              <h3 className="pipeline-column-title">{etapaColumna}</h3>
              <span className="badge">{oportunidades.length}</span>
              {oportunidades.length === 0 ? (
                <p>Sin oportunidades</p>
              ) : (
                oportunidades.map((opp) => {
                  const contacto = contactoPorId.get(opp.contactoId)
                  return (
                    <article key={opp.id} className="opp-card">
                      <h4>{opp.nombre}</h4>
                      <p>{contacto ? contacto.nombre : 'Contacto no encontrado'}</p>
                      <p>{formatearMoneda(opp.valor)}</p>
                      <small>{formatearFecha(opp.fechaCreacion)}</small>
                      <p>{opp.notas}</p>
                      <div className="field">
                        <label htmlFor={`opp-etapa-${opp.id}`}>Etapa</label>
                        <select
                          id={`opp-etapa-${opp.id}`}
                          aria-label="Etapa"
                          value={opp.etapa}
                          onChange={(e) =>
                            onEditar({
                              ...opp,
                              etapa: e.target.value as EtapaOportunidad,
                            })
                          }
                        >
                          {ETAPAS_OPORTUNIDAD.map((etapaOpcion) => (
                            <option key={etapaOpcion} value={etapaOpcion}>
                              {etapaOpcion}
                            </option>
                          ))}
                        </select>
                      </div>
                      <button
                        type="button"
                        className="btn btn-secondary btn-small"
                        onClick={() => iniciarEdicion(opp)}
                      >
                        Editar
                      </button>
                    </article>
                  )
                })
              )}
            </div>
          )
        })}
      </div>
    </section>
  )
}
