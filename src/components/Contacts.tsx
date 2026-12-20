import { useMemo, useState } from 'react'
import type { FormEvent } from 'react'
import { CANALES } from '../types'
import type { Canal, Contact, CRMData } from '../types'
import { generarId } from '../services/storage'

function formatearMoneda(valor: number): string {
  return new Intl.NumberFormat('es-MX', {
    style: 'currency',
    currency: 'MXN',
  }).format(valor)
}

function formatearFecha(fecha: string): string {
  if (!fecha) return '—'
  const d = new Date(fecha)
  if (Number.isNaN(d.getTime())) return fecha
  return new Intl.DateTimeFormat('es-MX', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  }).format(d)
}

export default function Contacts({
  datos,
  onCrear,
  onEditar,
  onEliminar,
}: {
  datos: CRMData
  onCrear: (c: Contact) => void
  onEditar: (c: Contact) => void
  onEliminar: (id: string) => void
}) {
  const [busqueda, setBusqueda] = useState('')
  const [filtroCanal, setFiltroCanal] = useState<Canal | 'Todos'>('Todos')

  const [nombre, setNombre] = useState('')
  const [correo, setCorreo] = useState('')
  const [telefono, setTelefono] = useState('')
  const [empresa, setEmpresa] = useState('')
  const [canalOrigen, setCanalOrigen] = useState<Canal>('WhatsApp')
  const [etiquetasTexto, setEtiquetasTexto] = useState('')
  const [notas, setNotas] = useState('')

  const [contactoEnEdicion, setContactoEnEdicion] = useState<Contact | null>(null)
  const [seleccionadoId, setSeleccionadoId] = useState<string | null>(null)
  const [mensajeExito, setMensajeExito] = useState('')
  const [mensajeError, setMensajeError] = useState('')

  const conteosPorContacto = useMemo(() => {
    const conversaciones = new Map<string, number>()
    for (const conv of datos.conversaciones) {
      conversaciones.set(
        conv.contactoId,
        (conversaciones.get(conv.contactoId) ?? 0) + 1,
      )
    }
    const oportunidades = new Map<string, number>()
    for (const op of datos.oportunidades) {
      oportunidades.set(op.contactoId, (oportunidades.get(op.contactoId) ?? 0) + 1)
    }
    return { conversaciones, oportunidades }
  }, [datos.conversaciones, datos.oportunidades])

  const contactosFiltrados = useMemo(() => {
    const termino = busqueda.trim().toLowerCase()
    return datos.contactos.filter((contacto) => {
      const canalOk =
        filtroCanal === 'Todos' || contacto.canalOrigen === filtroCanal
      if (!canalOk) return false
      if (!termino) return true
      return (
        contacto.nombre.toLowerCase().includes(termino) ||
        contacto.correo.toLowerCase().includes(termino) ||
        contacto.empresa.toLowerCase().includes(termino)
      )
    })
  }, [datos.contactos, busqueda, filtroCanal])

  const contactoSeleccionado =
    datos.contactos.find((c) => c.id === seleccionadoId) ?? null

  const conversacionesSeleccionado = contactoSeleccionado
    ? datos.conversaciones.filter((cv) => cv.contactoId === contactoSeleccionado.id)
    : []

  const oportunidadesSeleccionado = contactoSeleccionado
    ? datos.oportunidades.filter((op) => op.contactoId === contactoSeleccionado.id)
    : []

  function limpiarFormulario() {
    setNombre('')
    setCorreo('')
    setTelefono('')
    setEmpresa('')
    setCanalOrigen('WhatsApp')
    setEtiquetasTexto('')
    setNotas('')
    setContactoEnEdicion(null)
  }

  function handleNuevoContacto() {
    limpiarFormulario()
    setMensajeExito('')
    setMensajeError('')
  }

  function handleEditar(contacto: Contact) {
    setContactoEnEdicion(contacto)
    setNombre(contacto.nombre)
    setCorreo(contacto.correo)
    setTelefono(contacto.telefono)
    setEmpresa(contacto.empresa)
    setCanalOrigen(contacto.canalOrigen)
    setEtiquetasTexto(contacto.etiquetas.join(', '))
    setNotas(contacto.notas)
    setMensajeExito('')
    setMensajeError('')
  }

  function handleEliminar(contacto: Contact) {
    const confirmado = confirm(
      `¿Seguro que deseas eliminar a ${contacto.nombre}? Esta acción no se puede deshacer.`,
    )
    if (!confirmado) return
    onEliminar(contacto.id)
    if (contactoEnEdicion?.id === contacto.id) {
      limpiarFormulario()
    }
    if (seleccionadoId === contacto.id) {
      setSeleccionadoId(null)
    }
    setMensajeError('')
    setMensajeExito('Contacto eliminado correctamente.')
  }

  function handleGuardar(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()

    const nombreValido = nombre.trim()
    const correoValido = correo.trim()
    const empresaValida = empresa.trim()

    if (!nombreValido || !correoValido || !empresaValida) {
      setMensajeError('Los campos nombre, correo y empresa son obligatorios.')
      setMensajeExito('')
      return
    }

    const correoRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
    if (!correoRegex.test(correoValido)) {
      setMensajeError('Ingresa un correo electrónico válido.')
      setMensajeExito('')
      return
    }

    const correoDuplicado = datos.contactos.some(
      (contacto) =>
        contacto.id !== contactoEnEdicion?.id &&
        contacto.correo.trim().toLowerCase() === correoValido.toLowerCase(),
    )
    if (correoDuplicado) {
      setMensajeError('Ya existe un contacto con este correo electrónico.')
      setMensajeExito('')
      return
    }

    const etiquetas = etiquetasTexto
      .split(',')
      .map((etiqueta) => etiqueta.trim())
      .filter((etiqueta) => etiqueta.length > 0)

    if (contactoEnEdicion) {
      onEditar({
        ...contactoEnEdicion,
        nombre: nombreValido,
        correo: correoValido,
        telefono: telefono.trim(),
        empresa: empresaValida,
        canalOrigen,
        etiquetas,
        notas: notas.trim(),
      })
      limpiarFormulario()
      setMensajeError('')
      setMensajeExito('Contacto actualizado correctamente.')
    } else {
      onCrear({
        id: generarId(),
        nombre: nombreValido,
        correo: correoValido,
        telefono: telefono.trim(),
        empresa: empresaValida,
        canalOrigen,
        etiquetas,
        notas: notas.trim(),
        fechaRegistro: new Date().toISOString(),
      })
      limpiarFormulario()
      setMensajeError('')
      setMensajeExito('Contacto creado correctamente.')
    }
  }

  return (
    <div className="contacts-layout">
      <section className="panel">
        <h2 className="panel-title">
          {contactoEnEdicion ? 'Editar contacto' : 'Nuevo contacto'}
        </h2>

        <button
          type="button"
          className="btn btn-secondary"
          onClick={handleNuevoContacto}
        >
          Nuevo contacto
        </button>

        {mensajeExito && (
          <div className="mensaje-exito" role="status">
            {mensajeExito}
          </div>
        )}
        {mensajeError && (
          <div className="mensaje-error" role="alert">
            {mensajeError}
          </div>
        )}

        <form onSubmit={handleGuardar} noValidate>
          <div className="form-grid">
            <div className="field">
              <label htmlFor="contacto-nombre">Nombre *</label>
              <input
                id="contacto-nombre"
                type="text"
                value={nombre}
                onChange={(e) => setNombre(e.target.value)}
                placeholder="Nombre del contacto"
              />
            </div>
            <div className="field">
              <label htmlFor="contacto-correo">Correo *</label>
              <input
                id="contacto-correo"
                type="email"
                value={correo}
                onChange={(e) => setCorreo(e.target.value)}
                placeholder="correo@empresa.com"
              />
            </div>
            <div className="field">
              <label htmlFor="contacto-telefono">Teléfono</label>
              <input
                id="contacto-telefono"
                type="tel"
                value={telefono}
                onChange={(e) => setTelefono(e.target.value)}
                placeholder="Teléfono"
              />
            </div>
            <div className="field">
              <label htmlFor="contacto-empresa">Empresa *</label>
              <input
                id="contacto-empresa"
                type="text"
                value={empresa}
                onChange={(e) => setEmpresa(e.target.value)}
                placeholder="Empresa"
              />
            </div>
            <div className="field">
              <label htmlFor="contacto-canal">Canal de origen</label>
              <select
                id="contacto-canal"
                value={canalOrigen}
                onChange={(e) => setCanalOrigen(e.target.value as Canal)}
              >
                {CANALES.map((canal) => (
                  <option key={canal} value={canal}>
                    {canal}
                  </option>
                ))}
              </select>
            </div>
            <div className="field">
              <label htmlFor="contacto-etiquetas">
                Etiquetas (separadas por comas)
              </label>
              <input
                id="contacto-etiquetas"
                type="text"
                value={etiquetasTexto}
                onChange={(e) => setEtiquetasTexto(e.target.value)}
                placeholder="vip, prospecto, seguimiento"
              />
            </div>
            <div className="field">
              <label htmlFor="contacto-notas">Notas</label>
              <textarea
                id="contacto-notas"
                value={notas}
                onChange={(e) => setNotas(e.target.value)}
                placeholder="Notas adicionales"
                rows={3}
              />
            </div>
          </div>

          <button type="submit" className="btn btn-primary">
            {contactoEnEdicion ? 'Guardar cambios' : 'Crear contacto'}
          </button>
          {contactoEnEdicion && (
            <button
              type="button"
              className="btn btn-secondary"
              onClick={handleNuevoContacto}
            >
              Cancelar edición
            </button>
          )}
        </form>
      </section>

      <section className="panel">
        <h2 className="panel-title">Contactos</h2>

        <div className="form-grid">
          <div className="field">
            <label htmlFor="buscar-contactos">Buscar</label>
            <input
              id="buscar-contactos"
              type="search"
              value={busqueda}
              onChange={(e) => setBusqueda(e.target.value)}
              placeholder="Buscar por nombre, correo o empresa"
            />
          </div>
          <div className="field">
            <label htmlFor="filtro-canal">Canal de origen</label>
            <select
              id="filtro-canal"
              value={filtroCanal}
              onChange={(e) =>
                setFiltroCanal(e.target.value as Canal | 'Todos')
              }
            >
              <option value="Todos">Todos</option>
              {CANALES.map((canal) => (
                <option key={canal} value={canal}>
                  {canal}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="tabla-wrap">
          <table className="table">
            <thead>
              <tr>
                <th>Nombre</th>
                <th>Correo</th>
                <th>Teléfono</th>
                <th>Empresa</th>
                <th>Canal</th>
                <th>Etiquetas</th>
                <th>Fecha de registro</th>
                <th>Conversaciones</th>
                <th>Oportunidades</th>
                <th>Acciones</th>
              </tr>
            </thead>
            <tbody>
              {contactosFiltrados.length === 0 ? (
                <tr>
                  <td colSpan={10}>No se encontraron contactos.</td>
                </tr>
              ) : (
                contactosFiltrados.map((contacto) => (
                  <tr key={contacto.id}>
                    <td>{contacto.nombre}</td>
                    <td>{contacto.correo}</td>
                    <td>{contacto.telefono || '—'}</td>
                    <td>{contacto.empresa}</td>
                    <td>
                      <span className="badge">{contacto.canalOrigen}</span>
                    </td>
                    <td>
                      {contacto.etiquetas.length === 0
                        ? '—'
                        : contacto.etiquetas.map((etiqueta) => (
                            <span className="badge" key={etiqueta}>
                              {etiqueta}
                            </span>
                          ))}
                    </td>
                    <td>{formatearFecha(contacto.fechaRegistro)}</td>
                    <td>{conteosPorContacto.conversaciones.get(contacto.id) ?? 0}</td>
                    <td>{conteosPorContacto.oportunidades.get(contacto.id) ?? 0}</td>
                    <td>
                      <button
                        type="button"
                        className="btn btn-secondary btn-small"
                        onClick={() => setSeleccionadoId(contacto.id)}
                      >
                        Ver detalles
                      </button>{' '}
                      <button
                        type="button"
                        className="btn btn-secondary btn-small"
                        onClick={() => handleEditar(contacto)}
                      >
                        Editar
                      </button>{' '}
                      <button
                        type="button"
                        className="btn btn-danger btn-small"
                        onClick={() => handleEliminar(contacto)}
                      >
                        Eliminar
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>

      {contactoSeleccionado && (
        <section className="panel detalle-contacto">
          <h2 className="panel-title">
            Detalle de {contactoSeleccionado.nombre}
          </h2>
          <p>
            <strong>Correo:</strong> {contactoSeleccionado.correo}
          </p>
          <p>
            <strong>Teléfono:</strong> {contactoSeleccionado.telefono || '—'}
          </p>
          <p>
            <strong>Empresa:</strong> {contactoSeleccionado.empresa}
          </p>
          <p>
            <strong>Canal de origen:</strong>{' '}
            <span className="badge">{contactoSeleccionado.canalOrigen}</span>
          </p>
          <p>
            <strong>Fecha de registro:</strong>{' '}
            {formatearFecha(contactoSeleccionado.fechaRegistro)}
          </p>
          <p>
            <strong>Etiquetas:</strong>{' '}
            {contactoSeleccionado.etiquetas.length === 0
              ? '—'
              : contactoSeleccionado.etiquetas.map((etiqueta) => (
                  <span className="badge" key={etiqueta}>
                    {etiqueta}
                  </span>
                ))}
          </p>
          {contactoSeleccionado.notas && (
            <p>
              <strong>Notas:</strong> {contactoSeleccionado.notas}
            </p>
          )}

          <h3 className="panel-title">Conversaciones asociadas</h3>
          {conversacionesSeleccionado.length === 0 ? (
            <p>No tiene conversaciones asociadas.</p>
          ) : (
            <div className="tabla-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th>Canal</th>
                    <th>Estado</th>
                    <th>Prioridad</th>
                    <th>Fecha último mensaje</th>
                    <th>Mensajes</th>
                  </tr>
                </thead>
                <tbody>
                  {conversacionesSeleccionado.map((conv) => (
                    <tr key={conv.id}>
                      <td>
                        <span className="badge">{conv.canal}</span>
                      </td>
                      <td>
                        <span className="badge">{conv.estado}</span>
                      </td>
                      <td>
                        <span className="badge">{conv.prioridad}</span>
                      </td>
                      <td>{formatearFecha(conv.fechaUltimoMensaje)}</td>
                      <td>{conv.mensajes.length}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          <h3 className="panel-title">Oportunidades asociadas</h3>
          {oportunidadesSeleccionado.length === 0 ? (
            <p>No tiene oportunidades asociadas.</p>
          ) : (
            <div className="tabla-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th>Nombre</th>
                    <th>Etapa</th>
                    <th>Valor</th>
                    <th>Fecha de creación</th>
                  </tr>
                </thead>
                <tbody>
                  {oportunidadesSeleccionado.map((op) => (
                    <tr key={op.id}>
                      <td>{op.nombre}</td>
                      <td>
                        <span className="badge">{op.etapa}</span>
                      </td>
                      <td>{formatearMoneda(op.valor)}</td>
                      <td>{formatearFecha(op.fechaCreacion)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}
    </div>
  )
}
