// API de veya: el mismo contrato que el backend Nest (/catalog/*, /tracking)
// bajo /api, con D1 en vez de Postgres. Sin cuentas: todo /api/* exige la
// llave personal (secreto SYNC_TOKEN).
import { aiClient } from './ai/ai.service'
import { isAuthorized } from './auth'
import { catalogService } from './catalog/catalog.service'
import { ContentType } from './common/constants/content.constants'
import type { Env } from './env'
import { badRequest, HttpError } from './http'
import { bookRecommendationsService } from './recommendations/book-recommendations.service'
import { recommendationsService } from './recommendations/recommendations.service'
import { tmdbClient } from './tmdb/tmdb.service'
import { trackingService } from './tracking/tracking.service'
import { isUuid, STATUSES, validate } from './validate'

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' } })

const TYPES: string[] = Object.values(ContentType)

/** `q` obligatorio y no vacío (antes SearchQueryDto). */
function searchQuery(url: URL): string {
  const q = url.searchParams.get('q')
  if (!q) throw badRequest(['q debe tener al menos 1 carácter'])
  return q
}

async function readBody(req: Request): Promise<unknown> {
  const text = await req.text()
  if (!text) return {}
  try {
    return JSON.parse(text)
  } catch {
    throw badRequest('JSON inválido')
  }
}

async function route(req: Request, env: Env, url: URL, path: string): Promise<Response> {
  const tmdb = tmdbClient(env.TMDB_API_KEY)
  const catalog = catalogService(env.DB, tmdb)
  const tracking = trackingService(env.DB)
  const books = () => bookRecommendationsService(env.DB, aiClient(env), catalog)
  const method = req.method
  let m: RegExpMatchArray | null

  // Rutas fijas primero: si no, /catalog/:id las capturaría como si fueran un id.
  if (method === 'GET' && path === '/catalog/search') return json(await catalog.search(searchQuery(url)))
  if (method === 'GET' && path === '/catalog/books/search') return json(await catalog.searchBooks(searchQuery(url)))
  if (method === 'GET' && path === '/catalog/trending') return json(await catalog.trending())
  if (method === 'GET' && path === '/catalog/recommendations') {
    const { type } = validate({ type: url.searchParams.get('type') ?? undefined }, { type: { oneOf: [ContentType.BOOK] } })
    return json(type ? await books().forUser() : await recommendationsService(env.DB, tmdb, catalog).forUser())
  }
  if (method === 'POST' && path === '/catalog/recommendations/books/refresh') return json(await books().refresh(), 201)
  if (method === 'GET' && path === '/catalog/recommendations/books/saved') return json(await books().saved())
  if (method === 'PATCH' && (m = path.match(/^\/catalog\/recommendations\/books\/([^/]+)$/))) {
    if (!isUuid(m[1])) throw badRequest('Validation failed (uuid is expected)')
    const { status } = validate(await readBody(req), { status: { oneOf: ['saved', 'dismissed'] } }, ['status'])
    return json(await books().updateStatus(m[1], status as 'saved' | 'dismissed'))
  }
  if (method === 'GET' && (m = path.match(/^\/catalog\/([^/]+)$/))) return json(await catalog.getById(m[1]))

  if (path === '/tracking') {
    if (method === 'GET') {
      const filters = validate(
        { status: url.searchParams.get('status') ?? undefined, type: url.searchParams.get('type') ?? undefined },
        { status: { oneOf: STATUSES }, type: { oneOf: TYPES } },
      ) as { status?: string; type?: string }
      return json(await tracking.list({ ...filters, favorite: url.searchParams.get('favorite') ?? undefined }))
    }
    if (method === 'POST') {
      const dto = validate(
        await readBody(req),
        { contentId: 'uuid', status: { oneOf: STATUSES }, rating: { int: [1, 5] }, isFavorite: 'boolean', notes: 'string', totalPages: { int: [1] } },
        ['contentId'],
      )
      return json(await tracking.create(dto as Parameters<typeof tracking.create>[0]), 201)
    }
  }
  if ((m = path.match(/^\/tracking\/([^/]+)$/))) {
    if (method === 'PATCH') {
      const dto = validate(await readBody(req), {
        status: { oneOf: STATUSES },
        isFavorite: 'boolean',
        rating: { int: [1, 5] },
        currentSeason: { int: [0] },
        currentEpisode: { int: [0] },
        currentPage: { int: [0] },
        totalPages: { int: [1] },
        notes: 'string',
      })
      return json(await tracking.update(m[1], dto))
    }
    if (method === 'DELETE') return json(await tracking.remove(m[1]))
  }

  throw new HttpError(404, `Cannot ${method} ${path}`, 'NotFoundException')
}

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const url = new URL(req.url)
    // shortcut: sin PWA todavía; en la etapa 3 lo que no es /api/* lo sirve env.ASSETS.
    if (!url.pathname.startsWith('/api/')) return json({ statusCode: 404, message: 'No encontrado' }, 404)
    const path = url.pathname.slice(4)
    try {
      if (!(await isAuthorized(req, env.SYNC_TOKEN))) throw new HttpError(401, 'Llave incorrecta', 'UnauthorizedException')
      return await route(req, env, url, path)
    } catch (e) {
      // Misma forma de error que el filtro global de Nest.
      const known = e instanceof HttpError
      if (!known) console.error(e)
      return json(
        {
          statusCode: known ? e.status : 500,
          message: known ? e.messages : 'Error interno del servidor',
          error: known ? e.error : 'InternalServerError',
          path: url.pathname + url.search,
          timestamp: new Date().toISOString(),
        },
        known ? e.status : 500,
      )
    }
  },
} satisfies ExportedHandler<Env>
