// API de veya: el mismo contrato que el backend Nest (/catalog/*, /tracking)
// bajo /api, con D1 en vez de Postgres. Sin cuentas: todo /api/* exige la
// llave personal (secreto SYNC_TOKEN). Vellum y Vibes entran por la clase
// `Avances` (service binding), y Veya le avisa a Vital lo que lees, escuchas y ves.
import { WorkerEntrypoint } from 'cloudflare:workers'
import { aiClient } from './ai/ai.service'
import { isAuthorized } from './auth'
import { catalogService } from './catalog/catalog.service'
import { ContentType } from './common/constants/content.constants'
import type { Env } from './env'
import { badRequest, HttpError } from './http'
import { bookRecommendationsService } from './recommendations/book-recommendations.service'
import { elegir, porElegir, recibirAvances, type Eleccion } from './lecturas'
import { recommendationsService } from './recommendations/recommendations.service'
import { tmdbClient } from './tmdb/tmdb.service'
import { trackingService } from './tracking/tracking.service'
import { isUuid, STATUSES, validate } from './validate'
import { hoyEn, marcar, marcarCambio, reintentarDias, sincronizarDia } from './vital'

/** Lo que falta hacer después de contestar (en tests se puede esperar). */
type Contexto = Pick<ExecutionContext, 'waitUntil'>

/** Lo que otras apps de la cuenta pueden llamar por service binding (entrypoint "Avances"). */
export class Avances extends WorkerEntrypoint<Env> {
  dejar(app: string, lista: unknown) {
    return recibirAvances(this.env, app, lista)
  }
}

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

async function route(req: Request, env: Env, url: URL, path: string, ctx?: Contexto): Promise<Response> {
  const tmdb = tmdbClient(env.TMDB_API_KEY)
  const catalog = catalogService(env.DB, tmdb)
  const tracking = trackingService(env.DB)
  const books = () => bookRecommendationsService(env.DB, aiClient(env), catalog)
  const method = req.method
  let m: RegExpMatchArray | null
  // Vital se entera después de contestar: guardar en Veya no espera a otra app. Si falla, queda pendiente.
  const despues = async (tarea: Promise<unknown>) => {
    const t = tarea.catch((e) => console.error('vital:', String(e).slice(0, 100)))
    if (ctx) ctx.waitUntil(t)
    else await t
  }

  // Rutas fijas primero: si no, /catalog/:id las capturaría como si fueran un id.
  if (method === 'GET' && path === '/catalog/search') return json(await catalog.search(searchQuery(url)))
  if (method === 'GET' && path === '/catalog/books/search') return json(await (url.searchParams.has('manga') ? catalog.searchManga : catalog.searchBooks)(searchQuery(url)))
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
      await despues(reintentarDias(env)) // al abrir la app se reintenta lo que Vital no recibió
      return json(await tracking.list({ ...filters, favorite: url.searchParams.get('favorite') ?? undefined }))
    }
    if (method === 'POST') {
      const dto = validate(
        await readBody(req),
        { contentId: 'uuid', status: { oneOf: STATUSES }, rating: { int: [1, 5] }, isFavorite: 'boolean', notes: 'string', totalPages: { int: [1] } },
        ['contentId'],
      )
      const { estaba } = (await env.DB.prepare('SELECT COUNT(*) AS estaba FROM user_contents WHERE content_id = ?').bind(dto.contentId).first<{ estaba: number }>())!
      const row = await tracking.create(dto as Parameters<typeof tracking.create>[0])
      if (estaba || row.status !== 'terminado') return json(row, 201)
      // Agregar algo ya terminado también se anota hoy; si es de hace años, la app ofrece "No fue hoy".
      const fecha = hoyEn()
      await marcar(env.DB, row.contentId, fecha, { terminado: true })
      await despues(sincronizarDia(env, row.contentId, fecha))
      return json({ ...row, vital: 'anotado' }, 201)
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
      const antes = await tracking.findOne(m[1])
      const row = await tracking.update(m[1], dto)
      const fecha = await marcarCambio(env.DB, antes, row, dto)
      if (!fecha) return json(row)
      await despues(sincronizarDia(env, row.contentId, fecha))
      return json({ ...row, vital: 'anotado' })
    }
    if (method === 'DELETE') return json(await tracking.remove(m[1]))
  }

  // Vital: "No fue hoy", quitar lo que se anotó hoy.
  if (method === 'DELETE' && (m = path.match(/^\/vital\/([^/]+)$/))) {
    const fecha = hoyEn()
    if (!isUuid(m[1])) throw badRequest('Validation failed (uuid is expected)')
    const content = await env.DB.prepare('SELECT 1 AS x FROM contents WHERE id = ?').bind(m[1]).first()
    if (!content) throw new HttpError(404, 'Contenido no encontrado', 'NotFoundException')
    await marcar(env.DB, m[1], fecha, { desde: null, hasta: null, terminado: false })
    await sincronizarDia(env, m[1], fecha)
    return json({ success: true })
  }

  // Libros de Vellum o Vibes que Veya no supo cuáles son.
  if (path === '/enlaces') {
    if (method === 'GET') return json(await porElegir(env.DB))
    if (method === 'POST') {
      const dto = validate(await readBody(req), { app: 'string', ref: 'string', contentId: 'uuid', accion: { oneOf: ['nuevo', 'ignorar', 'soltar'] } }, ['app', 'ref'])
      if (!dto.contentId === !dto.accion) throw badRequest('Manda contentId o accion')
      return json(await elegir(env, dto.app as string, dto.ref as string, (dto.contentId ? { contentId: dto.contentId } : { accion: dto.accion }) as Eleccion))
    }
  }

  throw new HttpError(404, `Cannot ${method} ${path}`, 'NotFoundException')
}

export default {
  async fetch(req: Request, env: Env, ctx?: Contexto): Promise<Response> {
    const url = new URL(req.url)
    if (!url.pathname.startsWith('/api/')) return env.ASSETS.fetch(req)
    const path = url.pathname.slice(4)
    try {
      if (!(await isAuthorized(req, env.SYNC_TOKEN))) throw new HttpError(401, 'Llave incorrecta', 'UnauthorizedException')
      return await route(req, env, url, path, ctx)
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
