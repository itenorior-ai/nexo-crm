export type Canal =
  | 'WhatsApp'
  | 'Instagram'
  | 'Facebook'
  | 'Telegram'
  | 'Correo electrónico'
  | 'Web'
export type EstadoConversacion = 'Abierta' | 'Pendiente' | 'Resuelta'
export type Prioridad = 'Baja' | 'Media' | 'Alta'
export type EtapaOportunidad = 'Nuevo prospecto' | 'Contactado' | 'Calificado' | 'Cotización' | 'En negociación' | 'Ganado' | 'Perdido'

export interface Contact {
  id: string
  nombre: string
  correo: string
  telefono: string
  empresa: string
  canalOrigen: Canal
  etiquetas: string[]
  notas: string
  fechaRegistro: string
}

export interface Message {
  id: string
  autor: 'contacto' | 'agente'
  contenido: string
  fecha: string
  /** Borrador generado por IA en modo copiloto: guardado, NO enviado al cliente. */
  esBorrador?: boolean
}

export type ModoControl = 'humano' | 'copiloto' | 'autonomo'

export const MODOS_CONTROL: ModoControl[] = ['humano', 'copiloto', 'autonomo']

export interface Conversation {
  id: string
  contactoId: string
  canal: Canal
  mensajes: Message[]
  fechaUltimoMensaje: string
  prioridad: Prioridad
  estado: EstadoConversacion
  etiquetas: string[]
  /** Modo de control humano/IA (HITL). Default 'humano' en BD. */
  modoControl?: ModoControl
  motivoEscalamiento?: string
  /** Clasificación IA validada (Ventas, Soporte, Quejas, …). '' = sin clasificar. */
  categoria?: string
  /** Resumen generado por IA (Fase 3). */
  resumenIA?: string
  /** Responsable asignado (correo/nombre visible). '' = sin asignar. */
  asignadoA?: string
}

export interface Opportunity {
  id: string
  nombre: string
  contactoId: string
  valor: number
  etapa: EtapaOportunidad
  notas: string
  fechaCreacion: string
}

export interface CRMData {
  contactos: Contact[]
  conversaciones: Conversation[]
  oportunidades: Opportunity[]
}

export const CANALES: Canal[] = [
  'WhatsApp',
  'Instagram',
  'Facebook',
  'Telegram',
  'Correo electrónico',
  'Web',
]

export const ESTADOS_CONVERSACION: EstadoConversacion[] = [
  'Abierta',
  'Pendiente',
  'Resuelta',
]

export const PRIORIDADES: Prioridad[] = ['Baja', 'Media', 'Alta']

export const ETAPAS_OPORTUNIDAD: EtapaOportunidad[] = [
  'Nuevo prospecto',
  'Contactado',
  'Calificado',
  'Cotización',
  'En negociación',
  'Ganado',
  'Perdido',
]
