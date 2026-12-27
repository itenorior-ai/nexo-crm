import { useEffect, useMemo, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import type { SupabaseClient } from '@supabase/supabase-js'
import { obtenerSupabase } from '../services/supabase'
import type { CRMData } from '../types'
import './Companies.css'

export interface Empresa {
  id: string
  nombre: string
  industria: string
  sitioWeb: string
  telefono: string
  correo: string
  notas: string
}

/** Fila tal como vive en PostgreSQL (snake_case). */
interface EmpresaRow {
  id: string
  nombre: string
  industria: string | null
  sitio_web: string | null
  telefono: string | null
  correo: string | null
  notas: string | null
  creada_en?: string | null
}

const CLAVE_LOCAL = 'nexo-empresas-v1'
const CORREO_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

function normalizar(texto: string): string {
  return texto.trim().toLowerCase()
}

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

function filaAEmpresa(fila: EmpresaRow): Empresa {
  return {
    id: comoTexto(fila.id),
    nombre: comoTexto(fila.nombre),
    industria: comoTexto(fila.industria),
    sitioWeb: comoTexto(fila.sitio_web),
    telefono: comoTexto(fila.telefono),
    correo: comoTexto(fila.correo),
    notas: comoTexto(fila.notas),
  }
}

function empresaAFila(empresa: Empresa): Omit<EmpresaRow, 'creada_en'> {
  return {
    id: empresa.id,
    nombre: empresa.nombre,
    industria: empresa.industria,
    sitio_web: empresa.sitioWeb,
    telefono: empresa.telefono,
    correo: empresa.correo,
    notas: empresa.notas,
  }
}

function empresaDesdeLocal(valor: unknown): Empresa | null {
  if (typeof valor !== 'object' || valor === null) return null
  const registro = valor as Record<string, unknown>
  const nombre = comoTexto(registro.nombre).trim()
  if (!nombre) return null
  return {
    id: comoTexto(registro.id) || generarId(),
    nombre,
    industria: comoTexto(registro.industria),
    // Acepta tanto el formato local (camelCase) como el de la BD (snake_case).
    sitioWeb: comoTexto(registro.sitioWeb ?? registro.sitio_web),
    telefono: comoTexto(registro.telefono),
    correo: comoTexto(registro.correo),
    notas: comoTexto(registro.notas),
  }
}

function cargarLocales(): Empresa[] {
  try {
    const raw = localStorage.getItem(CLAVE_LOCAL)
    if (!raw) return []
    const parsed: unknown = JSON.parse(raw)
    if (!Array.isArray(parsed)) return []
    return parsed
      .map(empresaDesdeLocal)
      .filter((empresa): empresa is Empresa => empresa !== null)
      .sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'))
  } catch {
    return []
  }
}

function guardarLocales(lista: Empresa[]): boolean {
  try {
    localStorage.setItem(CLAVE_LOCAL, JSON.stringify(lista))
    return true
  } catch {
    return false
  }
}

function formatearMoneda(valor: number): string {
  return new Intl.NumberFormat('es-MX', {
    style: 'currency',
    currency: 'MXN',
  }).format(valor)
}

function urlDelSitio(sitioWeb: string): string {
  const limpio = sitioWeb.trim()
  if (!limpio) return ''
  return /^https?:\/\//i.test(limpio) ? limpio : `https://${limpio}`
}

export default function Companies({ datos }: { datos: CRMData }) {
  const [empresas, setEmpresas] = useState<Empresa[]>([])
  const [cargando, setCargando] = useState(true)
  const [origen, setOrigen] = useState<'supabase' | 'local'>('local')
  const [errorCarga, setErrorCarga] = useState('')
  const [mensajeExito, setMensajeExito] = useState('')
  const [mensajeError, setMensajeError] = useState('')
  const [guardando, setGuardando] = useState(false)

  const [busqueda, setBusqueda] = useState('')

  const [nombre, setNombre] = useState('')
  const [industria, setIndustria] = useState('')
  const [sitioWeb, setSitioWeb] = useState('')
  const [telefono, setTelefono] = useState('')
  const [correo, setCorreo] = useState('')
  const [notas, setNotas] = useState('')
  const [enEdicion, setEnEdicion] = useState<Empresa | null>(null)

  const formularioRef = useRef<HTMLFormElement>(null)
  const nombreRef = useRef<HTMLInputElement>(null)

  // Carga inicial: Supabase si está configurado; si falla, localStorage.
  useEffect(() => {
    let cancelado = false

    async function cargar() {
      const supabase = obtenerSupabase()
      if (supabase) {
        const { data, error } = await supabase
          .from('empresas')
          .select('*')
          .order('nombre', { ascending: true })
        if (cancelado) return
        if (error) {
          setErrorCarga(
            `No se pudieron cargar las empresas desde Supabase (${error.message}). Se muestran los datos guardados en este navegador.`,
          )
          setOrigen('local')
          setEmpresas(cargarLocales())
        } else {
          setOrigen('supabase')
          setEmpresas(
            ((data ?? []) as unknown as EmpresaRow[]).map(filaAEmpresa),
          )
          setErrorCarga('')
        }
      } else {
        setOrigen('local')
        setEmpresas(cargarLocales())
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
    nuevaLista: Empresa[],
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
          setEmpresas(nuevaLista)
          const guardada = guardarLocales(nuevaLista)
          setMensajeExito('')
          setMensajeError(
            guardada
              ? `No se pudo guardar en Supabase: ${error.message}. El cambio se guardó localmente en este navegador.`
              : `No se pudo guardar en Supabase: ${error.message}. Tampoco se pudo guardar localmente.`,
          )
          return guardada
        }
        setEmpresas(nuevaLista)
        setMensajeExito(textoExito)
        setMensajeError('')
        return true
      }

      if (origen === 'supabase') setOrigen('local')
      setEmpresas(nuevaLista)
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
    setNombre('')
    setIndustria('')
    setSitioWeb('')
    setTelefono('')
    setCorreo('')
    setNotas('')
    setEnEdicion(null)
  }

  function handleNueva() {
    limpiarFormulario()
    setMensajeExito('')
    setMensajeError('')
  }

  function irAlFormularioConFoco() {
    formularioRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
    window.setTimeout(() => nombreRef.current?.focus(), 350)
  }

  function iniciarEdicion(empresa: Empresa) {
    setEnEdicion(empresa)
    setNombre(empresa.nombre)
    setIndustria(empresa.industria)
    setSitioWeb(empresa.sitioWeb)
    setTelefono(empresa.telefono)
    setCorreo(empresa.correo)
    setNotas(empresa.notas)
    setMensajeExito('')
    setMensajeError('')
    irAlFormularioConFoco()
  }

  /** Precarga el nombre de una empresa de contactos que aún no tiene ficha. */
  function handleCrearFicha(nombreEmpresa: string) {
    limpiarFormulario()
    setNombre(nombreEmpresa.trim())
    setMensajeExito('')
    setMensajeError('')
    irAlFormularioConFoco()
  }

  async function handleGuardar(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()

    const nombreValido = nombre.trim()
    if (!nombreValido) {
      setMensajeError('El nombre de la empresa es obligatorio.')
      setMensajeExito('')
      return
    }

    const correoValido = correo.trim()
    if (correoValido && !CORREO_REGEX.test(correoValido)) {
      setMensajeError('Ingresa un correo electrónico válido.')
      setMensajeExito('')
      return
    }

    const nombreDuplicado = empresas.some(
      (empresa) =>
        empresa.id !== enEdicion?.id &&
        normalizar(empresa.nombre) === normalizar(nombreValido),
    )
    if (nombreDuplicado) {
      setMensajeError('Ya existe una empresa con este nombre.')
      setMensajeExito('')
      return
    }

    const empresaDatos: Empresa = {
      id: enEdicion?.id ?? generarId(),
      nombre: nombreValido,
      industria: industria.trim(),
      sitioWeb: sitioWeb.trim(),
      telefono: telefono.trim(),
      correo: correoValido,
      notas: notas.trim(),
    }

    const nuevaLista = enEdicion
      ? empresas.map((empresa) => (empresa.id === empresaDatos.id ? empresaDatos : empresa))
      : [...empresas, empresaDatos].sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'))

    const operacion = enEdicion
      ? (sb: SupabaseClient) =>
          sb.from('empresas').update(empresaAFila(empresaDatos)).eq('id', empresaDatos.id)
      : (sb: SupabaseClient) => sb.from('empresas').insert(empresaAFila(empresaDatos))

    const aplicado = await persistir(
      nuevaLista,
      operacion,
      enEdicion ? 'Empresa actualizada correctamente.' : 'Empresa creada correctamente.',
    )
    if (aplicado) limpiarFormulario()
  }

  async function handleEliminar(empresa: Empresa) {
    const confirmado = confirm(
      `¿Seguro que deseas eliminar la empresa «${empresa.nombre}»? Esta acción no se puede deshacer.`,
    )
    if (!confirmado) return

    const nuevaLista = empresas.filter((e) => e.id !== empresa.id)
    const aplicado = await persistir(
      nuevaLista,
      (sb) => sb.from('empresas').delete().eq('id', empresa.id),
      'Empresa eliminada correctamente.',
    )
    if (aplicado && enEdicion?.id === empresa.id) limpiarFormulario()
  }

  const empresasFiltradas = useMemo(() => {
    const termino = busqueda.trim().toLowerCase()
    if (!termino) return empresas
    return empresas.filter(
      (empresa) =>
        empresa.nombre.toLowerCase().includes(termino) ||
        empresa.industria.toLowerCase().includes(termino),
    )
  }, [empresas, busqueda])

  /** Conteos de una empresa calculados desde los contactos y oportunidades del CRM. */
  function obtenerInfo(empresa: Empresa) {
    const contactos = datos.contactos.filter(
      (contacto) => normalizar(contacto.empresa) === normalizar(empresa.nombre),
    )
    const idsContactos = new Set(contactos.map((c) => c.id))
    const oportunidades = datos.oportunidades.filter((o) => idsContactos.has(o.contactoId))
    const valor = oportunidades.reduce((total, o) => total + o.valor, 0)
    return { contactos, oportunidades, valor }
  }

  /** Empresas que aparecen en los contactos pero todavía no tienen ficha. */
  const empresasSinFicha = useMemo(() => {
    const nombresConFicha = new Set(empresas.map((e) => normalizar(e.nombre)))
    const sinFicha = new Map<string, string>()
    for (const contacto of datos.contactos) {
      const clave = normalizar(contacto.empresa)
      if (!clave) continue
      if (nombresConFicha.has(clave)) continue
      if (!sinFicha.has(clave)) sinFicha.set(clave, contacto.empresa.trim())
    }
    return [...sinFicha.values()].sort((a, b) => a.localeCompare(b, 'es'))
  }, [datos.contactos, empresas])

  return (
    <div className="emp-wrap">
      <section className="panel">
        <div className="emp-encabezado">
          <h2 className="panel-title emp-titulo">
            {enEdicion ? 'Editar empresa' : 'Nueva empresa'}
          </h2>
          {!cargando && (
            <span className="emp-origen">
              {origen === 'supabase'
                ? 'Datos guardados en Supabase'
                : 'Datos guardados en este navegador'}
            </span>
          )}
        </div>

        <button type="button" className="btn btn-secondary" onClick={handleNueva}>
          Nueva empresa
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
            <div className="field">
              <label htmlFor="emp-nombre">Nombre *</label>
              <input
                ref={nombreRef}
                id="emp-nombre"
                type="text"
                value={nombre}
                onChange={(e) => setNombre(e.target.value)}
                placeholder="Nombre de la empresa"
              />
            </div>
            <div className="field">
              <label htmlFor="emp-industria">Industria</label>
              <input
                id="emp-industria"
                type="text"
                value={industria}
                onChange={(e) => setIndustria(e.target.value)}
                placeholder="Ej. Tecnología, Comercio…"
              />
            </div>
            <div className="field">
              <label htmlFor="emp-sitio">Sitio web</label>
              <input
                id="emp-sitio"
                type="text"
                value={sitioWeb}
                onChange={(e) => setSitioWeb(e.target.value)}
                placeholder="https://empresa.com"
              />
            </div>
            <div className="field">
              <label htmlFor="emp-telefono">Teléfono</label>
              <input
                id="emp-telefono"
                type="tel"
                value={telefono}
                onChange={(e) => setTelefono(e.target.value)}
                placeholder="Teléfono"
              />
            </div>
            <div className="field">
              <label htmlFor="emp-correo">Correo</label>
              <input
                id="emp-correo"
                type="email"
                value={correo}
                onChange={(e) => setCorreo(e.target.value)}
                placeholder="contacto@empresa.com"
              />
            </div>
            <div className="field">
              <label htmlFor="emp-notas">Notas</label>
              <textarea
                id="emp-notas"
                value={notas}
                onChange={(e) => setNotas(e.target.value)}
                placeholder="Notas adicionales"
                rows={3}
              />
            </div>
          </div>

          <div className="emp-form-acciones">
            <button type="submit" className="btn btn-primary" disabled={guardando}>
              {guardando
                ? 'Guardando…'
                : enEdicion
                  ? 'Guardar cambios'
                  : 'Crear empresa'}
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

      {empresasSinFicha.length > 0 && (
        <section className="panel emp-aviso" aria-labelledby="emp-sin-ficha-titulo">
          <h2 className="panel-title" id="emp-sin-ficha-titulo">
            Empresas de tus contactos sin ficha
          </h2>
          <p className="emp-aviso-texto">
            Estos nombres aparecen en tus contactos, pero todavía no tienen una ficha de
            empresa. Crea la ficha para agregar industria, sitio web y datos de contacto.
          </p>
          <ul className="emp-sin-ficha">
            {empresasSinFicha.map((nombreEmpresa) => (
              <li key={normalizar(nombreEmpresa)} className="emp-sin-ficha-item">
                <strong>{nombreEmpresa}</strong>
                <button
                  type="button"
                  className="btn btn-primary btn-small"
                  onClick={() => handleCrearFicha(nombreEmpresa)}
                >
                  Crear ficha
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="panel">
        <h2 className="panel-title">Empresas</h2>

        <div className="toolbar">
          <div className="field">
            <label htmlFor="emp-buscar">Buscar</label>
            <input
              id="emp-buscar"
              type="search"
              value={busqueda}
              onChange={(e) => setBusqueda(e.target.value)}
              placeholder="Buscar por nombre o industria"
            />
          </div>
        </div>

        {cargando ? (
          <p className="emp-vacio">Cargando empresas…</p>
        ) : empresas.length === 0 ? (
          <p className="emp-vacio">
            Todavía no hay empresas. Los nombres de empresa de tus contactos aparecerán
            aquí al crearlos; también puedes crear la primera ficha con el formulario.
          </p>
        ) : empresasFiltradas.length === 0 ? (
          <p className="emp-vacio">
            No se encontraron empresas para «{busqueda.trim()}». Prueba con otro término.
          </p>
        ) : (
          <div className="tabla-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Empresa</th>
                  <th>Industria</th>
                  <th>Contactos</th>
                  <th>Correo</th>
                  <th>Teléfono</th>
                  <th>Oportunidades</th>
                  <th>Acciones</th>
                </tr>
              </thead>
              <tbody>
                {empresasFiltradas.map((empresa) => {
                  const info = obtenerInfo(empresa)
                  const nombresContactos = info.contactos
                    .map((c) => c.nombre)
                    .join(', ')
                  return (
                    <tr key={empresa.id}>
                      <td>
                        <strong className="emp-empresa">{empresa.nombre}</strong>
                        {empresa.sitioWeb && (
                          <div className="emp-sub">
                            <a
                              href={urlDelSitio(empresa.sitioWeb)}
                              target="_blank"
                              rel="noreferrer"
                            >
                              {empresa.sitioWeb}
                            </a>
                          </div>
                        )}
                        {empresa.notas && <div className="emp-sub">{empresa.notas}</div>}
                      </td>
                      <td>{empresa.industria || '—'}</td>
                      <td>
                        <span className="badge">{info.contactos.length}</span>{' '}
                        {nombresContactos || 'Sin contactos registrados'}
                      </td>
                      <td>
                        {empresa.correo ? (
                          <a href={`mailto:${empresa.correo}`}>{empresa.correo}</a>
                        ) : (
                          '—'
                        )}
                      </td>
                      <td>{empresa.telefono || '—'}</td>
                      <td>
                        <span className="badge">{info.oportunidades.length}</span>{' '}
                        {formatearMoneda(info.valor)}
                      </td>
                      <td>
                        <div className="emp-acciones">
                          <button
                            type="button"
                            className="btn btn-secondary btn-small"
                            onClick={() => iniciarEdicion(empresa)}
                            disabled={guardando}
                          >
                            Editar
                          </button>
                          <button
                            type="button"
                            className="btn btn-danger btn-small"
                            onClick={() => handleEliminar(empresa)}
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
