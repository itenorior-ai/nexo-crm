import { useEffect, useMemo, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import type { SupabaseClient } from '@supabase/supabase-js'
import { obtenerSupabase } from '../services/supabase'
import type { CRMData } from '../types'
import './Tasks.css'

export interface Tarea {
  id: string
  titulo: string
  descripcion: string
  contactoId: string | null
  oportunidadId: string | null
  empresaNombre: string
  prioridad: 'Baja' | 'Media' | 'Alta'
  vencimiento: string | null
  completada: boolean
}

/** Fila tal como vive en PostgreSQL (snake_case). */
interface TareaRow {
  id: string
  titulo: string
  descripcion: string | null
  contacto_id: string | null
  oportunidad_id: string | null
  empresa_nombre: string | null
  prioridad: string | null
  vencimiento: string | null
  completada: boolean | null
  creada_en?: string | null
}

type Filtro = 'Todas' | 'Pendientes' | 'Completadas' | 'Vencidas'

const CLAVE_LOCAL = 'nexo-tareas-v1'
const PRIORIDADES: Tarea['prioridad'][] = ['Baja', 'Media', 'Alta']
const FILTROS: Filtro[] = ['Todas', 'Pendientes', 'Completadas', 'Vencidas']

function generarId(): string {
  try {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
      return crypto.randomUUID()
    }
  } catch {
    // Fallback debajo
  }
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}-${Math.random()
    .toString(36)
    .slice(2, 10)}`
}

function comoTexto(valor: unknown): string {
  if (typeof valor === 'string') return valor
  if (valor === null || valor === undefined) return ''
  return String(valor)
}

function comoTextoNullable(valor: unknown): string | null {
  const texto = comoTexto(valor).trim()
  return texto ? texto : null
}

function comoPrioridad(valor: unknown): Tarea['prioridad'] {
  return PRIORIDADES.includes(valor as Tarea['prioridad'])
    ? (valor as Tarea['prioridad'])
    : 'Media'
}

function filaATarea(fila: TareaRow): Tarea {
  return {
    id: comoTexto(fila.id),
    titulo: comoTexto(fila.titulo),
    descripcion: comoTexto(fila.descripcion),
    contactoId: comoTextoNullable(fila.contacto_id),
    oportunidadId: comoTextoNullable(fila.oportunidad_id),
    empresaNombre: comoTexto(fila.empresa_nombre),
    prioridad: comoPrioridad(fila.prioridad),
    // La columna date llega como 'AAAA-MM-DD'; por si viniera ISO, se recorta.
    vencimiento: comoTextoNullable(fila.vencimiento)?.slice(0, 10) ?? null,
    completada: Boolean(fila.completada),
  }
}

function tareaAFila(tarea: Tarea): Omit<TareaRow, 'creada_en'> {
  return {
    id: tarea.id,
    titulo: tarea.titulo,
    descripcion: tarea.descripcion,
    contacto_id: tarea.contactoId,
    oportunidad_id: tarea.oportunidadId,
    empresa_nombre: tarea.empresaNombre,
    prioridad: tarea.prioridad,
    vencimiento: tarea.vencimiento,
    completada: tarea.completada,
  }
}

function tareaDesdeLocal(valor: unknown): Tarea | null {
  if (typeof valor !== 'object' || valor === null) return null
  const registro = valor as Record<string, unknown>
  const titulo = comoTexto(registro.titulo).trim()
  if (!titulo) return null
  return {
    id: comoTexto(registro.id) || generarId(),
    titulo,
    descripcion: comoTexto(registro.descripcion),
    // Acepta tanto el formato local (camelCase) como el de la BD (snake_case).
    contactoId: comoTextoNullable(registro.contactoId ?? registro.contacto_id),
    oportunidadId: comoTextoNullable(registro.oportunidadId ?? registro.oportunidad_id),
    empresaNombre: comoTexto(registro.empresaNombre ?? registro.empresa_nombre),
    prioridad: comoPrioridad(registro.prioridad),
    vencimiento: comoTextoNullable(registro.vencimiento)?.slice(0, 10) ?? null,
    completada: Boolean(registro.completada),
  }
}

function cargarLocales(): Tarea[] {
  try {
    const raw = localStorage.getItem(CLAVE_LOCAL)
    if (!raw) return []
    const parsed: unknown = JSON.parse(raw)
    if (!Array.isArray(parsed)) return []
    return parsed
      .map(tareaDesdeLocal)
      .filter((tarea): tarea is Tarea => tarea !== null)
  } catch {
    return []
  }
}

function guardarLocales(lista: Tarea[]): boolean {
  try {
    localStorage.setItem(CLAVE_LOCAL, JSON.stringify(lista))
    return true
  } catch {
    return false
  }
}

/** Fecha de hoy en horario local como 'AAAA-MM-DD' (comparable lexicográficamente). */
function hoyLocal(): string {
  const ahora = new Date()
  const mes = String(ahora.getMonth() + 1).padStart(2, '0')
  const dia = String(ahora.getDate()).padStart(2, '0')
  return `${ahora.getFullYear()}-${mes}-${dia}`
}

function esVencida(tarea: Tarea, hoy: string): boolean {
  return (
    !tarea.completada &&
    tarea.vencimiento !== null &&
    tarea.vencimiento.slice(0, 10) < hoy
  )
}

function formatearVencimiento(vencimiento: string | null): string {
  if (!vencimiento) return 'Sin fecha'
  const fecha = new Date(`${vencimiento.slice(0, 10)}T00:00:00`)
  if (Number.isNaN(fecha.getTime())) return vencimiento
  return new Intl.DateTimeFormat('es-MX', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  }).format(fecha)
}

/** No completadas primero por vencimiento asc (sin fecha al final); luego completadas. */
function compararTareas(a: Tarea, b: Tarea): number {
  if (a.completada !== b.completada) return a.completada ? 1 : -1
  if (a.vencimiento && b.vencimiento) {
    const porFecha = a.vencimiento.localeCompare(b.vencimiento)
    if (porFecha !== 0) return porFecha
  } else if (a.vencimiento) {
    return -1
  } else if (b.vencimiento) {
    return 1
  }
  return a.titulo.localeCompare(b.titulo, 'es')
}

export default function Tasks({ datos }: { datos: CRMData }) {
  const [tareas, setTareas] = useState<Tarea[]>([])
  const [cargando, setCargando] = useState(true)
  const [origen, setOrigen] = useState<'supabase' | 'local'>('local')
  const [errorCarga, setErrorCarga] = useState('')
  const [mensajeExito, setMensajeExito] = useState('')
  const [mensajeError, setMensajeError] = useState('')
  const [guardando, setGuardando] = useState(false)

  const [filtro, setFiltro] = useState<Filtro>('Todas')

  const [titulo, setTitulo] = useState('')
  const [descripcion, setDescripcion] = useState('')
  const [contactoId, setContactoId] = useState('')
  const [oportunidadId, setOportunidadId] = useState('')
  const [empresaNombre, setEmpresaNombre] = useState('')
  const [prioridad, setPrioridad] = useState<Tarea['prioridad']>('Media')
  const [vencimiento, setVencimiento] = useState('')
  const [enEdicion, setEnEdicion] = useState<Tarea | null>(null)

  const formularioRef = useRef<HTMLFormElement>(null)
  const tituloRef = useRef<HTMLInputElement>(null)

  // Carga inicial: Supabase si está configurado; si falla, localStorage.
  useEffect(() => {
    let cancelado = false

    async function cargar() {
      const supabase = obtenerSupabase()
      if (supabase) {
        const { data, error } = await supabase
          .from('tareas')
          .select('*')
          .order('completada', { ascending: true })
          .order('vencimiento', { ascending: true, nullsFirst: false })
        if (cancelado) return
        if (error) {
          setErrorCarga(
            `No se pudieron cargar las tareas desde Supabase (${error.message}). Se muestran los datos guardados en este navegador.`,
          )
          setOrigen('local')
          setTareas(cargarLocales())
        } else {
          setOrigen('supabase')
          setTareas(((data ?? []) as unknown as TareaRow[]).map(filaATarea))
          setErrorCarga('')
        }
      } else {
        setOrigen('local')
        setTareas(cargarLocales())
      }
      if (!cancelado) setCargando(false)
    }

    void cargar()
    return () => {
      cancelado = true
    }
  }, [])

  /**
   * Persiste la nueva lista: en Supabase cuando ese es el origen, o en
   * localStorage. Si Supabase falla, avisa y cae al almacenamiento local.
   * Devuelve true si el cambio quedó aplicado.
   */
  async function persistir(
    nuevaLista: Tarea[],
    operacion: ((sb: SupabaseClient) => PromiseLike<{ error: { message: string } | null }>) | null,
    textoExito: string,
  ): Promise<boolean> {
    setGuardando(true)
    try {
      const sb = origen === 'supabase' ? obtenerSupabase() : null
      if (sb && operacion) {
        const { error } = await operacion(sb)
        if (error) {
          setOrigen('local')
          setTareas(nuevaLista)
          const guardada = guardarLocales(nuevaLista)
          setMensajeExito('')
          setMensajeError(
            guardada
              ? `No se pudo guardar en Supabase: ${error.message}. El cambio se guardó localmente en este navegador.`
              : `No se pudo guardar en Supabase: ${error.message}. Tampoco se pudo guardar localmente.`,
          )
          return guardada
        }
        setTareas(nuevaLista)
        setMensajeExito(textoExito)
        setMensajeError('')
        return true
      }

      if (origen === 'supabase') setOrigen('local')
      setTareas(nuevaLista)
      if (!guardarLocales(nuevaLista)) {
        setMensajeExito('')
        setMensajeError(
          'El cambio se muestra en pantalla, pero no se pudo guardar en este navegador.',
        )
        return false
      }
      setMensajeExito(textoExito)
      setMensajeError('')
      return true
    } finally {
      setGuardando(false)
    }
  }

  function limpiarFormulario() {
    setTitulo('')
    setDescripcion('')
    setContactoId('')
    setOportunidadId('')
    setEmpresaNombre('')
    setPrioridad('Media')
    setVencimiento('')
    setEnEdicion(null)
  }

  function handleNueva() {
    limpiarFormulario()
    setMensajeExito('')
    setMensajeError('')
  }

  function irAlFormularioConFoco() {
    formularioRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
    window.setTimeout(() => tituloRef.current?.focus(), 350)
  }

  function iniciarEdicion(tarea: Tarea) {
    setEnEdicion(tarea)
    setTitulo(tarea.titulo)
    setDescripcion(tarea.descripcion)
    setContactoId(tarea.contactoId ?? '')
    setOportunidadId(tarea.oportunidadId ?? '')
    setEmpresaNombre(tarea.empresaNombre)
    setPrioridad(tarea.prioridad)
    setVencimiento(tarea.vencimiento ?? '')
    setMensajeExito('')
    setMensajeError('')
    irAlFormularioConFoco()
  }

  async function handleGuardar(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()

    const tituloValido = titulo.trim()
    if (!tituloValido) {
      setMensajeError('El título de la tarea es obligatorio.')
      setMensajeExito('')
      return
    }

    const tareaDatos: Tarea = {
      id: enEdicion?.id ?? generarId(),
      titulo: tituloValido,
      descripcion: descripcion.trim(),
      contactoId: contactoId || null,
      oportunidadId: oportunidadId || null,
      empresaNombre: empresaNombre.trim(),
      prioridad,
      vencimiento: vencimiento || null,
      completada: enEdicion?.completada ?? false,
    }

    const nuevaLista = enEdicion
      ? tareas.map((t) => (t.id === tareaDatos.id ? tareaDatos : t))
      : [...tareas, tareaDatos]

    const { id: _id, ...filaSinId } = tareaAFila(tareaDatos)
    const operacion = enEdicion
      ? (sb: SupabaseClient) =>
          sb.from('tareas').update(filaSinId).eq('id', tareaDatos.id)
      : (sb: SupabaseClient) => sb.from('tareas').insert(tareaAFila(tareaDatos))

    const aplicado = await persistir(
      nuevaLista,
      operacion,
      enEdicion ? 'Tarea actualizada correctamente.' : 'Tarea creada correctamente.',
    )
    if (aplicado) limpiarFormulario()
  }

  async function handleAlternarCompletada(tarea: Tarea) {
    const actualizada: Tarea = { ...tarea, completada: !tarea.completada }
    const nuevaLista = tareas.map((t) => (t.id === tarea.id ? actualizada : t))
    await persistir(
      nuevaLista,
      (sb) =>
        sb
          .from('tareas')
          .update({ completada: actualizada.completada })
          .eq('id', tarea.id),
      actualizada.completada
        ? 'Tarea marcada como completada.'
        : 'Tarea marcada como pendiente.',
    )
    if (enEdicion?.id === tarea.id) {
      setEnEdicion({ ...enEdicion, completada: actualizada.completada })
    }
  }

  async function handleEliminar(tarea: Tarea) {
    const confirmado = confirm(
      `¿Seguro que deseas eliminar la tarea «${tarea.titulo}»? Esta acción no se puede deshacer.`,
    )
    if (!confirmado) return

    const nuevaLista = tareas.filter((t) => t.id !== tarea.id)
    const aplicado = await persistir(
      nuevaLista,
      (sb) => sb.from('tareas').delete().eq('id', tarea.id),
      'Tarea eliminada correctamente.',
    )
    if (aplicado && enEdicion?.id === tarea.id) limpiarFormulario()
  }

  const hoy = hoyLocal()

  const contactoPorId = useMemo(
    () => new Map(datos.contactos.map((c) => [c.id, c])),
    [datos.contactos],
  )
  const oportunidadPorId = useMemo(
    () => new Map(datos.oportunidades.map((o) => [o.id, o])),
    [datos.oportunidades],
  )

  const empresasSugeridas = useMemo(() => {
    const vistas = new Map<string, string>()
    for (const contacto of datos.contactos) {
      const nombreEmpresa = contacto.empresa.trim()
      if (!nombreEmpresa) continue
      const clave = nombreEmpresa.toLowerCase()
      if (!vistas.has(clave)) vistas.set(clave, nombreEmpresa)
    }
    return [...vistas.values()].sort((a, b) => a.localeCompare(b, 'es'))
  }, [datos.contactos])

  const conteos = useMemo(
    () => ({
      Todas: tareas.length,
      Pendientes: tareas.filter((t) => !t.completada).length,
      Completadas: tareas.filter((t) => t.completada).length,
      Vencidas: tareas.filter((t) => esVencida(t, hoy)).length,
    }),
    [tareas, hoy],
  )

  const tareasFiltradas = useMemo(() => {
    const filtradas = tareas.filter((tarea) => {
      if (filtro === 'Pendientes') return !tarea.completada
      if (filtro === 'Completadas') return tarea.completada
      if (filtro === 'Vencidas') return esVencida(tarea, hoy)
      return true
    })
    return [...filtradas].sort(compararTareas)
  }, [tareas, filtro, hoy])

  function mensajeVacio(): string {
    if (tareas.length === 0) {
      return 'Todavía no hay tareas. Crea tu primera tarea con el formulario.'
    }
    if (filtro === 'Pendientes') return 'No tienes tareas pendientes.'
    if (filtro === 'Completadas') return 'Todavía no hay tareas completadas.'
    if (filtro === 'Vencidas') return 'No hay tareas vencidas.'
    return 'No hay tareas para mostrar.'
  }

  return (
    <div className="tsk-wrap">
      <section className="panel">
        <div className="tsk-encabezado">
          <h2 className="panel-title tsk-titulo-seccion">
            {enEdicion ? 'Editar tarea' : 'Nueva tarea'}
          </h2>
          {!cargando && (
            <span className="tsk-origen">
              {origen === 'supabase'
                ? 'Datos guardados en Supabase'
                : 'Datos guardados en este navegador'}
            </span>
          )}
        </div>

        <button type="button" className="btn btn-secondary" onClick={handleNueva}>
          Nueva tarea
        </button>

        {errorCarga && (
          <p className="mensaje-error" role="alert">
            {errorCarga}
          </p>
        )}
        {mensajeExito && (
          <p className="mensaje-exito" role="status">
            {mensajeExito}
          </p>
        )}
        {mensajeError && (
          <p className="mensaje-error" role="alert">
            {mensajeError}
          </p>
        )}

        <form ref={formularioRef} onSubmit={handleGuardar} noValidate>
          <div className="form-grid">
            <div className="field tsk-campo-ancho">
              <label htmlFor="tsk-titulo">Título *</label>
              <input
                ref={tituloRef}
                id="tsk-titulo"
                type="text"
                value={titulo}
                onChange={(e) => setTitulo(e.target.value)}
                placeholder="Título de la tarea"
              />
            </div>
            <div className="field tsk-campo-ancho">
              <label htmlFor="tsk-descripcion">Descripción</label>
              <textarea
                id="tsk-descripcion"
                value={descripcion}
                onChange={(e) => setDescripcion(e.target.value)}
                placeholder="Descripción de la tarea"
                rows={3}
              />
            </div>
            <div className="field">
              <label htmlFor="tsk-contacto">Contacto</label>
              <select
                id="tsk-contacto"
                value={contactoId}
                onChange={(e) => setContactoId(e.target.value)}
              >
                <option value="">Sin contacto</option>
                {datos.contactos.map((contacto) => (
                  <option key={contacto.id} value={contacto.id}>
                    {contacto.nombre}
                  </option>
                ))}
              </select>
            </div>
            <div className="field">
              <label htmlFor="tsk-oportunidad">Oportunidad</label>
              <select
                id="tsk-oportunidad"
                value={oportunidadId}
                onChange={(e) => setOportunidadId(e.target.value)}
              >
                <option value="">Sin oportunidad</option>
                {datos.oportunidades.map((oportunidad) => (
                  <option key={oportunidad.id} value={oportunidad.id}>
                    {oportunidad.nombre}
                  </option>
                ))}
              </select>
            </div>
            <div className="field">
              <label htmlFor="tsk-empresa">Empresa</label>
              <input
                id="tsk-empresa"
                type="text"
                value={empresaNombre}
                onChange={(e) => setEmpresaNombre(e.target.value)}
                placeholder="Nombre de la empresa"
                list="tsk-empresas-sugeridas"
              />
              <datalist id="tsk-empresas-sugeridas">
                {empresasSugeridas.map((empresa) => (
                  <option key={empresa} value={empresa} />
                ))}
              </datalist>
            </div>
            <div className="field">
              <label htmlFor="tsk-prioridad">Prioridad</label>
              <select
                id="tsk-prioridad"
                value={prioridad}
                onChange={(e) => setPrioridad(e.target.value as Tarea['prioridad'])}
              >
                {PRIORIDADES.map((opcion) => (
                  <option key={opcion} value={opcion}>
                    {opcion}
                  </option>
                ))}
              </select>
            </div>
            <div className="field">
              <label htmlFor="tsk-vencimiento">Vencimiento</label>
              <input
                id="tsk-vencimiento"
                type="date"
                value={vencimiento}
                onChange={(e) => setVencimiento(e.target.value)}
              />
            </div>
          </div>

          <div className="tsk-form-acciones">
            <button type="submit" className="btn btn-primary" disabled={guardando}>
              {guardando
                ? 'Guardando…'
                : enEdicion
                  ? 'Guardar cambios'
                  : 'Crear tarea'}
            </button>
            {enEdicion && (
              <button
                type="button"
                className="btn btn-secondary"
                onClick={handleNueva}
                disabled={guardando}
              >
                Cancelar edición
              </button>
            )}
          </div>
        </form>
      </section>

      <section className="panel">
        <h2 className="panel-title">Tareas</h2>

        <div className="tsk-filtros" role="group" aria-label="Filtrar tareas">
          {FILTROS.map((opcion) => (
            <button
              key={opcion}
              type="button"
              className={`btn btn-small tsk-filtro${filtro === opcion ? ' tsk-filtro-activo' : ''}`}
              aria-pressed={filtro === opcion}
              onClick={() => setFiltro(opcion)}
            >
              {opcion}{' '}
              <span className="tsk-filtro-conteo">{conteos[opcion]}</span>
            </button>
          ))}
        </div>

        {cargando ? (
          <p className="tsk-vacio">Cargando tareas…</p>
        ) : tareasFiltradas.length === 0 ? (
          <p className="tsk-vacio">{mensajeVacio()}</p>
        ) : (
          <div className="tabla-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>
                    <span className="tsk-solo-lectura">Completada</span>
                  </th>
                  <th>Tarea</th>
                  <th>Contacto</th>
                  <th>Empresa</th>
                  <th>Oportunidad</th>
                  <th>Prioridad</th>
                  <th>Vencimiento</th>
                  <th>Acciones</th>
                </tr>
              </thead>
              <tbody>
                {tareasFiltradas.map((tarea) => {
                  const contacto = tarea.contactoId
                    ? contactoPorId.get(tarea.contactoId)
                    : undefined
                  const oportunidad = tarea.oportunidadId
                    ? oportunidadPorId.get(tarea.oportunidadId)
                    : undefined
                  const vencida = esVencida(tarea, hoy)
                  return (
                    <tr key={tarea.id}>
                      <td>
                        <input
                          type="checkbox"
                          className="tsk-check"
                          checked={tarea.completada}
                          disabled={guardando}
                          aria-label={
                            tarea.completada
                              ? `Marcar «${tarea.titulo}» como pendiente`
                              : `Marcar «${tarea.titulo}» como completada`
                          }
                          onChange={() => handleAlternarCompletada(tarea)}
                        />
                      </td>
                      <td>
                        <strong
                          className={
                            tarea.completada ? 'tsk-titulo-completado' : 'tsk-titulo'
                          }
                        >
                          {tarea.titulo}
                        </strong>
                        {tarea.descripcion && (
                          <div className="tsk-descripcion">{tarea.descripcion}</div>
                        )}
                        <div className="tsk-badges">
                          {vencida && (
                            <span className="badge tsk-badge-vencida">Vencida</span>
                          )}
                          {tarea.completada && (
                            <span className="badge tsk-badge-completada">Completada</span>
                          )}
                        </div>
                      </td>
                      <td>{contacto ? contacto.nombre : '—'}</td>
                      <td>{tarea.empresaNombre || '—'}</td>
                      <td>{oportunidad ? oportunidad.nombre : '—'}</td>
                      <td>
                        <span
                          className={`badge badge-${tarea.prioridad.toLowerCase()}`}
                        >
                          {tarea.prioridad}
                        </span>
                      </td>
                      <td
                        className={vencida ? 'tsk-vencimiento-vencido' : undefined}
                      >
                        {formatearVencimiento(tarea.vencimiento)}
                      </td>
                      <td>
                        <div className="tsk-acciones">
                          <button
                            type="button"
                            className="btn btn-secondary btn-small"
                            onClick={() => iniciarEdicion(tarea)}
                            disabled={guardando}
                          >
                            Editar
                          </button>
                          <button
                            type="button"
                            className="btn btn-danger btn-small"
                            onClick={() => handleEliminar(tarea)}
                            disabled={guardando}
                          >
                            Eliminar
                          </button>
                        </div>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  )
}
