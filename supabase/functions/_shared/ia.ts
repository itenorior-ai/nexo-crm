// Helpers compartidos de IA para Edge Functions (Deno).
// Cadena de proveedores: OpenRouter -> Claude (Anthropic) -> ChatGPT (OpenAI).
// Secretos leídos: OPENROUTER_API_KEY / OPENROUTER_MODEL (opc.),
// ANTHROPIC_API_KEY / CHATBOT_MODEL_CLAUDE (opc.),
// OPENAI_API_KEY / CHATBOT_MODEL_OPENAI (opc.),
// más SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY vía crearClienteAdmin()
// para registrar cada ejecución en agente_runs (best-effort).
import { crearClienteAdmin } from './crm.ts'

export const CATEGORIAS_IA = [
  'Ventas',
  'Soporte',
  'Facturación',
  'Quejas',
  'Información general',
  'Urgencias',
  'Otros',
]

/**
 * Clasifica un mensaje entrante por palabras clave, en local (sin IA).
 *
 * Normaliza a minúsculas y quita diacríticos (NFD), así "envío" busca
 * como "envio" y "pésimo" como "pesimo".
 *
 * ORDEN DE PRIORIDAD (gana la primera categoría que coincida):
 *   1. Quejas            queja|reclam|mal servicio|pesimo|molesto
 *   2. Urgencias         urgente|urgencia|emergencia|ya mismo|ahora mismo
 *   3. Facturación       factura|pago|reembolso|cobro
 *   4. Ventas            cotiz|precio|costo|cuesta|comprar|venta|descuento|envio
 *   5. Soporte           problema|error|no funciona|soporte|ayuda
 *   6. Información general  horario|informaci|donde|direccion|telefono|correo
 *   7. Otros             (sin coincidencias)
 *
 * Ojo con solapes: "precio"/"cuesta" NO están en Información general
 * (caen en Ventas, prioridad 4) y una queja urgente gana a todo lo demás.
 */
