import { useEffect, useState } from 'react'
import Dashboard from './components/Dashboard'
import Contacts from './components/Contacts'
import Conversations from './components/Conversations'
import Pipeline from './components/Pipeline'
import { cargarDatos, guardarDatos } from './services/storage'
import {
  cargarDesdeSupabase,
  guardarEnSupabase,
  haySupabaseConfigurado,
} from './services/supabase'
import { crearDatosIniciales } from './data/seed'
import type { Contact, Conversation, CRMData, Opportunity } from './types'

type Seccion = 'panel' | 'contactos' | 'conversaciones' | 'oportunidades'
type OrigenDatos = 'supabase' | 'local'

const TITULOS: Record<Seccion, string> = {
  panel: 'Panel general',
  contactos: 'Contactos',
  conversaciones: 'Conversaciones',
  oportunidades: 'Oportunidades comerciales',
}

const VACIO: CRMData = { contactos: [], conversaciones: [], oportunidades: [] }

export default function App() {
  const [datos, setDatos] = useState<CRMData>(VACIO)
  const [cargando, setCargando] = useState(true)
  const [origen, setOrigen] = useState<OrigenDatos>('local')
  const [seccion, setSeccion] = useState<Seccion>('panel')
  const [errorGuardado, setErrorGuardado] = useState<string | null>(null)
  const [avisoConexion, setAvisoConexion] = useState<string | null>(null)

  // Carga inicial: intenta Supabase; si falla (o no está configurado), localStorage.
  useEffect(() => {
    let cancelado = false

    async function iniciar() {
      if (haySupabaseConfigurado()) {
        try {
          const remoto = await cargarDesdeSupabase()
          if (cancelado) return
          if (remoto) {
            setDatos(remoto)
            setOrigen('supabase')
          } else {
            // Base vacía (primer uso): se siembran los datos ficticios en la nube.
            const semilla = crearDatosIniciales()
            await guardarEnSupabase(semilla)
            if (cancelado) return
            setDatos(semilla)
            setOrigen('supabase')
          }
        } catch (e) {
          console.error('No se pudo conectar con Supabase; se usa modo local.', e)
          if (!cancelado) {
            setDatos(cargarDatos())
            setOrigen('local')
            setAvisoConexion(
              'No se pudo conectar con Supabase. Se está trabajando con los datos locales de este navegador.',
            )
          }
        }
      } else {
        setDatos(cargarDatos())
        setOrigen('local')
      }
      if (!cancelado) setCargando(false)
    }

    void iniciar()
    return () => {
      cancelado = true
    }
  }, [])

  // Cada cambio se guarda donde corresponda: Supabase o localStorage.
  useEffect(() => {
    if (cargando) return
    if (origen === 'supabase') {
      guardarEnSupabase(datos)
        .then(() => setErrorGuardado(null))
        .catch((e: unknown) =>
          setErrorGuardado(
            e instanceof Error ? e.message : 'No se pudo guardar en Supabase.',
          ),
        )
    } else {
      try {
        guardarDatos(datos)
        setErrorGuardado(null)
      } catch (e) {
        setErrorGuardado(
          e instanceof Error ? e.message : 'No se pudo guardar la información.',
        )
      }
    }
  }, [datos, cargando, origen])

  const crearContacto = (c: Contact) =>
    setDatos((d) => ({ ...d, contactos: [...d.contactos, c] }))
  const editarContacto = (c: Contact) =>
    setDatos((d) => ({
      ...d,
      contactos: d.contactos.map((x) => (x.id === c.id ? c : x)),
    }))
  const eliminarContacto = (id: string) =>
    setDatos((d) => ({
      contactos: d.contactos.filter((x) => x.id !== id),
      // Integridad: al borrar un contacto se retiran también sus registros asociados.
      conversaciones: d.conversaciones.filter((x) => x.contactoId !== id),
      oportunidades: d.oportunidades.filter((x) => x.contactoId !== id),
    }))

  const crearConversacion = (c: Conversation) =>
    setDatos((d) => ({ ...d, conversaciones: [c, ...d.conversaciones] }))
  const actualizarConversacion = (c: Conversation) =>
    setDatos((d) => ({
      ...d,
      conversaciones: d.conversaciones.map((x) => (x.id === c.id ? c : x)),
    }))

  const crearOportunidad = (o: Opportunity) =>
    setDatos((d) => ({ ...d, oportunidades: [...d.oportunidades, o] }))
  const editarOportunidad = (o: Opportunity) =>
    setDatos((d) => ({
      ...d,
      oportunidades: d.oportunidades.map((x) => (x.id === o.id ? o : x)),
    }))

  if (cargando) {
    return (
      <div className="content">
        <section className="panel">
          <h1>Nexo CRM</h1>
          <p>Cargando los datos del CRM…</p>
        </section>
      </div>
    )
  }

  const nav: { id: Seccion; etiqueta: string }[] = [
    { id: 'panel', etiqueta: 'Panel general' },
    { id: 'contactos', etiqueta: 'Contactos' },
    { id: 'conversaciones', etiqueta: 'Conversaciones' },
    { id: 'oportunidades', etiqueta: 'Oportunidades' },
  ]

  return (
    <div className="app-layout">
      <aside className="sidebar">
        <div className="logo">
          <span className="logo-marca" aria-hidden="true">N</span>
          <span>Nexo CRM</span>
        </div>
        <nav className="sidebar-nav" aria-label="Navegación principal">
          {nav.map((item) => (
            <button
              key={item.id}
              type="button"
              className={`nav-btn${seccion === item.id ? ' activo' : ''}`}
              aria-current={seccion === item.id ? 'page' : undefined}
              onClick={() => setSeccion(item.id)}
            >
              {item.etiqueta}
              {item.id === 'conversaciones' && (
                <span className="nav-contador">
                  {datos.conversaciones.filter((c) => c.estado === 'Abierta').length}
                </span>
              )}
              {item.id === 'contactos' && (
                <span className="nav-contador">{datos.contactos.length}</span>
              )}
            </button>
          ))}
        </nav>
        <p className="sidebar-demo">
          {origen === 'supabase'
            ? 'Datos guardados en Supabase (demo, sin autenticación). Las conversaciones son simuladas.'
            : 'Modo demostración local · Los datos se guardan solo en este navegador.'}
        </p>
      </aside>

      <div className="main-column">
        <header className="topbar">
          <h1>{TITULOS[seccion]}</h1>
          <span
            className="modo-demo"
            title={
              origen === 'supabase'
                ? 'Los datos se leen y guardan en la base de datos Supabase del proyecto nexo-crm.'
                : 'Los datos ficticios se guardan en tu navegador (localStorage).'
            }
          >
            {origen === 'supabase' ? 'Base de datos: Supabase' : 'Modo demostración local'}
          </span>
        </header>

        {avisoConexion && (
          <p className="aviso-simulado" role="status">
            {avisoConexion}
          </p>
        )}

        {errorGuardado && (
          <p className="mensaje-error" role="alert">
            {errorGuardado} Tus cambios podrían no conservarse al recargar.
          </p>
        )}

        <main className="content">
          {seccion === 'panel' && <Dashboard datos={datos} />}
          {seccion === 'contactos' && (
            <Contacts
              datos={datos}
              onCrear={crearContacto}
              onEditar={editarContacto}
              onEliminar={eliminarContacto}
            />
          )}
          {seccion === 'conversaciones' && (
            <Conversations
              datos={datos}
              onNueva={crearConversacion}
              onActualizar={actualizarConversacion}
            />
          )}
          {seccion === 'oportunidades' && (
            <Pipeline
              datos={datos}
              onCrear={crearOportunidad}
              onEditar={editarOportunidad}
            />
          )}
        </main>
      </div>
    </div>
  )
}
