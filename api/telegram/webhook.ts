/**
 * Webhook de Telegram: https://nexo-crm-wheat.vercel.app/api/telegram/webhook
 *
 * Valida el secret, confirma a Telegram enseguida y reenvía el update a la
 * función de Supabase `telegram-webhook`, que guarda el mensaje y responde.
 * El token del bot vive solo en Supabase Secrets.
 *
 * Variables en Vercel: TELEGRAM_SECRET_TOKEN y VITE_SUPABASE_URL.
 * Rotar el secret: cambiarlo en Vercel y en Supabase Secrets, redesplegar y
 * volver a llamar a setWebhook con el mismo valor en `secret_token`.
 */
import { timingSafeEqual } from 'node:crypto'
import { waitUntil } from '@vercel/functions'

function secretoValido(recibido: string | null, esperado: string): boolean {
  const a = Buffer.from(recibido ?? '')
  const b = Buffer.from(esperado)
  return a.length === b.length && timingSafeEqual(a, b)
}

async function reenviar(url: string, secreto: string, cuerpo: string): Promise<void> {
  for (let intento = 1; intento <= 3; intento++) {
    try {
      const r = await fetch(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Telegram-Bot-Api-Secret-Token': secreto,
        },
        body: cuerpo,
      })
      if (r.ok) return
      console.error(`telegram-webhook respondió ${r.status} (intento ${intento})`)
      // Solo se reintenta si la función no llegó a ejecutarse.
      if (![502, 503, 504].includes(r.status)) return
    } catch (error) {
      console.error(`No se pudo reenviar el update (intento ${intento})`, error)
    }
    await new Promise((ok) => setTimeout(ok, intento * 1000))
  }
}

export function GET(): Response {
  const configurado = Boolean(process.env.TELEGRAM_SECRET_TOKEN && process.env.VITE_SUPABASE_URL)
  return Response.json({ ok: configurado }, { status: configurado ? 200 : 503 })
}

export async function POST(request: Request): Promise<Response> {
  const secreto = process.env.TELEGRAM_SECRET_TOKEN?.trim()
  const supabase = process.env.VITE_SUPABASE_URL?.trim()
  // Sin configuración se responde 503 para que Telegram reintente más tarde.
  if (!secreto || !supabase) return Response.json({ error: 'Sin configurar' }, { status: 503 })
  if (!secretoValido(request.headers.get('x-telegram-bot-api-secret-token'), secreto)) {
    return Response.json({ error: 'No autorizado' }, { status: 401 })
  }
  const cuerpo = await request.text()
  waitUntil(reenviar(`${supabase}/functions/v1/telegram-webhook`, secreto, cuerpo))
  return Response.json({ ok: true })
}
