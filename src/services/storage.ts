import { crearDatosIniciales } from '../data/seed'
import type { CRMData } from '../types'

export const STORAGE_KEY = 'nexo-crm-data-v1'

export function generarId(): string {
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

function tieneFormaValida(datos: unknown): datos is CRMData {
  if (typeof datos !== 'object' || datos === null) {
    return false
  }
  const registro = datos as Record<string, unknown>
  return (
    Array.isArray(registro.contactos) &&
    Array.isArray(registro.conversaciones) &&
    Array.isArray(registro.oportunidades)
  )
}

export function cargarDatos(): CRMData {
  let raw: string | null = null
  try {
    raw = localStorage.getItem(STORAGE_KEY)
  } catch (error) {
    console.error('Error al leer datos desde localStorage.', error)
    const seed = crearDatosIniciales()
    try {
      guardarDatos(seed)
    } catch (guardarError) {
      console.error('Error al guardar los datos iniciales.', guardarError)
    }
    return seed
  }

  if (raw === null) {
    const seed = crearDatosIniciales()
    try {
      guardarDatos(seed)
    } catch (error) {
      console.error('Error al guardar los datos iniciales.', error)
    }
    return seed
  }

  try {
    const parsed: unknown = JSON.parse(raw)
    if (!tieneFormaValida(parsed)) {
      throw new Error('La estructura de los datos guardados no es válida.')
    }
    return parsed
  } catch (error) {
    console.error('Error al cargar los datos guardados. Se restaurarán los datos iniciales.', error)
    try {
      localStorage.setItem(`${STORAGE_KEY}-respaldo`, raw)
    } catch (respaldoError) {
      console.error('No se pudo guardar la copia de respaldo de los datos.', respaldoError)
    }
    const seed = crearDatosIniciales()
    try {
      guardarDatos(seed)
    } catch (guardarError) {
      console.error('Error al guardar los datos iniciales de restauración.', guardarError)
    }
    return seed
  }
}

export function guardarDatos(datos: CRMData): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(datos))
  } catch (error) {
    console.error('Error al guardar datos en localStorage.', error)
    throw new Error('No se pudo guardar los datos. Inténtalo de nuevo.')
  }
}
