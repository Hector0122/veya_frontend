// Portado de backend/src/ai/ai.service.spec.ts: fetch en vez de axios.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { aiClient } from '../src/ai/ai.service'
import { mockFetch } from './fakes'

afterEach(() => vi.unstubAllGlobals())

const keys = { GROQ_API_KEY: 'g', GEMINI_API_KEY: 'm', GROQ_MODEL: 'groq-model', GEMINI_MODEL: 'gemini-model' }
const groqOk = (content: string) => ({ choices: [{ message: { content } }] })
const geminiOk = (text: string) => ({ candidates: [{ content: { parts: [{ text }] } }] })
const isGroq = (url: URL) => url.hostname === 'api.groq.com'

describe('aiClient', () => {
  it('usa Groq primero', async () => {
    const spy = mockFetch((url) => (isGroq(url) ? groqOk('{"a":1}') : geminiOk('no')))
    await expect(aiClient(keys).generateJson('prompt')).resolves.toEqual({ text: '{"a":1}', provider: 'groq' })
    expect(spy).toHaveBeenCalledTimes(1)
    const [url, init] = spy.mock.calls[0]
    expect(String(url)).toBe('https://api.groq.com/openai/v1/chat/completions')
    expect(JSON.parse(init!.body as string)).toMatchObject({ model: 'groq-model' })
    expect((init!.headers as Record<string, string>).authorization).toBe('Bearer g')
  })

  it('cae a Gemini si Groq falla', async () => {
    const spy = mockFetch((url) => (isGroq(url) ? undefined : geminiOk('{"b":2}')))
    await expect(aiClient(keys).generateJson('prompt')).resolves.toEqual({ text: '{"b":2}', provider: 'gemini' })
    const [url, init] = spy.mock.calls[1]
    expect(String(url)).toContain('/models/gemini-model:generateContent')
    // la llave va en header, no en la URL
    expect(String(url)).not.toContain('key=')
    expect((init!.headers as Record<string, string>)['x-goog-api-key']).toBe('m')
  })

  it('cae a Gemini si Groq responde vacío', async () => {
    mockFetch((url) => (isGroq(url) ? groqOk('  ') : geminiOk('{"c":3}')))
    await expect(aiClient(keys).generateJson('p')).resolves.toEqual({ text: '{"c":3}', provider: 'gemini' })
  })

  it('null si los dos fallan', async () => {
    mockFetch(() => undefined)
    await expect(aiClient(keys).generateJson('p')).resolves.toBeNull()
  })

  it('solo Gemini si no hay llave de Groq', async () => {
    const spy = mockFetch(() => geminiOk('{"d":4}'))
    await expect(aiClient({ GEMINI_API_KEY: 'm' }).generateJson('p')).resolves.toEqual({ text: '{"d":4}', provider: 'gemini' })
    expect(spy).toHaveBeenCalledTimes(1)
  })

  it('sin llaves no está configurado y no hace requests', async () => {
    const spy = mockFetch(() => ({}))
    const ai = aiClient({})
    expect(ai.isConfigured()).toBe(false)
    await expect(ai.generateJson('p')).resolves.toBeNull()
    expect(spy).not.toHaveBeenCalled()
  })
})
