/** Error con estado HTTP; index.ts lo convierte al mismo JSON de error que
 *  devolvía el filtro global de Nest ({ statusCode, message, error, ... }). */
export class HttpError extends Error {
  constructor(
    readonly status: number,
    message: string | string[],
    readonly error = 'HttpException',
  ) {
    super(Array.isArray(message) ? message.join('; ') : message)
    this.messages = message
  }
  readonly messages: string | string[]
}

export const badRequest = (message: string | string[]) => new HttpError(400, message, 'BadRequestException')
export const notFound = (message: string) => new HttpError(404, message, 'NotFoundException')

/** GET/POST a una API externa. Igual que los servicios axios del backend
 *  Nest: nunca lanza; si falla (red, timeout o status no 2xx) avisa en el log
 *  y devuelve null para que el llamador use su respaldo. */
export async function fetchJson<T>(label: string, url: string, init: RequestInit = {}, timeoutMs = 8000): Promise<T | null> {
  try {
    const res = await fetch(url, { ...init, signal: AbortSignal.timeout(timeoutMs) })
    if (!res.ok) throw new Error(`status ${res.status}`)
    return (await res.json()) as T
  } catch (error) {
    console.warn(`${label} falló: ${(error as Error).message}`)
    return null
  }
}
