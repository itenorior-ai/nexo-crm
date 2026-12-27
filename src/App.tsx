import { useEffect, useRef, useState } from 'react'
import type { User } from '@supabase/supabase-js'
import Dashboard from './components/Dashboard'
import Contacts from './components/Contacts'
import Conversations from './components/Conversations'
import Pipeline from './components/Pipeline'
import { cargarDatos, guardarDatos } from './services/storage'
import Login from './components/Login'
import Companies from './components/Companies'
import Tasks from './components/Tasks'
import Integrations from './components/Integrations'
import type { ConfiguracionCanal } from './components/Integrations'
import Chatbot from './components/Chatbot'
import AgentStudio from './components/AgentStudio'
import AutomationCenter from './components/AutomationCenter'
import Reports from './components/Reports'
import {
  cargarConfiguraciones,
  cargarDesdeSupabase,
  guardarConfiguracion,
  guardarEnSupabase,
  haySupabaseConfigurado,
  marcarSincronizado,
  obtenerSupabase,
} from './services/supabase'
import { crearDatosIniciales } from './data/seed'
import type { Contact, Conversation, CRMData, Opportunity } from './types'

type Seccion =
  | 'panel'
  | 'contactos'
  | 'empresas'
  | 'conversaciones'
  | 'oportunidades'
  | 'tareas'
  | 'integraciones'
  | 'chatbot'
  | 'agentes'
  | 'automatizacion'
type OrigenDatos = 'supabase' | 'local'

const TITULOS: Record<Seccion, string> = {
  panel: 'Inicio',
  contactos: 'Contactos',
  empresas: 'Empresas',
  conversaciones: 'Conversaciones',
  oportunidades: 'Oportunidades comerciales',
  tareas: 'Tareas',
  integraciones: 'Integraciones',
  chatbot: 'Chatbot IA',
  agentes: 'Agentes de IA',
  automatizacion: 'Automatización',
}

/** Comparación estable (por id) para evitar bucles Realtime <-> guardado. */
function mismoContenido(a: CRMData, b: CRMData): boolean {
  const canon = (d: CRMData) =>
    JSON.stringify({
      contactos: [...d.contactos].sort((x, y) => x.id.localeCompare(y.id)),
      conversaciones: [...d.conversaciones]
        .sort((x, y) => x.id.localeCompare(y.id))
        .map((c) => ({
          ...c,
          mensajes: [...c.mensajes].sort((x, y) => x.id.localeCompare(y.id)),
        })),
      oportunidades: [...d.oportunidades].sort((x, y) => x.id.localeCompare(y.id)),
    })
  return canon(a) === canon(b)
}

const CLAVE_CONFIG_LOCAL = 'nexo-crm-configuraciones-v1'

const VACIO: CRMData = { contactos: [], conversaciones: [], oportunidades: [] }

