import type { CRMData } from '../types'
import './Reports.css'

function contar(valores: string[]): [string, number][] {
  const mapa = new Map<string, number>()
  for (const v of valores) mapa.set(v, (mapa.get(v) ?? 0) + 1)
  return [...mapa.entries()].sort((a, b) => b[1] - a[1])
}

function Barras({ titulo, filas }: { titulo: string; filas: [string, number][] }) {
  const maximo = Math.max(1, ...filas.map(([, n]) => n))
  return (
    <div>
      <h3 className="rep-titulo">{titulo}</h3>
      {filas.length === 0 && <p>Sin datos.</p>}
      {filas.map(([nombre, n]) => (
        <div className="rep-fila" key={nombre}>
          <span>{nombre}</span>
          <div className="rep-pista">
            <div className="rep-barra" style={{ width: `${(n / maximo) * 100}%` }} />
          </div>
          <strong>{n}</strong>
        </div>
      ))}
    </div>
  )
}

/** Comillas dobles y prefijo ' para que Excel no interprete el texto como fórmula. */
function celda(valor: string | number): string {
  const texto = String(valor)
  const seguro = /^[=+\-@\t\r]/.test(texto) ? `'${texto}` : texto
  return `"${seguro.replace(/"/g, '""')}"`
}

export default function Reports({ datos }: { datos: CRMData }) {
  const ganadas = datos.oportunidades.filter((o) => o.etapa === 'Ganado').length
  const cerradas = ganadas + datos.oportunidades.filter((o) => o.etapa === 'Perdido').length

  function exportar() {
    const nombres = new Map(datos.contactos.map((c) => [c.id, c.nombre]))
    const filas = [
      ['Oportunidad', 'Contacto', 'Etapa', 'Valor MXN', 'Creada'],
      ...datos.oportunidades.map((o) => [
        o.nombre,
        nombres.get(o.contactoId) ?? '',
        o.etapa,
        o.valor,
        o.fechaCreacion.slice(0, 10),
      ]),
    ]
    // BOM para que Excel lea bien los acentos.
    const csv = '\uFEFF' + filas.map((f) => f.map(celda).join(',')).join('\r\n')
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }))
    const enlace = document.createElement('a')
    enlace.href = url
    enlace.download = 'oportunidades.csv'
    enlace.click()
    URL.revokeObjectURL(url)
  }

  return (
    <section className="panel">
      <div className="rep-cabecera">
        <h2 className="panel-title">Reportes</h2>
        <button type="button" className="btn btn-secondary btn-small" onClick={exportar}>
          Exportar oportunidades (CSV)
        </button>
      </div>
      <p>
        Tasa de cierre:{' '}
        <strong>{cerradas ? `${Math.round((ganadas / cerradas) * 100)} %` : 'sin cierres aún'}</strong>
        {cerradas > 0 && ` (${ganadas} ganadas de ${cerradas} cerradas)`}
      </p>
      <div className="rep-grid">
        <Barras titulo="Conversaciones por canal" filas={contar(datos.conversaciones.map((c) => c.canal))} />
        <Barras
          titulo="Conversaciones por categoría"
          filas={contar(datos.conversaciones.map((c) => c.categoria || 'Sin clasificar'))}
        />
      </div>
    </section>
  )
}
