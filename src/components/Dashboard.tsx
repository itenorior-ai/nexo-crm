import { ETAPAS_OPORTUNIDAD } from '../types'
import type { CRMData, EtapaOportunidad } from '../types'

function formatearMoneda(valor: number): string {
  return new Intl.NumberFormat('es-MX', {
    style: 'currency',
    currency: 'MXN',
  }).format(valor)
}

function formatearFecha(fecha: string): string {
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

export default function Dashboard({ datos }: { datos: CRMData }) {
  const totalContactos = datos.contactos.length

  const conversacionesAbiertas = datos.conversaciones.filter(
    (c) => c.estado === 'Abierta',
  ).length
  const conversacionesPendientes = datos.conversaciones.filter(
    (c) => c.estado === 'Pendiente',
  ).length
  const conversacionesResueltas = datos.conversaciones.filter(
    (c) => c.estado === 'Resuelta',
  ).length

  const oportunidadesActivas = datos.oportunidades.filter(
    (o) => o.etapa !== 'Ganado' && o.etapa !== 'Perdido',
  )
  const valorOportunidadesActivas = oportunidadesActivas.reduce(
    (total, o) => total + o.valor,
    0,
  )

  const contactoPorId = new Map(datos.contactos.map((c) => [c.id, c]))

  const conversacionesRecientes = [...datos.conversaciones]
    .sort(
      (a, b) =>
        new Date(b.fechaUltimoMensaje).getTime() -
        new Date(a.fechaUltimoMensaje).getTime(),
    )
    .slice(0, 5)

  const pipeline = ETAPAS_OPORTUNIDAD.map((etapa: EtapaOportunidad) => {
    const deEtapa = datos.oportunidades.filter((o) => o.etapa === etapa)
    return {
      etapa,
      conteo: deEtapa.length,
      valorTotal: deEtapa.reduce((total, o) => total + o.valor, 0),
    }
  })

  return (
    <div>
      <div className="stats-grid">
        <div className="stat-card">
          <span className="stat-label">Total de contactos</span>
          <span className="stat-value">{totalContactos}</span>
        </div>
        <div className="stat-card">
          <span className="stat-label">Conversaciones abiertas</span>
          <span className="stat-value">{conversacionesAbiertas}</span>
        </div>
        <div className="stat-card">
          <span className="stat-label">Conversaciones pendientes</span>
          <span className="stat-value">{conversacionesPendientes}</span>
        </div>
        <div className="stat-card">
          <span className="stat-label">Conversaciones resueltas</span>
          <span className="stat-value">{conversacionesResueltas}</span>
        </div>
        <div className="stat-card">
          <span className="stat-label">Oportunidades activas</span>
          <span className="stat-value">{oportunidadesActivas.length}</span>
        </div>
        <div className="stat-card">
          <span className="stat-label">Valor estimado de oportunidades activas</span>
          <span className="stat-value">
            {formatearMoneda(valorOportunidadesActivas)}
          </span>
        </div>
      </div>

      <section className="panel">
        <h2 className="panel-title">Conversaciones recientes</h2>
        <div className="lista-recientes">
          {conversacionesRecientes.length === 0 ? (
            <p>No hay conversaciones registradas.</p>
          ) : (
            <div className="tabla-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th>Contacto</th>
                    <th>Canal</th>
                    <th>Estado</th>
                    <th>Prioridad</th>
                    <th>Fecha último mensaje</th>
                  </tr>
                </thead>
                <tbody>
                  {conversacionesRecientes.map((conv) => {
                    const contacto = contactoPorId.get(conv.contactoId)
                    return (
                      <tr key={conv.id}>
                        <td>{contacto ? contacto.nombre : conv.contactoId}</td>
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
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </section>

      <section className="panel">
        <h2 className="panel-title">Pipeline de oportunidades</h2>
        <div className="pipeline-summary">
          {pipeline.map((item) => (
            <div className="pipeline-summary-item" key={item.etapa}>
              <span className="stat-label">{item.etapa}</span>
              <span className="stat-value">{item.conteo}</span>
              <span>{formatearMoneda(item.valorTotal)}</span>
            </div>
          ))}
        </div>
      </section>
    </div>
  )
}
