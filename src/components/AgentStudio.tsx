import { useEffect, useMemo, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import type { SupabaseClient } from '@supabase/supabase-js'
import { obtenerSupabase } from '../services/supabase'
import { generarId } from '../services/storage'
import './AgentStudio.css'

export type ProveedorAgente = 'openrouter' | 'anthropic' | 'openai' | 'meta' | 'local'
export type EstadoAgente = 'borrador' | 'activo' | 'inactivo'
export type EstadoAgenteRun = 'ok' | 'error' | 'omitido'

export interface Agente {
  id: string
  nombre: string
  descripcion: string
  instrucciones: string
  objetivo: string
  proveedor: ProveedorAgente
  modelo: string
  herramientas: string[]
  canales: string[]
  baseConocimiento: string
  limitePasos: number
  presupuestoMxn: number
  estado: EstadoAgente
  version: number
  creadaEn: string
  actualizadaEn: string
}

export interface AgenteRun {
  id: string
  agenteId: string
  conversacionId: string | null
  proveedor: string
  modelo: string
  tokensEntrada: number
  tokensSalida: number
  costoEstimado: number
  duracionMs: number
  estado: EstadoAgenteRun | string
  detalle: string
  creadoEn: string
}

/** Fila tal como vive en PostgreSQL (snake_case). */
interface AgenteRow {
  id: string
  nombre: string
  descripcion: string | null
  instrucciones: string | null
  objetivo: string | null
  proveedor: string | null
  modelo: string | null
  herramientas: unknown
  canales: unknown
  base_conocimiento: string | null
  limite_pasos: number | string | null
  presupuesto_mxn: number | string | null
  estado: string | null
  version: number | string | null
  creada_en: string | null
  actualizada_en: string | null
}

interface AgenteRunRow {
  id: string
  agente_id: string | null
  conversacion_id: string | null
  proveedor: string | null
  modelo: string | null
  tokens_entrada: number | string | null
  tokens_salida: number | string | null
  costo_estimado: number | string | null
  duracion_ms: number | string | null
  estado: string | null
  detalle: string | null
  creado_en: string | null
}

const CLAVE_LOCAL_AGENTES = 'nexo-agentes-v1'
const CLAVE_LOCAL_RUNS = 'nexo-agente-runs-v1'

const PROVEEDORES: ProveedorAgente[] = ['openrouter', 'anthropic', 'openai', 'meta', 'local']

const ETIQUETA_PROVEEDOR: Record<ProveedorAgente, string> = {
  openrouter: 'OpenRouter',
  anthropic: 'Anthropic',
  openai: 'OpenAI',
  meta: 'Meta',
  local: 'Local',
}

const PLACEHOLDER_MODELO: Record<ProveedorAgente, string> = {
  openrouter: 'Ej. openai/gpt-4o-mini',
  anthropic: 'Ej. claude-sonnet-4-5',
  openai: 'Ej. gpt-4o-mini',
  meta: 'Ej. llama-3.3-70b',
  local: 'Modo local del servidor (sin modelo)',
}

const HERRAMIENTAS = [
  'buscar_contactos',
  'resumen_crm',
  'clasificar',
  'redactar_respuesta',
  'crear_tarea',
  'consultar_oportunidades',
] as const

const CANALES_AGENTE = ['Telegram', 'WhatsApp', 'Facebook', 'Instagram', 'Web'] as const

const ESTADOS_AGENTE: EstadoAgente[] = ['borrador', 'activo', 'inactivo']

const ETIQUETA_ESTADO: Record<EstadoAgente, string> = {
  borrador: 'Borrador',
  activo: 'Activo',
  inactivo: 'Inactivo',
}

const ETIQUETA_RUN: Record<string, string> = {
  ok: 'OK',
  error: 'Error',
  omitido: 'Omitido',
}

function comoTexto(valor: unknown): string {
  if (typeof valor === 'string') return valor
  if (valor === null || valor === undefined) return ''
  return String(valor)
}

function comoLista(valor: unknown): string[] {
  if (Array.isArray(valor)) return valor.map(String)
  if (typeof valor === 'string' && valor.trim()) return [valor]
  return []
}

function comoNumero(valor: unknown, respaldo = 0): number {
  const numero = typeof valor === 'number' ? valor : Number(valor)
  return Number.isFinite(numero) ? numero : respaldo
}

function comoProveedor(valor: unknown): ProveedorAgente {
  return PROVEEDORES.includes(valor as ProveedorAgente)
    ? (valor as ProveedorAgente)
    : 'local'
}

function comoEstadoAgente(valor: unknown): EstadoAgente {
  return ESTADOS_AGENTE.includes(valor as EstadoAgente)
    ? (valor as EstadoAgente)
    : 'borrador'
}

function normalizar(texto: string): string {
  return texto
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
}

function formatearFecha(fecha: string): string {
  if (!fecha) return '—'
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

function formatearMoneda(valor: number): string {
  return new Intl.NumberFormat('es-MX', {
    style: 'currency',
    currency: 'MXN',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(valor)
}

function formatearCostoEstimado(valor: number): string {
  return new Intl.NumberFormat('es-MX', {
    style: 'currency',
    currency: 'MXN',
    minimumFractionDigits: 2,
    maximumFractionDigits: 6,
  }).format(valor)
}

function idCorto(id: string): string {
  return id.length > 12 ? `${id.slice(0, 8)}…` : id || '—'
}

function filaAAgente(fila: AgenteRow): Agente {
  return {
    id: comoTexto(fila.id),
    nombre: comoTexto(fila.nombre),
    descripcion: comoTexto(fila.descripcion),
    instrucciones: comoTexto(fila.instrucciones),
    objetivo: comoTexto(fila.objetivo),
    proveedor: comoProveedor(fila.proveedor),
    modelo: comoTexto(fila.modelo),
    herramientas: comoLista(fila.herramientas),
    canales: comoLista(fila.canales),
    baseConocimiento: comoTexto(fila.base_conocimiento),
    limitePasos: Math.trunc(comoNumero(fila.limite_pasos, 5)) || 5,
    presupuestoMxn: comoNumero(fila.presupuesto_mxn, 0),
    estado: comoEstadoAgente(fila.estado),
    version: Math.trunc(comoNumero(fila.version, 1)) || 1,
    creadaEn: comoTexto(fila.creada_en),
    actualizadaEn: comoTexto(fila.actualizada_en),
  }
}

function agenteAFila(agente: Agente): Record<string, unknown> {
  return {
    id: agente.id,
    nombre: agente.nombre,
    descripcion: agente.descripcion,
    instrucciones: agente.instrucciones,
    objetivo: agente.objetivo,
    proveedor: agente.proveedor,
    modelo: agente.modelo,
    herramientas: agente.herramientas,
    canales: agente.canales,
    base_conocimiento: agente.baseConocimiento,
    limite_pasos: agente.limitePasos,
    presupuesto_mxn: agente.presupuestoMxn,
    estado: agente.estado,
    version: agente.version,
    creada_en: agente.creadaEn || new Date().toISOString(),
    actualizada_en: agente.actualizadaEn || new Date().toISOString(),
  }
}

function agenteDesdeLocal(valor: unknown): Agente | null {
  if (typeof valor !== 'object' || valor === null) return null
  const registro = valor as Record<string, unknown>
  const nombre = comoTexto(registro.nombre).trim()
  if (!nombre) return null
  const ahora = new Date().toISOString()
  return {
    id: comoTexto(registro.id) || generarId(),
    nombre,
    descripcion: comoTexto(registro.descripcion),
    instrucciones: comoTexto(registro.instrucciones),
    objetivo: comoTexto(registro.objetivo),
    proveedor: comoProveedor(registro.proveedor),
    modelo: comoTexto(registro.modelo),
    herramientas: comoLista(registro.herramientas),
    canales: comoLista(registro.canales),
    baseConocimiento: comoTexto(registro.baseConocimiento ?? registro.base_conocimiento),
    limitePasos: Math.trunc(comoNumero(registro.limitePasos ?? registro.limite_pasos, 5)) || 5,
    presupuestoMxn: comoNumero(registro.presupuestoMxn ?? registro.presupuesto_mxn, 0),
    estado: comoEstadoAgente(registro.estado),
    version: Math.trunc(comoNumero(registro.version, 1)) || 1,
    creadaEn: comoTexto(registro.creadaEn ?? registro.creada_en) || ahora,
    actualizadaEn: comoTexto(registro.actualizadaEn ?? registro.actualizada_en) || ahora,
  }
}

function filaARun(fila: AgenteRunRow): AgenteRun {
  return {
    id: comoTexto(fila.id),
    agenteId: comoTexto(fila.agente_id),
    conversacionId: comoTexto(fila.conversacion_id) || null,
    proveedor: comoTexto(fila.proveedor),
    modelo: comoTexto(fila.modelo),
    tokensEntrada: Math.trunc(comoNumero(fila.tokens_entrada, 0)),
    tokensSalida: Math.trunc(comoNumero(fila.tokens_salida, 0)),
    costoEstimado: comoNumero(fila.costo_estimado, 0),
    duracionMs: Math.trunc(comoNumero(fila.duracion_ms, 0)),
    estado: comoTexto(fila.estado) || 'omitido',
    detalle: comoTexto(fila.detalle),
    creadoEn: comoTexto(fila.creado_en),
  }
}

function runDesdeLocal(valor: unknown): AgenteRun | null {
  if (typeof valor !== 'object' || valor === null) return null
  const registro = valor as Record<string, unknown>
  return {
    id: comoTexto(registro.id) || generarId(),
    agenteId: comoTexto(registro.agenteId ?? registro.agente_id),
    conversacionId: comoTexto(registro.conversacionId ?? registro.conversacion_id) || null,
    proveedor: comoTexto(registro.proveedor),
    modelo: comoTexto(registro.modelo),
    tokensEntrada: Math.trunc(comoNumero(registro.tokensEntrada ?? registro.tokens_entrada, 0)),
    tokensSalida: Math.trunc(comoNumero(registro.tokensSalida ?? registro.tokens_salida, 0)),
    costoEstimado: comoNumero(registro.costoEstimado ?? registro.costo_estimado, 0),
    duracionMs: Math.trunc(comoNumero(registro.duracionMs ?? registro.duracion_ms, 0)),
    estado: comoTexto(registro.estado) || 'omitido',
    detalle: comoTexto(registro.detalle),
    creadoEn: comoTexto(registro.creadoEn ?? registro.creado_en),
  }
}

function crearSemillaLocal(): Agente[] {
  const ahora = new Date().toISOString()
  const base = {
    descripcion: '',
    instrucciones: '',
    objetivo: '',
    proveedor: 'local' as ProveedorAgente,
    modelo: '',
    herramientas: [] as string[],
    canales: [] as string[],
    baseConocimiento: '',
    limitePasos: 5,
    presupuestoMxn: 0,
    version: 1,
    creadaEn: ahora,
    actualizadaEn: ahora,
  }
  return [
    {
      ...base,
      id: generarId(),
      nombre: 'Recepción',
      descripcion: 'Saluda y deriva cada conversación entrante al área correcta.',
      objetivo: 'Responder el primer contacto y clasificar la intención.',
      instrucciones:
        'Sé breve y amable. Identifica el motivo del mensaje y, si no puedes ayudar, deriva con contexto.',
      proveedor: 'local',
      modelo: '',
      herramientas: ['buscar_contactos', 'clasificar', 'redactar_respuesta'],
      canales: ['Telegram', 'WhatsApp', 'Web'],
      estado: 'activo',
    },
    {
      ...base,
      id: generarId(),
      nombre: 'Ventas',
      descripcion: 'Atiende prospectos y da seguimiento comercial.',
      objetivo: 'Calificar prospectos y proponer el siguiente paso comercial.',
      instrucciones:
        'Pregunta por necesidad, presupuesto y tiempos. No prometas precios sin consultar oportunidades.',
      proveedor: 'openrouter',
      modelo: 'openai/gpt-4o-mini',
      herramientas: [
        'buscar_contactos',
        'consultar_oportunidades',
        'redactar_respuesta',
        'crear_tarea',
      ],
      canales: ['WhatsApp', 'Facebook', 'Instagram'],
      limitePasos: 8,
      presupuestoMxn: 200,
      estado: 'borrador',
    },
    {
      ...base,
      id: generarId(),
      nombre: 'Soporte',
      descripcion: 'Resuelve dudas y problemas frecuentes de clientes.',
      objetivo: 'Dar una primera solución y escalar cuando haga falta.',
      instrucciones:
        'Si el caso es urgente o no tienes la respuesta, crea una tarea y avisa que se derivará a un humano.',
      proveedor: 'anthropic',
      modelo: 'claude-sonnet-4-5',
      herramientas: ['buscar_contactos', 'resumen_crm', 'redactar_respuesta', 'crear_tarea'],
      canales: ['Telegram', 'WhatsApp', 'Web'],
      limitePasos: 6,
      presupuestoMxn: 150,
      estado: 'borrador',
    },
    {
      ...base,
      id: generarId(),
      nombre: 'Clasificador',
      descripcion: 'Etiqueta cada conversación por tema e intención.',
      objetivo: 'Asignar categoría y prioridad sin responder al cliente.',
      instrucciones: 'Clasifica en Ventas, Soporte, Quejas u Otro. No envíes mensajes al cliente.',
      proveedor: 'local',
      modelo: '',
      herramientas: ['clasificar', 'resumen_crm'],
      canales: ['WhatsApp', 'Facebook', 'Instagram', 'Telegram', 'Web'],
      limitePasos: 3,
      presupuestoMxn: 50,
      estado: 'activo',
    },
    {
      ...base,
      id: generarId(),
      nombre: 'Seguimiento',
      descripcion: 'Retoma conversaciones sin respuesta y propone próximos pasos.',
      objetivo: 'Mantener el hilo comercial con recordatorios útiles.',
      instrucciones:
        'Sé breve, retoma el último acuerdo y ofrece una acción concreta. Nada de insistencia agresiva.',
      proveedor: 'openai',
      modelo: 'gpt-4o-mini',
      herramientas: ['buscar_contactos', 'resumen_crm', 'redactar_respuesta', 'crear_tarea'],
      canales: ['WhatsApp', 'Telegram'],
      limitePasos: 5,
      presupuestoMxn: 100,
      estado: 'borrador',
    },
    {
      ...base,
      id: generarId(),
      nombre: 'Analista',
      descripcion: 'Genera resúmenes del CRM para revisión interna.',
      objetivo: 'Sintetizar contactos, conversaciones y oportunidades recientes.',
      instrucciones:
        'Responde solo con datos guardados en el CRM. Si un dato no existe, dilo en lugar de inventarlo.',
      proveedor: 'openrouter',
      modelo: 'anthropic/claude-sonnet-4.5',
      herramientas: ['resumen_crm', 'buscar_contactos', 'consultar_oportunidades'],
      canales: ['Web'],
      limitePasos: 4,
      presupuestoMxn: 100,
      estado: 'borrador',
    },
    {
      ...base,
      id: generarId(),
      nombre: 'Orquestador',
      descripcion: 'Coordina a los demás agentes según el canal y el objetivo.',
      objetivo: 'Elegir y delegar a Recepción, Ventas, Soporte o Clasificador.',
      instrucciones:
        'Analiza la intención y delega al agente adecuado. Escala a un humano ante quejas o casos sensibles.',
      proveedor: 'local',
      modelo: '',
      herramientas: [
        'buscar_contactos',
        'resumen_crm',
        'clasificar',
        'redactar_respuesta',
        'crear_tarea',
        'consultar_oportunidades',
      ],
      canales: ['Telegram', 'WhatsApp', 'Facebook', 'Instagram', 'Web'],
      limitePasos: 10,
      presupuestoMxn: 300,
      estado: 'borrador',
    },
  ]
}

function guardarLocales(lista: Agente[]): boolean {
  try {
    localStorage.setItem(CLAVE_LOCAL_AGENTES, JSON.stringify(lista))
    return true
  } catch {
    return false
  }
}

function cargarLocales(): Agente[] {
  let raw: string | null = null
  try {
    raw = localStorage.getItem(CLAVE_LOCAL_AGENTES)
  } catch {
    return crearSemillaLocal()
  }
  if (!raw) {
    const semilla = crearSemillaLocal()
    guardarLocales(semilla)
    return semilla
  }
  try {
    const parsed: unknown = JSON.parse(raw)
    if (!Array.isArray(parsed)) {
      const semilla = crearSemillaLocal()
      guardarLocales(semilla)
      return semilla
    }
    if (parsed.length === 0) {
      const semilla = crearSemillaLocal()
      guardarLocales(semilla)
      return semilla
    }
    return parsed
      .map(agenteDesdeLocal)
      .filter((agente): agente is Agente => agente !== null)
  } catch {
    return crearSemillaLocal()
  }
}

function cargarRunsLocales(): AgenteRun[] {
  try {
    const raw = localStorage.getItem(CLAVE_LOCAL_RUNS)
    if (!raw) return []
    const parsed: unknown = JSON.parse(raw)
    if (!Array.isArray(parsed)) return []
    return parsed
      .map(runDesdeLocal)
      .filter((run): run is AgenteRun => run !== null)
      .sort((a, b) => new Date(b.creadoEn).getTime() - new Date(a.creadoEn).getTime())
      .slice(0, 20)
  } catch {
    return []
  }
}

export default function AgentStudio() {
  const [agentes, setAgentes] = useState<Agente[]>([])
  const [runs, setRuns] = useState<AgenteRun[]>([])
  const [cargando, setCargando] = useState(true)
  const [origen, setOrigen] = useState<'supabase' | 'local'>('local')
  const [errorCarga, setErrorCarga] = useState('')
  const [mensajeExito, setMensajeExito] = useState('')
  const [mensajeError, setMensajeError] = useState('')
  const [guardando, setGuardando] = useState(false)

  const [busqueda, setBusqueda] = useState('')

  const [nombre, setNombre] = useState('')
  const [descripcion, setDescripcion] = useState('')
  const [objetivo, setObjetivo] = useState('')
  const [instrucciones, setInstrucciones] = useState('')
  const [proveedor, setProveedor] = useState<ProveedorAgente>('local')
  const [modelo, setModelo] = useState('')
  const [herramientas, setHerramientas] = useState<string[]>([])
  const [canales, setCanales] = useState<string[]>([])
  const [baseConocimiento, setBaseConocimiento] = useState('')
  const [limitePasos, setLimitePasos] = useState('5')
  const [presupuestoMxn, setPresupuestoMxn] = useState('0')
  const [estado, setEstado] = useState<EstadoAgente>('borrador')
  const [enEdicion, setEnEdicion] = useState<Agente | null>(null)
  const [errorFormulario, setErrorFormulario] = useState('')

  const formularioRef = useRef<HTMLFormElement>(null)
  const nombreRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    let cancelado = false

    async function cargar() {
      const supabase = obtenerSupabase()
      if (supabase) {
        const [agentesRes, runsRes] = await Promise.all([
          supabase.from('agentes').select('*').order('nombre', { ascending: true }),
          supabase
            .from('agente_runs')
            .select('*')
            .order('creado_en', { ascending: false })
            .limit(20),
        ])
        if (cancelado) return
        const fallo = agentesRes.error ?? runsRes.error
        if (fallo) {
          setOrigen('local')
          setAgentes(cargarLocales())
          setRuns(cargarRunsLocales())
          setErrorCarga(
            `No se pudieron cargar los agentes desde Supabase (${fallo.message}). Se muestran los datos guardados en este navegador.`,
          )
        } else {
          setOrigen('supabase')
          setAgentes(((agentesRes.data ?? []) as unknown as AgenteRow[]).map(filaAAgente))
          setRuns(((runsRes.data ?? []) as unknown as AgenteRunRow[]).map(filaARun))
          setErrorCarga('')
        }
      } else {
        setOrigen('local')
        setAgentes(cargarLocales())
        setRuns(cargarRunsLocales())
      }
      if (!cancelado) setCargando(false)
    }

    void cargar()
    return () => {
      cancelado = true
    }
  }, [])

  async function persistir(
    nuevaLista: Agente[],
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
          setAgentes(nuevaLista)
          const guardada = guardarLocales(nuevaLista)
          setMensajeExito('')
          setMensajeError(
            guardada
              ? `No se pudo guardar en Supabase: ${error.message}. El cambio se guardó localmente en este navegador.`
              : `No se pudo guardar en Supabase: ${error.message}. Tampoco se pudo guardar localmente.`,
          )
          return guardada
        }
        setAgentes(nuevaLista)
        setMensajeExito(textoExito)
        setMensajeError('')
        return true
      }

      if (origen === 'supabase') setOrigen('local')
      setAgentes(nuevaLista)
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
    setDescripcion('')
    setObjetivo('')
    setInstrucciones('')
    setProveedor('local')
    setModelo('')
    setHerramientas([])
    setCanales([])
    setBaseConocimiento('')
    setLimitePasos('5')
    setPresupuestoMxn('0')
    setEstado('borrador')
    setEnEdicion(null)
    setErrorFormulario('')
  }

  function handleNuevo() {
    limpiarFormulario()
    setMensajeExito('')
    setMensajeError('')
    irAlFormularioConFoco()
  }

  function irAlFormularioConFoco() {
    formularioRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
    window.setTimeout(() => nombreRef.current?.focus(), 350)
  }

  function iniciarEdicion(agente: Agente) {
    setEnEdicion(agente)
    setNombre(agente.nombre)
    setDescripcion(agente.descripcion)
    setObjetivo(agente.objetivo)
    setInstrucciones(agente.instrucciones)
    setProveedor(agente.proveedor)
    setModelo(agente.modelo)
    setHerramientas([...agente.herramientas])
    setCanales([...agente.canales])
    setBaseConocimiento(agente.baseConocimiento)
    setLimitePasos(String(agente.limitePasos))
    setPresupuestoMxn(String(agente.presupuestoMxn))
    setEstado(agente.estado)
    setErrorFormulario('')
    setMensajeExito('')
    setMensajeError('')
    irAlFormularioConFoco()
  }

  function alternarEnLista(valor: string, lista: string[], opciones: readonly string[]): string[] {
    const siguiente = lista.includes(valor)
      ? lista.filter((opcion) => opcion !== valor)
      : [...lista, valor]
    return opciones.filter((opcion) => siguiente.includes(opcion))
  }

  async function handleGuardar(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()

    const nombreValido = nombre.trim()
    if (!nombreValido) {
      setErrorFormulario('El nombre del agente es obligatorio.')
      return
    }
    const duplicado = agentes.some(
      (agente) =>
        agente.id !== enEdicion?.id &&
        normalizar(agente.nombre) === normalizar(nombreValido),
    )
    if (duplicado) {
      setErrorFormulario('Ya existe un agente con ese nombre.')
      return
    }

    const pasos = Number(limitePasos)
    if (!Number.isInteger(pasos) || pasos < 1) {
      setErrorFormulario('El límite de pasos debe ser un número entero mayor o igual a 1.')
      return
    }
    const presupuesto = Number(presupuestoMxn)
    if (!Number.isFinite(presupuesto) || presupuesto < 0) {
      setErrorFormulario('El presupuesto debe ser un número mayor o igual a 0.')
      return
    }

    const ahora = new Date().toISOString()
    const agenteDatos: Agente = {
      id: enEdicion?.id ?? generarId(),
      nombre: nombreValido,
      descripcion: descripcion.trim(),
      objetivo: objetivo.trim(),
      instrucciones: instrucciones.trim(),
      proveedor,
      modelo: modelo.trim(),
      herramientas,
      canales,
      baseConocimiento: baseConocimiento.trim(),
      limitePasos: pasos,
      presupuestoMxn: presupuesto,
      estado,
      version: enEdicion ? (enEdicion.version || 1) + 1 : 1,
      creadaEn: enEdicion?.creadaEn ?? ahora,
      actualizadaEn: ahora,
    }

    const nuevaLista = enEdicion
      ? agentes.map((agente) => (agente.id === agenteDatos.id ? agenteDatos : agente))
      : [...agentes, agenteDatos]

    const fila = agenteAFila(agenteDatos)
    const { id: _id, creada_en: _creadaEn, ...filaSinIdNiCreada } = fila
    const operacion = enEdicion
      ? (sb: SupabaseClient) =>
          sb.from('agentes').update(filaSinIdNiCreada).eq('id', agenteDatos.id)
      : (sb: SupabaseClient) => sb.from('agentes').insert(fila)

    setErrorFormulario('')
    const aplicado = await persistir(
      nuevaLista,
      operacion,
      enEdicion ? 'Agente actualizado correctamente.' : 'Agente creado correctamente.',
    )
    if (aplicado) limpiarFormulario()
  }

  async function handleAlternarEstado(agente: Agente) {
    const nuevoEstado: EstadoAgente = agente.estado === 'activo' ? 'inactivo' : 'activo'
    const ahora = new Date().toISOString()
    const actualizado: Agente = {
      ...agente,
      estado: nuevoEstado,
      version: (agente.version || 1) + 1,
      actualizadaEn: ahora,
    }
    const nuevaLista = agentes.map((a) => (a.id === agente.id ? actualizado : a))
    const fila = agenteAFila(actualizado)
    const { id: _id, creada_en: _creadaEn, ...filaSinIdNiCreada } = fila
    await persistir(
      nuevaLista,
      (sb) => sb.from('agentes').update(filaSinIdNiCreada).eq('id', agente.id),
      nuevoEstado === 'activo'
        ? `Agente «${agente.nombre}» activado.`
        : `Agente «${agente.nombre}» pausado.`,
    )
    if (enEdicion?.id === agente.id) {
      setEnEdicion(actualizado)
      setEstado(actualizado.estado)
    }
  }

  async function handleEliminar(agente: Agente) {
    const confirmado = confirm(
      `¿Seguro que deseas eliminar el agente «${agente.nombre}»? Esta acción no se puede deshacer.`,
    )
    if (!confirmado) return
    const nuevaLista = agentes.filter((a) => a.id !== agente.id)
    const aplicado = await persistir(
      nuevaLista,
      (sb) => sb.from('agentes').delete().eq('id', agente.id),
      'Agente eliminado correctamente.',
    )
    if (aplicado && enEdicion?.id === agente.id) limpiarFormulario()
  }

  const agentePorId = useMemo(
    () => new Map(agentes.map((agente) => [agente.id, agente])),
    [agentes],
  )

  const filtrados = useMemo(() => {
    const termino = normalizar(busqueda)
    if (!termino) return [...agentes].sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'))
    return agentes
      .filter((agente) => normalizar(agente.nombre).includes(termino))
      .sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'))
  }, [agentes, busqueda])

  return (
    <div className="agt-wrap">
      <section className="panel" aria-labelledby="agt-titulo">
        <div className="agt-encabezado">
          <h2 id="agt-titulo" className="panel-title agt-titulo-seccion">
            Agentes
          </h2>
          {!cargando && (
            <span className="agt-origen">
              {origen === 'supabase'
                ? 'Datos guardados en Supabase'
                : 'Modo local · datos guardados en este navegador'}
            </span>
          )}
        </div>

        <p className="agt-info" role="note">
          Las claves de IA (OpenRouter, Anthropic, OpenAI) se configuran como secretos en
          Supabase (OPENROUTER_API_KEY, etc.), nunca en esta pantalla. Sin claves, los agentes
          responden con el modo local del servidor.
        </p>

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

        <button
          type="button"
          className="btn btn-primary"
          onClick={handleNuevo}
          disabled={guardando}
        >
          Nuevo agente
        </button>

        <div className="toolbar agt-buscador">
          <div className="field">
            <label htmlFor="agt-buscar">Buscar por nombre</label>
            <input
              id="agt-buscar"
              type="search"
              value={busqueda}
              onChange={(e) => setBusqueda(e.target.value)}
              placeholder="Buscar por nombre"
            />
          </div>
        </div>

        <h3 className="agt-form-titulo">
          {enEdicion ? `Editar agente · v${enEdicion.version}` : 'Crear agente'}
        </h3>
        <form ref={formularioRef} onSubmit={handleGuardar} noValidate>
          {errorFormulario && (
            <p className="mensaje-error" role="alert">
              {errorFormulario}
            </p>
          )}
          <div className="form-grid">
            <div className="field agt-campo-ancho">
              <label htmlFor="agt-nombre">Nombre *</label>
              <input
                ref={nombreRef}
                id="agt-nombre"
                type="text"
                value={nombre}
                onChange={(e) => setNombre(e.target.value)}
                placeholder="Nombre del agente"
              />
            </div>
            <div className="field agt-campo-ancho">
              <label htmlFor="agt-descripcion">Descripción</label>
              <input
                id="agt-descripcion"
                type="text"
                value={descripcion}
                onChange={(e) => setDescripcion(e.target.value)}
                placeholder="Descripción breve"
              />
            </div>
            <div className="field agt-campo-ancho">
              <label htmlFor="agt-objetivo">Objetivo</label>
              <input
                id="agt-objetivo"
                type="text"
                value={objetivo}
                onChange={(e) => setObjetivo(e.target.value)}
                placeholder="Objetivo del agente"
              />
            </div>
            <div className="field agt-campo-ancho">
              <label htmlFor="agt-instrucciones">Instrucciones</label>
              <textarea
                id="agt-instrucciones"
                value={instrucciones}
                onChange={(e) => setInstrucciones(e.target.value)}
                placeholder="Instrucciones para el agente"
                rows={4}
              />
            </div>
            <div className="field">
              <label htmlFor="agt-proveedor">Proveedor</label>
              <select
                id="agt-proveedor"
                value={proveedor}
                onChange={(e) => setProveedor(e.target.value as ProveedorAgente)}
              >
                {PROVEEDORES.map((opcion) => (
                  <option key={opcion} value={opcion}>
                    {ETIQUETA_PROVEEDOR[opcion]}
                  </option>
                ))}
              </select>
            </div>
            <div className="field">
              <label htmlFor="agt-modelo">Modelo</label>
              <input
                id="agt-modelo"
                type="text"
                value={modelo}
                onChange={(e) => setModelo(e.target.value)}
                placeholder={PLACEHOLDER_MODELO[proveedor]}
              />
            </div>
            <div className="field">
              <label htmlFor="agt-base">Base de conocimiento</label>
              <input
                id="agt-base"
                type="text"
                value={baseConocimiento}
                onChange={(e) => setBaseConocimiento(e.target.value)}
                placeholder="Ej. manual de soporte, FAQ de ventas"
              />
            </div>
            <div className="field">
              <label htmlFor="agt-pasos">Límite de pasos</label>
              <input
                id="agt-pasos"
                type="number"
                min={1}
                step={1}
                value={limitePasos}
                onChange={(e) => setLimitePasos(e.target.value)}
              />
            </div>
            <div className="field">
              <label htmlFor="agt-presupuesto">Presupuesto (MXN)</label>
              <input
                id="agt-presupuesto"
                type="number"
                min={0}
                step="any"
                value={presupuestoMxn}
                onChange={(e) => setPresupuestoMxn(e.target.value)}
              />
            </div>
            <div className="field">
              <label htmlFor="agt-estado">Estado</label>
              <select
                id="agt-estado"
                value={estado}
                onChange={(e) => setEstado(e.target.value as EstadoAgente)}
              >
                {ESTADOS_AGENTE.map((opcion) => (
                  <option key={opcion} value={opcion}>
                    {ETIQUETA_ESTADO[opcion]}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <fieldset className="agt-checks">
            <legend>Herramientas</legend>
            <div className="agt-checks-lista">
              {HERRAMIENTAS.map((herramienta) => (
                <label key={herramienta} className="agt-check">
                  <input
                    type="checkbox"
                    checked={herramientas.includes(herramienta)}
                    onChange={() =>
                      setHerramientas((prev) =>
                        alternarEnLista(herramienta, prev, HERRAMIENTAS),
                      )
                    }
                  />
                  <span>{herramienta}</span>
                </label>
              ))}
            </div>
          </fieldset>

          <fieldset className="agt-checks">
            <legend>Canales</legend>
            <div className="agt-checks-lista">
              {CANALES_AGENTE.map((canal) => (
                <label key={canal} className="agt-check">
                  <input
                    type="checkbox"
                    checked={canales.includes(canal)}
                    onChange={() =>
                      setCanales((prev) => alternarEnLista(canal, prev, CANALES_AGENTE))
                    }
                  />
                  <span>{canal}</span>
                </label>
              ))}
            </div>
          </fieldset>

          <div className="agt-form-acciones">
            <button type="submit" className="btn btn-primary" disabled={guardando}>
              {guardando
                ? 'Guardando…'
                : enEdicion
                  ? 'Guardar cambios'
                  : 'Crear agente'}
            </button>
            {enEdicion && (
              <button
                type="button"
                className="btn btn-secondary"
                onClick={limpiarFormulario}
                disabled={guardando}
              >
                Cancelar edición
              </button>
            )}
          </div>
        </form>
      </section>

      <section className="panel" aria-labelledby="agt-lista-titulo">
        <h2 id="agt-lista-titulo" className="panel-title">
          Agentes configurados
        </h2>
        {cargando ? (
          <p className="agt-vacio">Cargando agentes…</p>
        ) : filtrados.length === 0 ? (
          <p className="agt-vacio">
            {agentes.length === 0
              ? 'Todavía no hay agentes. Crea el primero con el formulario.'
              : 'Ningún agente coincide con la búsqueda por nombre.'}
          </p>
        ) : (
          <div className="tabla-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Nombre</th>
                  <th>Proveedor / Modelo</th>
                  <th>Estado</th>
                  <th>Herramientas</th>
                  <th>Pasos</th>
                  <th>Presupuesto</th>
                  <th>Acciones</th>
                </tr>
              </thead>
              <tbody>
                {filtrados.map((agente) => (
                  <tr key={agente.id}>
                    <td>
                      <strong className="agt-nombre">{agente.nombre}</strong>
                      <div className="agt-secundario">v{agente.version}</div>
                      {agente.descripcion && (
                        <div className="agt-secundario">{agente.descripcion}</div>
                      )}
                      {agente.objetivo && (
                        <div className="agt-secundario">Objetivo: {agente.objetivo}</div>
                      )}
                    </td>
                    <td>
                      <div>{ETIQUETA_PROVEEDOR[agente.proveedor] ?? agente.proveedor}</div>
                      <div className="agt-secundario">
                        {agente.modelo ||
                          (agente.proveedor === 'local' ? 'Modo local del servidor' : '—')}
                      </div>
                    </td>
                    <td>
                      <span className={`badge agt-estado-${agente.estado}`}>
                        {ETIQUETA_ESTADO[agente.estado]}
                      </span>
                    </td>
                    <td>
                      {agente.herramientas.length > 0 ? (
                        <span className="etiquetas agt-chips">
                          {agente.herramientas.map((herramienta) => (
                            <span key={herramienta} className="tag">
                              {herramienta}
                            </span>
                          ))}
                        </span>
                      ) : (
                        '—'
                      )}
                    </td>
                    <td>{agente.limitePasos}</td>
                    <td>{formatearMoneda(agente.presupuestoMxn)}</td>
                    <td>
                      <div className="agt-acciones">
                        <button
                          type="button"
                          className="btn btn-secondary btn-small"
                          onClick={() => iniciarEdicion(agente)}
                          disabled={guardando}
                        >
                          Editar
                        </button>
                        <button
                          type="button"
                          className="btn btn-secondary btn-small"
                          onClick={() => void handleAlternarEstado(agente)}
                          disabled={guardando}
                        >
                          {agente.estado === 'activo' ? 'Pausar' : 'Activar'}
                        </button>
                        <button
                          type="button"
                          className="btn btn-danger btn-small"
                          onClick={() => void handleEliminar(agente)}
                          disabled={guardando}
                        >
                          Eliminar
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="panel" aria-labelledby="agt-runs-titulo">
        <h2 id="agt-runs-titulo" className="panel-title">
          Ejecuciones recientes
        </h2>
        {cargando ? (
          <p className="agt-vacio">Cargando ejecuciones…</p>
        ) : runs.length === 0 ? (
          <p className="agt-vacio">
            Aún no hay ejecuciones registradas. Se registran cuando el chatbot o un canal usa un
            agente.
          </p>
        ) : (
          <div className="tabla-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Fecha</th>
                  <th>Agente</th>
                  <th>Proveedor / Modelo</th>
                  <th>Estado</th>
                  <th>Tokens E/S</th>
                  <th>Duración</th>
                  <th>Costo estimado</th>
                </tr>
              </thead>
              <tbody>
                {runs.map((run) => {
                  const agenteRun = run.agenteId ? agentePorId.get(run.agenteId) : undefined
                  return (
                    <tr key={run.id}>
                      <td>{formatearFecha(run.creadoEn)}</td>
                      <td>{agenteRun ? agenteRun.nombre : idCorto(run.agenteId)}</td>
                      <td>
                        <div>{run.proveedor || '—'}</div>
                        {run.modelo && <div className="agt-secundario">{run.modelo}</div>}
                      </td>
                      <td>
                        <span className={`badge agt-run-${run.estado}`}>
                          {ETIQUETA_RUN[run.estado] ?? run.estado}
                        </span>
                        {run.detalle && <div className="agt-secundario">{run.detalle}</div>}
                      </td>
                      <td>
                        {run.tokensEntrada} / {run.tokensSalida}
                      </td>
                      <td>{run.duracionMs} ms</td>
                      <td>
                        {formatearCostoEstimado(run.costoEstimado)}{' '}
                        <span className="agt-secundario">(estimado)</span>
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
