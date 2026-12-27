import { useState } from 'react'
import type { FormEvent } from 'react'
import { obtenerSupabase } from '../services/supabase'

/**
 * Pantalla de acceso con Supabase Auth (correo + contraseña).
 * - Iniciar sesión con una cuenta existente.
 * - Registrarse con una cuenta nueva (si el proyecto pide confirmar el
 *   correo, la propia app avisará: no entras hasta confirmar).
 * Nunca se guardan contraseñas en el frontend: las valida Supabase.
 */
export default function Login() {
  const [modo, setModo] = useState<'entrar' | 'registro'>('entrar')
  const [correo, setCorreo] = useState('')
  const [contrasena, setContrasena] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [aviso, setAviso] = useState<string | null>(null)
  const [cargando, setCargando] = useState(false)

  async function manejarEnvio(e: FormEvent) {
    e.preventDefault()
    setError(null)
    setAviso(null)
    const supabase = obtenerSupabase()
    if (!supabase) {
      setError('Supabase no está configurado en esta copia de la app.')
      return
    }
    if (!correo.trim() || !contrasena) {
      setError('Escribe tu correo y contraseña.')
      return
    }
    setCargando(true)
    try {
      if (modo === 'entrar') {
        const { error: errorLogin } = await supabase.auth.signInWithPassword({
          email: correo.trim(),
          password: contrasena,
        })
        if (errorLogin) {
          setError(
            'No se pudo iniciar sesión. Revisa el correo y la contraseña (¿confirmaste tu cuenta si te registraste hace poco?).',
          )
        }
      } else {
        const { data, error: errorRegistro } = await supabase.auth.signUp({
          email: correo.trim(),
          password: contrasena,
        })
        if (errorRegistro) {
          setError(`No se pudo crear la cuenta: ${errorRegistro.message}`)
        } else if (!data.session) {
          setAviso(
            'Cuenta creada. Revisa tu correo para confirmarla; al confirmarla podrás entrar con tu contraseña.',
          )
          setModo('entrar')
        }
      }
    } catch {
      setError('Ocurrió un error de conexión. Inténtalo de nuevo.')
    } finally {
      setCargando(false)
    }
  }

  return (
    <div className="login-pantalla">
      <section className="panel login-tarjeta">
        <div className="logo login-logo">
          <span className="logo-marca" aria-hidden="true">N</span>
          <span>NEXO — AI Operations Hub</span>
        </div>
        <h1>{modo === 'entrar' ? 'Iniciar sesión' : 'Crear cuenta'}</h1>
        <p className="login-texto">
          Accede al CRM con tu cuenta. Los datos se protegen por usuario en
          Supabase; las contraseñas nunca pasan por esta página.
        </p>

        {error && (
          <p className="mensaje-error" role="alert">{error}</p>
        )}
        {aviso && (
          <p className="aviso-simulado" role="status">{aviso}</p>
        )}

        <form onSubmit={manejarEnvio} className="respuesta-form">
          <label className="field">
            Correo electrónico
            <input
              type="email"
              value={correo}
              onChange={(e) => setCorreo(e.target.value)}
              placeholder="tu@correo.com"
              autoComplete="email"
              required
            />
          </label>
          <label className="field">
            Contraseña
            <input
              type="password"
              value={contrasena}
              onChange={(e) => setContrasena(e.target.value)}
              placeholder="********"
              autoComplete={modo === 'entrar' ? 'current-password' : 'new-password'}
              required
            />
          </label>
          <button type="submit" className="btn btn-primary" disabled={cargando}>
            {cargando
              ? 'Procesando…'
              : modo === 'entrar'
                ? 'Entrar al CRM'
                : 'Crear mi cuenta'}
          </button>
        </form>

        <button
          type="button"
          className="btn btn-secondary"
          onClick={() => {
            setModo(modo === 'entrar' ? 'registro' : 'entrar')
            setError(null)
            setAviso(null)
          }}
        >
          {modo === 'entrar'
            ? '¿No tienes cuenta? Regístrate'
            : 'Ya tengo cuenta: iniciar sesión'}
        </button>
      </section>
    </div>
  )
}
