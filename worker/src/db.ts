// Filas de D1 <-> la misma forma JSON que devolvía Prisma en la API Nest.
// Única diferencia a propósito: ya no hay `userId` (sin usuarios).
import type { NormalizedContent } from './catalog/types/normalized-content.type'

export interface Content {
  id: string
  source: string
  externalId: string
  type: string
  title: string
  originalTitle: string | null
  posterUrl: string | null
  backdropUrl: string | null
  overview: string | null
  genres: string[]
  releaseDate: string | null
  metadata: Record<string, unknown> | null
  cachedAt: string
}

export interface UserContent {
  id: string
  contentId: string
  status: string
  isFavorite: boolean
  rating: number | null
  currentSeason: number | null
  currentEpisode: number | null
  currentPage: number | null
  totalPages: number | null
  addedAt: string
  updatedAt: string
  finishedAt: string | null
  notes: string | null
  content: Content
  /** Libros ligados a otra app (Vellum o Vibes): dónde vas ahí. */
  lectura?: Lectura
}

export interface Lectura {
  app: string
  ref: string
  titulo: string
  fraccion: number
  capitulo: string
}

export interface BookSuggestion {
  id: string
  contentId: string
  status: string
  source: string
  synopsis: string | null
  reason: string | null
  basedOn: string[]
  createdAt: string
  expiresAt: string
  content: Content
}

type Row = Record<string, unknown>

export const nowIso = () => new Date().toISOString()

const CONTENT_COLUMNS = ['id', 'source', 'external_id', 'type', 'title', 'original_title', 'poster_url', 'backdrop_url', 'overview', 'genres', 'release_date', 'metadata', 'cached_at']
/** Columnas de `contents c` con prefijo `c_`, para leerlas junto a otra tabla. */
export const CONTENT_SELECT = CONTENT_COLUMNS.map((col) => `c.${col} AS c_${col}`).join(', ')

const parse = <T>(text: unknown, fallback: T): T => (typeof text === 'string' ? (JSON.parse(text) as T) : fallback)

export function toContent(r: Row, p = ''): Content {
  return {
    id: r[`${p}id`] as string,
    source: r[`${p}source`] as string,
    externalId: r[`${p}external_id`] as string,
    type: r[`${p}type`] as string,
    title: r[`${p}title`] as string,
    originalTitle: r[`${p}original_title`] as string | null,
    posterUrl: r[`${p}poster_url`] as string | null,
    backdropUrl: r[`${p}backdrop_url`] as string | null,
    overview: r[`${p}overview`] as string | null,
    genres: parse<string[]>(r[`${p}genres`], []),
    releaseDate: r[`${p}release_date`] as string | null,
    metadata: parse<Record<string, unknown> | null>(r[`${p}metadata`], null),
    cachedAt: r[`${p}cached_at`] as string,
  }
}

export function toUserContent(r: Row): UserContent {
  return {
    id: r.id as string,
    contentId: r.content_id as string,
    status: r.status as string,
    isFavorite: Boolean(r.is_favorite),
    rating: r.rating as number | null,
    currentSeason: r.current_season as number | null,
    currentEpisode: r.current_episode as number | null,
    currentPage: r.current_page as number | null,
    totalPages: r.total_pages as number | null,
    addedAt: r.added_at as string,
    updatedAt: r.updated_at as string,
    finishedAt: r.finished_at as string | null,
    notes: r.notes as string | null,
    content: toContent(r, 'c_'),
  }
}

export function toSuggestion(r: Row): BookSuggestion {
  return {
    id: r.id as string,
    contentId: r.content_id as string,
    status: r.status as string,
    source: r.source as string,
    synopsis: r.synopsis as string | null,
    reason: r.reason as string | null,
    basedOn: parse<string[]>(r.based_on, []),
    createdAt: r.created_at as string,
    expiresAt: r.expires_at as string,
    content: toContent(r, 'c_'),
  }
}

/** Postgres guardaba `release_date` como DATE: Prisma lo devolvía a medianoche UTC. */
export const toDateOnly = (d: Date | null) => (d ? `${d.toISOString().slice(0, 10)}T00:00:00.000Z` : null)

export async function findContent(db: D1Database, id: string): Promise<Content | null> {
  const row = await db.prepare('SELECT * FROM contents WHERE id = ?').bind(id).first<Row>()
  return row ? toContent(row) : null
}

/**
 * Upsert por (source, type, externalId) y devuelve las filas con id interno,
 * en el orden recibido. Una sola sentencia con json_each: D1 limita las
 * consultas por invocación y las recomendaciones cachean cientos de filas.
 * Un resultado sin portada no borra la que ya estaba guardada.
 */
export async function cacheAll(db: D1Database, items: NormalizedContent[]): Promise<Content[]> {
  if (items.length === 0) return []
  const rows = items.map((item) => ({
    id: crypto.randomUUID(),
    source: item.source,
    external_id: item.externalId,
    type: item.type,
    title: item.title,
    original_title: item.originalTitle,
    poster_url: item.posterUrl,
    backdrop_url: item.backdropUrl,
    overview: item.overview,
    genres: JSON.stringify(item.genres),
    release_date: toDateOnly(item.releaseDate),
    metadata: JSON.stringify(item.metadata),
  }))
  const { results } = await db
    .prepare(
      `INSERT INTO contents (${CONTENT_COLUMNS.join(', ')})
       SELECT ${CONTENT_COLUMNS.slice(0, -1).map((col) => `j.value ->> '${col}'`).join(', ')}, ?2
       FROM json_each(?1) AS j WHERE true
       ON CONFLICT (source, type, external_id) DO UPDATE SET
         title = excluded.title,
         original_title = excluded.original_title,
         poster_url = COALESCE(excluded.poster_url, poster_url),
         backdrop_url = COALESCE(excluded.backdrop_url, backdrop_url),
         overview = excluded.overview,
         genres = excluded.genres,
         release_date = excluded.release_date,
         metadata = excluded.metadata,
         cached_at = excluded.cached_at
       RETURNING *`,
    )
    .bind(JSON.stringify(rows), nowIso())
    .all<Row>()
  const byKey = new Map(results.map((r) => [`${r.source}|${r.type}|${r.external_id}`, toContent(r)]))
  return items.map((item) => byKey.get(`${item.source}|${item.type}|${item.externalId}`)!)
}
