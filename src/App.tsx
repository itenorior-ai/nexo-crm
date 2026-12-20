import { useEffect, useState } from 'react'
import Dashboard from './components/Dashboard'
import Contacts from './components/Contacts'
import Conversations from './components/Conversations'
import Pipeline from './components/Pipeline'
import { cargarDatos, guardarDatos } from './services/storage'
import type { Contact, Conversation, CRMData, Opportunity } from './types'

type Seccion = 'panel' | 'contactos' | 'conversaciones' | 'oportunidades'

const TITULOS: Record<Seccion, string> = {
  panel: 'Panel general',
  contactos: 'Contactos',
  conversaciones: 'Conversaciones',
  oportunidades: 'Oportunidades comerciales',
}

const VACIO: CRMData = { contactos: [], conversaciones: [], oportunidades: [] }

export default function App() {
  const [datos, setDatos] = useState<CRMData>(() => {
    try {
      return cargarDatos()
    } catch {
      return VACIO
    }
  })
  const [seccion, setSeccion] = useState<Seccion>('panel')
  const [errorGuardado, setErrorGuardado] = useState<string | null>(null)

  // Cada cambio se conserva en localStorage (ver services/storage.ts).
  useEffect(() => {
    try {
      guardarDatos(datos)
      setErrorGuardado(null)
    } catch (e) {
      setErrorGuardado(
        e instanceof Error ? e.message : 'No se pudo guardar la información.',
      )
    }
  }, [datos])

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
          Modo demostración local · Los datos se guardan solo en este navegador.
        </p>
      </aside>

      <div className="main-column">
        <header className="topbar">
          <h1>{TITULOS[seccion]}</h1>
          <span className="modo-demo" title="Los datos ficticios se guardan en tu navegador (localStorage)">
            Modo demostración local
          </span>
        </header>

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
