import { fetchJson } from '../http'

export type AiProvider = 'groq' | 'gemini'

export interface AiResult {
  text: string
  provider: AiProvider
}

// Respuestas con razonamiento (gpt-oss, Gemini con thinking) gastan tokens
// antes de escribir el JSON; con 1024 se quedaban cortas.
const MAX_OUTPUT_TOKENS = 4096
const TEMPERATURE = 0.4
const TIMEOUT_MS = 30000

interface GroqResponse {
  choices?: { message?: { content?: string } }[]
}

interface GeminiResponse {
  candidates?: { content?: { parts?: { text?: string }[] } }[]
}

export interface AiKeys {
  GROQ_API_KEY?: string
  GEMINI_API_KEY?: string
  GROQ_MODEL?: string
  GEMINI_MODEL?: string
}

/**
 * Cliente de IA (antes AiService con axios): Groq como proveedor principal y
 * Gemini como respaldo automático. Nunca lanza: si no hay llaves o los dos
 * fallan devuelve null y el llamador usa su propio respaldo.
 */
export function aiClient(keys: AiKeys) {
  const groqModel = keys.GROQ_MODEL || 'openai/gpt-oss-120b'
  const geminiModel = keys.GEMINI_MODEL || 'gemini-flash-latest'

  const callGroq = async (prompt: string) => {
    const data = await fetchJson<GroqResponse>('Groq', 'https://api.groq.com/openai/v1/chat/completions', {
      method: 'POST',
      headers: { authorization: `Bearer ${keys.GROQ_API_KEY}`, 'content-type': 'application/json' },
      body: JSON.stringify({
        model: groqModel,
        messages: [{ role: 'user', content: prompt }],
        temperature: TEMPERATURE,
        max_completion_tokens: MAX_OUTPUT_TOKENS,
        response_format: { type: 'json_object' },
      }),
    }, TIMEOUT_MS)
    return data?.choices?.[0]?.message?.content?.trim() || null
  }

  const callGemini = async (prompt: string) => {
    // Llave en header y no en la query string, para que no aparezca en logs.
    const data = await fetchJson<GeminiResponse>('Gemini', `https://generativelanguage.googleapis.com/v1beta/models/${geminiModel}:generateContent`, {
      method: 'POST',
      headers: { 'x-goog-api-key': keys.GEMINI_API_KEY!, 'content-type': 'application/json' },
      body: JSON.stringify({
        contents: [{ parts: [{ text: prompt }] }],
        generationConfig: { temperature: TEMPERATURE, maxOutputTokens: MAX_OUTPUT_TOKENS, responseMimeType: 'application/json' },
      }),
    }, TIMEOUT_MS)
    const parts = data?.candidates?.[0]?.content?.parts ?? []
    return parts.map((part) => part.text ?? '').join('').trim() || null
  }

  return {
    isConfigured: () => Boolean(keys.GROQ_API_KEY || keys.GEMINI_API_KEY),
    /** Pide una respuesta en JSON. Devuelve el texto crudo (el llamador lo
     *  valida) y qué proveedor respondió, o null si ninguno pudo. */
    async generateJson(prompt: string): Promise<AiResult | null> {
      if (keys.GROQ_API_KEY) {
        const text = await callGroq(prompt)
        if (text) return { text, provider: 'groq' }
      }
      if (keys.GEMINI_API_KEY) {
        const text = await callGemini(prompt)
        if (text) return { text, provider: 'gemini' }
      }
      return null
    },
  }
}
export type AiClient = ReturnType<typeof aiClient>