export function clasificarMensaje(texto: string): string {
  const limpio = (typeof texto === 'string' ? texto : '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
  const contiene = (...palabras: string[]): boolean =>
    palabras.some((p) => limpio.includes(p))

  if (contiene('queja', 'reclam', 'mal servicio', 'pesimo', 'molesto', 'molesta')) {
    return 'Quejas'
  }
  if (contiene('urgente', 'urgencia', 'emergencia', 'ya mismo', 'ahora mismo')) {
    return 'Urgencias'
  }
  if (contiene('factura', 'pago', 'reembolso', 'cobro')) {
    return 'Facturación'
  }
  if (contiene('cotiz', 'precio', 'costo', 'cuesta', 'comprar', 'venta', 'descuento', 'envio')) {
    return 'Ventas'
  }
  if (contiene('problema', 'error', 'no funciona', 'soporte', 'ayuda')) {
    return 'Soporte'
  }
  if (contiene('horario', 'informaci', 'donde', 'direccion', 'telefono', 'correo')) {
    return 'Información general'
  }
  return 'Otros'
}

export interface ResultadoIA {
  texto: string
  proveedor: 'openrouter' | 'claude' | 'chatgpt'
  modelo: string
  tokensEntrada: number
  tokensSalida: number
}

interface ParamsRegistrarRun {
  agenteId?: string | null
  agenteNombre?: string
  conversacionId?: string | null
  proveedor: string
  modelo: string
  tokensEntrada: number
  tokensSalida: number
  duracionMs: number
  estado: 'ok' | 'error' | 'omitido'
  detalle: string
}

/**
 * Inserta el run en agente_runs con cliente admin. Best-effort: cualquier
 * fallo se loguea y se traga (nunca rompe la respuesta de IA).
 * Si solo viene agenteNombre (sin id), intenta resolver el id en agentes.
 * No registra contenido sensible: solo proveedor, modelo, tokens y un
 * detalle corto sin secretos ni texto del cliente.
 */
async function registrarRun(params: ParamsRegistrarRun): Promise<void> {
  try {
    const supabase = crearClienteAdmin()
    let agenteId: string | null = params.agenteId ?? null
    if (!agenteId && params.agenteNombre) {
      try {
        const { data } = await supabase
          .from('agentes')
          .select('id')
          .eq('nombre', params.agenteNombre)
          .limit(1)
        const encontrado = Array.isArray(data) ? (data[0] as { id?: unknown } | undefined) : undefined
        if (encontrado?.id) agenteId = String(encontrado.id)
      } catch (error) {
        console.error('No se pudo resolver el agente por nombre para agente_runs:', error)
      }
    }

    const { error } = await supabase.from('agente_runs').insert({
      agente_id: agenteId,
      conversacion_id: params.conversacionId ?? null,
      proveedor: params.proveedor,
      modelo: params.modelo,
      tokens_entrada: params.tokensEntrada,
      tokens_salida: params.tokensSalida,
      costo_estimado: 0,
      duracion_ms: params.duracionMs,
      estado: params.estado,
      detalle: params.detalle,
    })
    if (error) console.error('No se pudo registrar agente_run:', error.message)
  } catch (error) {
    console.error('No se pudo registrar agente_run:', error)
  }
}

function numeroSeguro(valor: unknown): number {
  const n = Number(valor ?? 0)
  return Number.isFinite(n) ? n : 0
}

/**
 * Ejecuta una petición de IA siguiendo la cadena OpenRouter -> Claude ->
 * ChatGPT, usando la primera clave disponible que responda bien.
 * Devuelve null si no hay claves ('omitido') o si todos los proveedores
 * con clave fallan ('error'); en ambos casos registra el run.
 * modeloForzado solo aplica al primer proveedor (OpenRouter).
 */
export async function ejecutarIA(opts: {
  system: string
  mensaje: string
  agenteNombre?: string
  agenteId?: string | null
  conversacionId?: string | null
  modeloForzado?: string
}): Promise<ResultadoIA | null> {
  const inicio = Date.now()
  const duracionMs = (): number => Math.max(0, Date.now() - inicio)
  const prefijoAgente = opts.agenteNombre ? `agente=${opts.agenteNombre}; ` : ''

  const openrouterKey = (Deno.env.get('OPENROUTER_API_KEY') ?? '').trim()
  const anthropicKey = (Deno.env.get('ANTHROPIC_API_KEY') ?? '').trim()
  const openaiKey = (Deno.env.get('OPENAI_API_KEY') ?? '').trim()
  const hayClaves = Boolean(openrouterKey || anthropicKey || openaiKey)

  let ultimoIntento: { proveedor: ResultadoIA['proveedor']; modelo: string } | null = null
  const fallos: string[] = []

  // 1) OpenRouter
  if (openrouterKey) {
    const modelo =
      opts.modeloForzado?.trim() ||
      (Deno.env.get('OPENROUTER_MODEL') ?? '').trim() ||
      'openai/gpt-4o-mini'
    ultimoIntento = { proveedor: 'openrouter', modelo }
    try {
      const resp = await fetch('https://openrouter.ai/api/v1/chat/completions', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${openrouterKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          model: modelo,
          temperature: 0,
          messages: [
            { role: 'system', content: opts.system },
            { role: 'user', content: opts.mensaje },
          ],
        }),
      })
      if (!resp.ok) {
        fallos.push(`openrouter:${resp.status}`)
        console.error(`OpenRouter respondió ${resp.status}`)
      } else {
        const datos = await resp.json()
        const crudo = datos.choices?.[0]?.message?.content
        const texto = typeof crudo === 'string' ? crudo.trim() : ''
        if (texto) {
          const resultado: ResultadoIA = {
            texto,
            proveedor: 'openrouter',
            modelo,
            tokensEntrada: numeroSeguro(datos.usage?.prompt_tokens),
            tokensSalida: numeroSeguro(datos.usage?.completion_tokens),
          }
          await registrarRun({
            agenteId: opts.agenteId ?? null,
            agenteNombre: opts.agenteNombre,
            conversacionId: opts.conversacionId ?? null,
            proveedor: resultado.proveedor,
            modelo: resultado.modelo,
            tokensEntrada: resultado.tokensEntrada,
            tokensSalida: resultado.tokensSalida,
            duracionMs: duracionMs(),
            estado: 'ok',
            detalle: `${prefijoAgente}tokens reportados por el proveedor; costo estimado pendiente de tarifa`,
          })
          return resultado
        }
        fallos.push('openrouter:respuesta_vacia')
      }
    } catch (error) {
      fallos.push('openrouter:error_red')
      console.error('Error llamando a OpenRouter:', error)
    }
  }

  // 2) Claude (Anthropic)
  if (anthropicKey) {
    const modelo =
      (Deno.env.get('CHATBOT_MODEL_CLAUDE') ?? '').trim() || 'claude-sonnet-4-5'
    ultimoIntento = { proveedor: 'claude', modelo }
    try {
      const resp = await fetch('https://api.anthropic.com/v1/messages', {
        method: 'POST',
        headers: {
          'x-api-key': anthropicKey,
          'anthropic-version': '2023-06-01',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          model: modelo,
          max_tokens: 500,
          system: opts.system,
          messages: [{ role: 'user', content: opts.mensaje }],
        }),
      })
      if (!resp.ok) {
        fallos.push(`claude:${resp.status}`)
        console.error(`Anthropic respondió ${resp.status}`)
      } else {
        const datos = await resp.json()
        const texto = (Array.isArray(datos.content) ? datos.content : [])
          .map((b: { text?: unknown }) => (typeof b?.text === 'string' ? b.text : ''))
          .join('')
          .trim()
        if (texto) {
          const resultado: ResultadoIA = {
            texto,
            proveedor: 'claude',
            modelo,
            tokensEntrada: numeroSeguro(datos.usage?.input_tokens),
            tokensSalida: numeroSeguro(datos.usage?.output_tokens),
          }
          await registrarRun({
            agenteId: opts.agenteId ?? null,
            agenteNombre: opts.agenteNombre,
            conversacionId: opts.conversacionId ?? null,
            proveedor: resultado.proveedor,
            modelo: resultado.modelo,
            tokensEntrada: resultado.tokensEntrada,
            tokensSalida: resultado.tokensSalida,
            duracionMs: duracionMs(),
            estado: 'ok',
            detalle: `${prefijoAgente}tokens reportados por el proveedor; costo estimado pendiente de tarifa`,
          })
          return resultado
        }
        fallos.push('claude:respuesta_vacia')
      }
    } catch (error) {
      fallos.push('claude:error_red')
      console.error('Error llamando a Anthropic:', error)
    }
  }

  // 3) ChatGPT (OpenAI)
  if (openaiKey) {
    const modelo =
      (Deno.env.get('CHATBOT_MODEL_OPENAI') ?? '').trim() || 'gpt-4o-mini'
    ultimoIntento = { proveedor: 'chatgpt', modelo }
    try {
      const resp = await fetch('https://api.openai.com/v1/chat/completions', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${openaiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          model: modelo,
          temperature: 0,
          messages: [
            { role: 'system', content: opts.system },
            { role: 'user', content: opts.mensaje },
          ],
        }),
      })
      if (!resp.ok) {
        fallos.push(`chatgpt:${resp.status}`)
        console.error(`OpenAI respondió ${resp.status}`)
      } else {
        const datos = await resp.json()
        const crudo = datos.choices?.[0]?.message?.content
        const texto = typeof crudo === 'string' ? crudo.trim() : ''
        if (texto) {
          const resultado: ResultadoIA = {
            texto,
            proveedor: 'chatgpt',
            modelo,
            tokensEntrada: numeroSeguro(datos.usage?.prompt_tokens),
            tokensSalida: numeroSeguro(datos.usage?.completion_tokens),
          }
          await registrarRun({
            agenteId: opts.agenteId ?? null,
            agenteNombre: opts.agenteNombre,
            conversacionId: opts.conversacionId ?? null,
            proveedor: resultado.proveedor,
            modelo: resultado.modelo,
            tokensEntrada: resultado.tokensEntrada,
            tokensSalida: resultado.tokensSalida,
            duracionMs: duracionMs(),
            estado: 'ok',
            detalle: `${prefijoAgente}tokens reportados por el proveedor; costo estimado pendiente de tarifa`,
          })
          return resultado
        }
        fallos.push('chatgpt:respuesta_vacia')
      }
    } catch (error) {
      fallos.push('chatgpt:error_red')
      console.error('Error llamando a OpenAI:', error)
    }
  }

  // Sin éxito: registrar 'error' si había claves, 'omitido' si no había ninguna.
  if (hayClaves) {
    await registrarRun({
      agenteId: opts.agenteId ?? null,
      agenteNombre: opts.agenteNombre,
      conversacionId: opts.conversacionId ?? null,
      proveedor: ultimoIntento?.proveedor ?? '',
      modelo: ultimoIntento?.modelo ?? '',
      tokensEntrada: 0,
      tokensSalida: 0,
      duracionMs: duracionMs(),
      estado: 'error',
      detalle:
        `${prefijoAgente}costo estimado no calculado: sin tabla de tarifas; ` +
        `proveedores con clave fallaron${fallos.length > 0 ? ` (${fallos.join(', ')})` : ''}`,
    })
  } else {
    await registrarRun({
      agenteId: opts.agenteId ?? null,
      agenteNombre: opts.agenteNombre,
      conversacionId: opts.conversacionId ?? null,
      proveedor: '',
      modelo: '',
      tokensEntrada: 0,
      tokensSalida: 0,
      duracionMs: duracionMs(),
      estado: 'omitido',
      detalle:
        `${prefijoAgente}costo estimado no calculado: sin tabla de tarifas; ` +
        'sin claves IA configuradas',
    })
  }
  return null
}
