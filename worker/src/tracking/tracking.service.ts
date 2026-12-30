import { ContentStatus, ContentType } from '../common/constants/content.constants'
import { CONTENT_SELECT, findContent, nowIso, toUserContent, type Lectura, type UserContent } from '../db'
import { badRequest, notFound } from '../http'

export interface TrackingFilters {
  status?: string
  favorite?: string // 'true' | 'false'
  type?: string
}

const SELECT = `SELECT uc.*, ${CONTENT_SELECT} FROM user_contents uc JOIN contents c ON c.id = uc.content_id`

// camelCase del DTO -> columna
const COLUMNS: Record<string, string> = {
  status: 'status',
  isFavorite: 'is_favorite',
  rating: 'rating',
  currentSeason: 'current_season',
  currentEpisode: 'current_episode',
  currentPage: 'current_page',
  totalPages: 'total_pages',
  finishedAt: 'finished_at',
  notes: 'notes',
}
const NOT_NULL = new Set(['status', 'isFavorite'])
const sqlValue = (v: unknown) => (typeof v === 'boolean' ? Number(v) : (v ?? null))

/** Páginas que Open Library estima para el libro (`metadata.pages`). */
function pagesOf(content: { metadata: unknown }): number | undefined {
  const pages = (content.metadata as { pages?: unknown } | null)?.pages
  return typeof pages === 'number' && pages > 0 ? pages : undefined
}

export function trackingService(db: D1Database) {
  async function findOne(id: string): Promise<UserContent> {
    const row = await db.prepare(`${SELECT} WHERE uc.id = ?`).bind(id).first<Record<string, unknown>>()
    if (!row) throw notFound('Registro no encontrado')
    return (await conLectura([toUserContent(row)]))[0]
  }

  /** Agrega a los libros ligados dónde vas en la otra app (la lectura más nueva). */
  async function conLectura(rows: UserContent[]): Promise<UserContent[]> {
    if (!rows.some((r) => r.content.type === ContentType.BOOK)) return rows
    const { results } = await db
      .prepare(
        `SELECT e.content_id, e.app, e.ref, e.titulo, a.fraccion, a.capitulo FROM enlaces e JOIN avances a ON a.app = e.app AND a.ref = e.ref
         WHERE e.estado = 'ligado' ORDER BY a.leido`,
      )
      .all<Lectura & { content_id: string }>()
    const ultima = new Map(results.map(({ content_id, ...l }) => [content_id, l]))
    return rows.map((r) => (ultima.has(r.contentId) ? { ...r, lectura: ultima.get(r.contentId) } : r))
  }

  return {
    findOne,

    /** Sin `type` solo lo audiovisual (los libros tienen su lista); con `type=book` solo libros. */
    async list(filters: TrackingFilters) {
      const { results } = await db
        .prepare(
          `${SELECT}
           WHERE (?1 IS NULL OR uc.status = ?1)
             AND (?2 IS NULL OR uc.is_favorite = ?2)
             AND (CASE WHEN ?3 IS NULL THEN c.type <> 'book' ELSE c.type = ?3 END)
           ORDER BY uc.updated_at DESC`,
        )
        .bind(filters.status ?? null, filters.favorite === undefined ? null : Number(filters.favorite === 'true'), filters.type ?? null)
        .all<Record<string, unknown>>()
      return conLectura(results.map(toUserContent))
    },

    async create(dto: { contentId: string; status?: string; rating?: number | null; isFavorite?: boolean | null; notes?: string | null; totalPages?: number | null }) {
      const content = await findContent(db, dto.contentId)
      if (!content) throw notFound('Contenido no encontrado')

      const isBook = content.type === ContentType.BOOK
      if (!isBook && dto.totalPages != null) throw badRequest('Solo los libros tienen páginas')

      // Sin estado, un libro se registra como leído: es lo que mandan las
      // versiones de la app anteriores a los estados de lectura.
      const status = dto.status ?? (isBook ? ContentStatus.TERMINADO : ContentStatus.PENDIENTE)
      const totalPages = dto.totalPages ?? (isBook ? pagesOf(content) : undefined)
      const finished = status === ContentStatus.TERMINADO
      const data: Record<string, unknown> = {
        status,
        rating: dto.rating,
        isFavorite: dto.isFavorite ?? undefined,
        notes: dto.notes,
        ...(totalPages ? { totalPages } : {}),
        ...(finished ? { finishedAt: nowIso() } : {}),
        ...(finished && isBook && totalPages ? { currentPage: totalPages } : {}),
      }
      const keys = Object.keys(data).filter((k) => data[k] !== undefined)
      const cols = keys.map((k) => COLUMNS[k])
      const now = nowIso()
      const row = await db
        .prepare(
          `INSERT INTO user_contents (id, content_id, added_at, updated_at${cols.map((c) => `, ${c}`).join('')})
           VALUES (?, ?, ?, ?${cols.map(() => ', ?').join('')})
           ON CONFLICT (content_id) DO UPDATE SET updated_at = excluded.updated_at${cols.map((c) => `, ${c} = excluded.${c}`).join('')}
           RETURNING id`,
        )
        .bind(crypto.randomUUID(), dto.contentId, now, now, ...keys.map((k) => sqlValue(data[k])))
        .first<{ id: string }>()
      return findOne(row!.id)
    },

    async update(id: string, dto: Record<string, unknown> & { status?: string; currentPage?: number | null; totalPages?: number | null }) {
      const existing = await findOne(id)
      const isBook = existing.content.type === ContentType.BOOK

      if (isBook && (dto.currentSeason !== undefined || dto.currentEpisode !== undefined)) {
        throw badRequest('Un libro no tiene temporadas ni episodios')
      }
      if (!isBook && (dto.currentPage !== undefined || dto.totalPages !== undefined)) {
        throw badRequest('Solo los libros tienen páginas')
      }

      const totalPages = dto.totalPages ?? existing.totalPages
      if (dto.currentPage != null && totalPages !== null && dto.currentPage > totalPages) {
        throw badRequest(`La página actual no puede pasar de ${totalPages}`)
      }

      const finishedAt = dto.status === ContentStatus.TERMINADO ? nowIso() : dto.status ? null : existing.finishedAt

      // Terminar un libro lo deja en la última página; achicar el total no
      // puede dejar la página actual por encima.
      let currentPage = dto.currentPage
      if (isBook && currentPage === undefined) {
        if (dto.status === ContentStatus.TERMINADO && totalPages !== null) {
          currentPage = totalPages
        } else if (dto.totalPages != null && existing.currentPage !== null) {
          currentPage = Math.min(existing.currentPage, dto.totalPages)
        }
      }

      const data: Record<string, unknown> = { ...dto, ...(currentPage !== undefined ? { currentPage } : {}), finishedAt }
      // status e isFavorite no aceptan null en la tabla: un null ahí se ignora.
      const keys = Object.keys(data).filter((k) => k in COLUMNS && !(data[k] === null && NOT_NULL.has(k)))
      await db
        .prepare(`UPDATE user_contents SET updated_at = ?${keys.map((k) => `, ${COLUMNS[k]} = ?`).join('')} WHERE id = ?`)
        .bind(nowIso(), ...keys.map((k) => sqlValue(data[k])), id)
        .run()
      return findOne(id)
    },

    async remove(id: string) {
      await findOne(id)
      await db.prepare('DELETE FROM user_contents WHERE id = ?').bind(id).run()
      return { success: true }
    },
  }
}