export default function App() {
  const [datos, setDatos] = useState<CRMData>(VACIO)
  const [cargando, setCargando] = useState(true)
  const [origen, setOrigen] = useState<OrigenDatos>('local')
  const [seccion, setSeccion] = useState<Seccion>('panel')
  const [errorGuardado, setErrorGuardado] = useState<string | null>(null)
  const [avisoConexion, setAvisoConexion] = useState<string | null>(null)
  const [configuraciones, setConfiguraciones] = useState<
    Record<string, ConfiguracionCanal>
  >({})
  const [usuario, setUsuario] = useState<User | null>(null)
  const [cargandoAuth, setCargandoAuth] = useState(haySupabaseConfigurado())
  const [tema, setTema] = useState<'claro' | 'oscuro'>(() =>
    localStorage.getItem('nexo-tema') === 'oscuro' ? 'oscuro' : 'claro',
  )
  const [consultaGlobal, setConsultaGlobal] = useState('')
  const [agentesCopiloto, setAgentesCopiloto] = useState<{ id: string; nombre: string }[]>([])
  const datosRef = useRef<CRMData>(VACIO)

  useEffect(() => {
    datosRef.current = datos
  }, [datos])

  useEffect(() => {
    document.documentElement.setAttribute('data-tema', tema)
    localStorage.setItem('nexo-tema', tema)
  }, [tema])

  // Sesión de Supabase Auth (si hay Supabase configurado).
  useEffect(() => {
    const supabase = obtenerSupabase()
    if (!supabase) {
      setCargandoAuth(false)
      return
    }
    let vivo = true
    void supabase.auth.getSession().then(({ data }) => {
      if (!vivo) return
      setUsuario(data.session?.user ?? null)
      setCargandoAuth(false)
    })
    const { data: listener } = supabase.auth.onAuthStateChange((_evento, sesion) => {
      setUsuario(sesion?.user ?? null)
      setCargandoAuth(false)
    })
    return () => {
      vivo = false
      listener.subscription.unsubscribe()
    }
  }, [])

  // Carga inicial: intenta Supabase; si falla (o no está configurado), localStorage.
  useEffect(() => {
    let cancelado = false

    async function iniciar() {
      // Con Supabase configurado NO se lee la BD hasta tener sesión:
      // las políticas RLS por workspace lo exigen.
      if (haySupabaseConfigurado() && !usuario) return
      if (haySupabaseConfigurado()) {
        try {
          const remoto = await cargarDesdeSupabase()
          if (cancelado) return
          if (remoto) {
            marcarSincronizado(remoto)
            setDatos(remoto)
            setOrigen('supabase')
            setAvisoConexion(null)
            try {
              setConfiguraciones(await cargarConfiguraciones())
            } catch {
              setConfiguraciones({})
            }
            try {
              const sb = obtenerSupabase()
              if (sb) {
                const { data } = await sb
                  .from('agentes')
                  .select('id, nombre')
                  .eq('estado', 'activo')
                  .order('nombre')
                setAgentesCopiloto(
                  ((data ?? []) as { id: string; nombre: string }[]).map((a) => ({
                    id: a.id,
                    nombre: a.nombre,
                  })),
                )
              }
            } catch {
              setAgentesCopiloto([])
            }
          } else {
            // Workspace vacío: primer uso (siembra) o usuario sin datos propios.
            const semilla = crearDatosIniciales()
            try {
              marcarSincronizado(VACIO)
              await guardarEnSupabase(semilla)
              if (cancelado) return
              setDatos(semilla)
              setAvisoConexion(null)
            } catch {
              if (cancelado) return
              setDatos(VACIO)
              setAvisoConexion(
                'Tu espacio de trabajo está vacío. Los datos de otros espacios no son visibles para tu cuenta (aislamiento por workspace).',
              )
            }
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
        try {
          const rawConfig = localStorage.getItem(CLAVE_CONFIG_LOCAL)
          if (rawConfig) {
            setConfiguraciones(JSON.parse(rawConfig) as Record<string, ConfiguracionCanal>)
          }
        } catch {
          setConfiguraciones({})
        }
      }
      if (!cancelado) setCargando(false)
    }

    void iniciar()
    return () => {
      cancelado = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [usuario?.id])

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

  // Realtime: cambios remotos (otros usuarios/webhooks) sin recargar la página.
  useEffect(() => {
    if (origen !== 'supabase' || !usuario) return
    const supabase = obtenerSupabase()
    if (!supabase) return
    let cancelado = false
    let temporizador: number | undefined

    const recargar = () => {
      window.clearTimeout(temporizador)
      temporizador = window.setTimeout(() => {
        void cargarDesdeSupabase()
          .then((remoto) => {
            if (!cancelado && remoto && !mismoContenido(datosRef.current, remoto)) {
              marcarSincronizado(remoto)
              setDatos(remoto)
            }
          })
          .catch(() => undefined)
      }, 400)
    }

    const canal = supabase
      .channel('nexo-crm-realtime')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'mensajes' }, recargar)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'conversaciones' }, recargar)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'contactos' }, recargar)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'oportunidades' }, recargar)
      .subscribe()

    // Respaldo por si el canal en vivo se corta (pestaña dormida, red móvil).
    const siVisible = () => {
      if (document.visibilityState === 'visible') recargar()
    }
    const intervalo = window.setInterval(siVisible, 10000)
    document.addEventListener('visibilitychange', siVisible)

    return () => {
      cancelado = true
      window.clearInterval(intervalo)
      document.removeEventListener('visibilitychange', siVisible)
      window.clearTimeout(temporizador)
      void supabase.removeChannel(canal)
    }
  }, [origen, usuario])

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

  const guardarConfiguracionCanal = (clave: string, valor: ConfiguracionCanal) => {
    setConfiguraciones((prev) => {
      const siguiente = { ...prev, [clave]: valor }
      if (origen === 'supabase') {
        guardarConfiguracion(clave, valor)
          .then(() => setErrorGuardado(null))
          .catch((e: unknown) =>
            setErrorGuardado(
              e instanceof Error
                ? e.message
                : 'No se pudo guardar la configuración en Supabase.',
            ),
          )
      } else {
        try {
          localStorage.setItem(CLAVE_CONFIG_LOCAL, JSON.stringify(siguiente))
        } catch {
          setErrorGuardado('No se pudo guardar la configuración local.')
        }
      }
      return siguiente
    })
  }

  if (cargandoAuth) {
    return (
      <div className="content">
        <section className="panel">
          <h1>NEXO — AI Operations Hub</h1>
          <p>Verificando tu sesión…</p>
        </section>
      </div>
    )
  }

  if (haySupabaseConfigurado() && !usuario) {
    return <Login />
  }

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
    { id: 'panel', etiqueta: 'Inicio' },
    { id: 'contactos', etiqueta: 'Contactos' },
    { id: 'empresas', etiqueta: 'Empresas' },
    { id: 'conversaciones', etiqueta: 'Conversaciones' },
    { id: 'oportunidades', etiqueta: 'Ventas' },
    { id: 'tareas', etiqueta: 'Tareas' },
    { id: 'integraciones', etiqueta: 'Integraciones' },
    { id: 'chatbot', etiqueta: 'Chatbot IA' },
    { id: 'agentes', etiqueta: 'Agentes IA' },
    { id: 'automatizacion', etiqueta: 'Automatización' },
  ]

  const busqueda = consultaGlobal.trim().toLowerCase()
  const resultadosBusqueda =
    busqueda.length < 2
      ? []
      : [
          ...datos.contactos
            .filter((c) =>
              [c.nombre, c.empresa, c.correo].some((v) => v.toLowerCase().includes(busqueda)),
            )
            .slice(0, 4)
            .map((c) => ({
              clave: `c-${c.id}`,
              tipo: 'Contacto',
              texto: `${c.nombre} · ${c.empresa}`,
              ir: () => setSeccion('contactos'),
            })),
          ...datos.oportunidades
            .filter((o) => o.nombre.toLowerCase().includes(busqueda))
            .slice(0, 3)
            .map((o) => ({
              clave: `o-${o.id}`,
              tipo: 'Oportunidad',
              texto: `${o.nombre} · ${o.etapa}`,
              ir: () => setSeccion('oportunidades'),
            })),
        ]

  return (
    <div className="app-layout">
      <aside className="sidebar">
        <div className="logo">
          <span className="logo-marca" aria-hidden="true">N</span>
          <span>NEXO CRM 2.0</span>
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
        {usuario && (
          <div className="sidebar-demo">
            <p style={{ margin: '0 0 8px', overflowWrap: 'anywhere' }}>{usuario.email}</p>
            <button
              type="button"
              className="btn btn-secondary btn-small"
              onClick={() => void obtenerSupabase()?.auth.signOut()}
            >
              Cerrar sesión
            </button>
          </div>
        )}
        <p className="sidebar-demo">
          {origen === 'supabase'
            ? 'Datos guardados en Supabase, visibles solo para miembros del espacio de trabajo.'
            : 'Modo demostración local · Los datos se guardan solo en este navegador.'}
        </p>
      </aside>

      <div className="main-column">
        <header className="topbar">
          <h1>{TITULOS[seccion]}</h1>
          <div className="topbar-acciones">
            <div className="busqueda-global">
              <input
                type="search"
                value={consultaGlobal}
                onChange={(e) => setConsultaGlobal(e.target.value)}
                placeholder="Buscar contactos u oportunidades…"
                aria-label="Búsqueda global"
              />
              {resultadosBusqueda.length > 0 && (
                <div className="busqueda-resultados">
                  {resultadosBusqueda.map((r) => (
                    <button
                      key={r.clave}
                      type="button"
                      onMouseDown={(e) => {
                        e.preventDefault()
                        r.ir()
                        setConsultaGlobal('')
                      }}
                    >
                      <span className="busqueda-tipo">{r.tipo}</span>
                      {r.texto}
                    </button>
                  ))}
                </div>
              )}
            </div>
            <button
              type="button"
              className="btn btn-secondary btn-small"
              onClick={() => setTema(tema === 'oscuro' ? 'claro' : 'oscuro')}
            >
              Modo {tema === 'oscuro' ? 'claro' : 'oscuro'}
            </button>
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
          </div>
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
          {seccion === 'panel' && (
            <>
              <Dashboard datos={datos} />
              <Reports datos={datos} />
            </>
          )}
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
          {seccion === 'empresas' && <Companies datos={datos} />}
          {seccion === 'tareas' && <Tasks datos={datos} />}
          {seccion === 'integraciones' && (
            <Integrations
              configuraciones={configuraciones}
              onGuardar={guardarConfiguracionCanal}
              supabaseConfigurado={origen === 'supabase'}
              urlBase={
                haySupabaseConfigurado()
                  ? (import.meta.env.VITE_SUPABASE_URL as string)
                  : null
              }
            />
          )}
          {seccion === 'chatbot' && <Chatbot datos={datos} agentes={agentesCopiloto} />}
          {seccion === 'agentes' && <AgentStudio />}
          {seccion === 'automatizacion' && <AutomationCenter />}
        </main>
      </div>
    </div>
  )
}
