import { useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import { obtenerSupabase } from '../services/supabase'
import './AutomationCenter.css'

interface ConfigN8n {
  url?: string
  urlGuardada?: string
  secreto?: string
  habilitado?: boolean
}

interface Evento {
  id: string
  canal: string
  tipo: string
  creado_en: string
}

const FLUJOS = [
  {
    nombre: 'W1 · Clasificador de clientes',
    archivo: 'nexo-w1-clasificador.json',
    pasos: 'Mensaje nuevo → clasifica → guarda la categoría → si es queja o urgencia, pasa a humano.',
  },
  {
    nombre: 'W2 · Atención inteligente',
    archivo: 'nexo-w2-atencion-inteligente.json',
    pasos: 'Según el modo: acuse automático, borrador para aprobar o derivación a una persona.',
  },
  {
    nombre: 'W3 · Seguimiento comercial',
    archivo: 'nexo-w3-seguimiento.json',
    pasos: 'Cada día a las 9:00 crea tareas para las oportunidades abiertas sin seguimiento.',
  },
]

export default function AutomationCenter() {
  const [url, setUrl] = useState('')
  const [secreto, setSecreto] = useState('')
  const [habilitado, setHabilitado] = useState(false)
  const [secretoGuardado, setSecretoGuardado] = useState('')
  const [eventos, setEventos] = useState<Evento[]>([])
  const [aviso, setAviso] = useState<{ ok: boolean; texto: string } | null>(null)
  const [cargando, setCargando] = useState(true)
  const sb = obtenerSupabase()

  useEffect(() => {
    if (!sb) {
      setCargando(false)
      return
    }
    void Promise.all([
      sb.from('configuraciones').select('valor').eq('clave', 'n8n').maybeSingle(),
      sb
        .from('webhook_eventos')
        .select('id, canal, tipo, creado_en')
        .order('creado_en', { ascending: false })
        .limit(15),
    ]).then(([config, ev]) => {
      const valor = (config.data?.valor ?? {}) as ConfigN8n
      setUrl(valor.url || valor.urlGuardada || '')
      setHabilitado(Boolean(valor.url))
      setSecretoGuardado(valor.secreto ?? '')
      setEventos((ev.data ?? []) as Evento[])
      const error = config.error ?? ev.error
      if (error) setAviso({ ok: false, texto: `No se pudo leer: ${error.message}` })
      setCargando(false)
    })
  }, [sb])

  async function guardar(e: FormEvent) {
    e.preventDefault()
    if (!sb) return
    const limpia = url.trim()
    if (habilitado && !limpia.startsWith('https://')) {
      setAviso({ ok: false, texto: 'La URL del webhook debe empezar con https://' })
      return
    }
    const nuevoSecreto = secreto || secretoGuardado
    // La base de datos envía eventos a `url`; si está apagado se deja vacía.
    const valor: ConfigN8n = {
      url: habilitado ? limpia : '',
      urlGuardada: limpia,
      secreto: nuevoSecreto,
      habilitado,
    }
    const { error } = await sb
      .from('configuraciones')
      .upsert({ clave: 'n8n', valor, actualizado_en: new Date().toISOString() })
    if (error) {
      setAviso({ ok: false, texto: `No se pudo guardar: ${error.message}` })
      return
    }
    setSecretoGuardado(nuevoSecreto)
    setSecreto('')
    setAviso({
      ok: true,
      texto: habilitado
        ? 'Guardado. El CRM avisará a n8n en cada mensaje nuevo y cambio de oportunidad.'
        : 'Guardado. El envío a n8n está apagado.',
    })
  }

  return (
    <div className="auto-wrap">
      <section className="panel">
        <h2 className="panel-title">Salida hacia n8n</h2>
        {!sb && <p>Esta sección necesita la base de datos Supabase.</p>}
        {aviso && (
          <p className={aviso.ok ? 'mensaje-exito' : 'mensaje-error'} role="status">
            {aviso.texto}
          </p>
        )}
        <form className="form-grid" onSubmit={(e) => void guardar(e)}>
          <label className="field">
            URL del webhook de n8n
            <input
              type="url"
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              placeholder="https://tu-n8n/webhook/nexo-clasificar"
            />
          </label>
          <label className="field">
            Secreto compartido
            <input
              type="password"
              autoComplete="new-password"
              value={secreto}
              onChange={(e) => setSecreto(e.target.value)}
              placeholder={secretoGuardado ? '•••••• (guardado)' : 'x-webhook-secret'}
            />
          </label>
          <label className="auto-check">
            <input
              type="checkbox"
              checked={habilitado}
              onChange={(e) => setHabilitado(e.target.checked)}
            />
            Activado
          </label>
          <button type="submit" className="btn btn-primary" disabled={!sb || cargando}>
            Guardar
          </button>
        </form>
      </section>

      <section className="panel">
        <h2 className="panel-title">Flujos disponibles</h2>
        <p className="auto-nota">
          Están en la carpeta <code>automatizaciones/</code> del proyecto. Impórtalos en tu n8n para
          activarlos; desde esta pantalla no se ejecutan.
        </p>
        <div className="auto-grid">
          {FLUJOS.map((f) => (
            <article key={f.archivo} className="auto-card">
              <h3>{f.nombre}</h3>
              <p>{f.pasos}</p>
              <code>{f.archivo}</code>
            </article>
          ))}
        </div>
      </section>

      <section className="panel">
        <h2 className="panel-title">Eventos recientes</h2>
        {cargando ? (
          <p>Cargando…</p>
        ) : eventos.length === 0 ? (
          <p>Aún no hay eventos registrados.</p>
        ) : (
          <div className="tabla-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Fecha</th>
                  <th>Canal</th>
                  <th>Tipo</th>
                </tr>
              </thead>
              <tbody>
                {eventos.map((ev) => (
                  <tr key={ev.id}>
                    <td>{new Date(ev.creado_en).toLocaleString('es-MX')}</td>
                    <td>{ev.canal}</td>
                    <td>{ev.tipo}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  )
}
