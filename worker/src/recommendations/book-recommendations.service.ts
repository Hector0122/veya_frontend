import { normalizeOpenLibrarySearchDoc } from '../catalog/catalog.normalizer'
import type { CatalogService } from '../catalog/catalog.service'
import { ContentStatus, ContentType } from '../common/constants/content.constants'
import { CONTENT_SELECT, nowIso, toSuggestion, toUserContent, type BookSuggestion, type UserContent } from '../db'
import { HttpError, notFound } from '../http'
import type { AiClient } from '../ai/ai.service'
import {
  BOOK_GENRE_SUBJECTS,
  BOOK_GENRES,
  type BookGenre,
  mapAudiovisualGenres,
  normalizeBookSubjects,
} from '../openlibrary/book-genres'
import { openLibrary } from '../openlibrary/openlibrary.service'
import type { OpenLibrarySearchDoc } from '../openlibrary/types/openlibrary.types'
import { genreWeight } from './recommendations.service'
import {
  type AiBookSuggestion,
  buildBookPrompt,
  hasPositiveSignal,
  parseAiSuggestions,
  pickMatchingDoc,
  type TasteSignal,
} from './book-ai'

const DAY_MS = 24 * 60 * 60 * 1000
const SUGGESTION_TTL_MS = DAY_MS
// Igual que el enfriamiento de las recomendaciones audiovisuales.
const COOLDOWN_MS = 14 * DAY_MS
// Siempre se intenta mostrar esta cantidad: lo que la IA no alcanza a dar
// (libros inventados, ya leídos) se completa con géneros y populares.
export const SUGGESTIONS_SHOWN = 6

// Límites del prompt, para que no crezca sin fin con mucho historial.
const MAX_READ_BOOKS = 20
const MAX_AUDIOVISUAL_POSITIVE = 10
const MAX_AUDIOVISUAL_NEGATIVE = 5
const MAX_EXCLUDED_IN_PROMPT = 40

// Motor de géneros: lo que se ve pesa la mitad que lo que se lee.
const AUDIOVISUAL_BOOK_FACTOR = 0.5
const TOP_BOOK_GENRES = 3
const MAX_BASED_ON = 2

// Límite de lotes nuevos con IA por hora, para no quemar la cuota gratuita
// de Groq/Gemini.
const MAX_GENERATIONS_PER_HOUR = 5
const HOUR_MS = 60 * 60 * 1000

export const SuggestionStatus = {
  SUGGESTED: 'suggested',
  SAVED: 'saved',
  DISMISSED: 'dismissed',
} as const

export type SuggestionSource = 'ai' | 'genre' | 'trending'

type TrackedRow = UserContent

interface UserData {
  books: TrackedRow[]
  audiovisual: TrackedRow[]
  pastSuggestions: BookSuggestion[]
  /** Libros leídos, guardados, descartados o sugeridos hace poco. */
  excludedExternalIds: Set<string>
}

interface SuggestionToStore {
  doc: OpenLibrarySearchDoc
  source: SuggestionSource
  genres?: BookGenre[]
  synopsis: string | null
  reason: string | null
  basedOn: string[]
}

function authorsOf(metadata: unknown): string[] {
  const authors = (metadata as { authors?: unknown } | null)?.authors
  return Array.isArray(authors) ? authors.filter((a): a is string => typeof a === 'string') : []
}

function workId(doc: OpenLibrarySearchDoc): string {
  return normalizeOpenLibrarySearchDoc(doc).externalId
}

const SUGGESTION_SELECT = `SELECT bs.*, ${CONTENT_SELECT} FROM book_suggestions bs JOIN contents c ON c.id = bs.content_id`

/**
 * Puntúa géneros de libros con los pesos del motor audiovisual: los libros
 * leídos aportan sus géneros completos y lo audiovisual, mapeado y a la
 * mitad. Guarda además qué títulos empujaron cada género, para mostrar
 * "basado en" sin IA.
 */
export function rankBookGenres({ books, audiovisual }: Pick<UserData, 'books' | 'audiovisual'>) {
  const scores = new Map<BookGenre, number>()
  const contributors = new Map<BookGenre, { title: string; weight: number }[]>()
  const known = new Set<string>(BOOK_GENRES)

  const add = (row: TrackedRow, genres: BookGenre[], factor: number) => {
    const weight = genreWeight(row) * factor
    for (const genre of genres) {
      scores.set(genre, (scores.get(genre) ?? 0) + weight)
      if (weight > 0) {
        contributors.set(genre, contributors.get(genre) ?? []).get(genre)!.push({ title: row.content.title, weight })
      }
    }
  }

  for (const row of books) add(row, row.content.genres.filter((g): g is BookGenre => known.has(g)), 1)
  for (const row of audiovisual) add(row, mapAudiovisualGenres(row.content.genres), AUDIOVISUAL_BOOK_FACTOR)

  return [...scores.entries()]
    .filter(([, score]) => score > 0)
    .sort((a, b) => b[1] - a[1])
    .slice(0, TOP_BOOK_GENRES)
    .map(([genre]) => ({
      genre,
      basedOn: (contributors.get(genre) ?? [])
        .sort((a, b) => b.weight - a.weight)
        .slice(0, MAX_BASED_ON)
        .map((c) => c.title),
    }))
}

export function bookRecommendationsService(db: D1Database, ai: AiClient, catalog: CatalogService) {
  async function findCurrent(now: string): Promise<BookSuggestion[]> {
    const { results } = await db
      .prepare(`${SUGGESTION_SELECT} WHERE bs.status = ? AND bs.expires_at > ? ORDER BY bs.created_at ASC, bs.rowid ASC`)
      .bind(SuggestionStatus.SUGGESTED, now)
      .all<Record<string, unknown>>()
    return results.map(toSuggestion)
  }

  async function loadUserData(now: string): Promise<UserData> {
    const cooldownStart = new Date(new Date(now).getTime() - COOLDOWN_MS).toISOString()
    const [rows, past] = await Promise.all([
      db
        .prepare(`SELECT uc.*, ${CONTENT_SELECT} FROM user_contents uc JOIN contents c ON c.id = uc.content_id ORDER BY uc.updated_at DESC`)
        .all<Record<string, unknown>>(),
      db
        .prepare(`${SUGGESTION_SELECT} WHERE bs.status IN (?, ?) OR bs.created_at >= ? ORDER BY bs.created_at DESC`)
        .bind(SuggestionStatus.SAVED, SuggestionStatus.DISMISSED, cooldownStart)
        .all<Record<string, unknown>>(),
    ])
    const all = rows.results.map(toUserContent)
    const pastSuggestions = past.results.map(toSuggestion)
    const books = all.filter((row) => row.content.type === ContentType.BOOK)
    const audiovisual = all.filter((row) => row.content.type !== ContentType.BOOK)
    return {
      books,
      audiovisual,
      pastSuggestions,
      excludedExternalIds: new Set([...books, ...pastSuggestions].map((row) => row.content.externalId)),
    }
  }

  // ---- IA ----------------------------------------------------------------

  function buildTaste({ books, audiovisual, pastSuggestions }: UserData) {
    const isLiked = (row: TrackedRow) => row.isFavorite || (row.rating !== null && row.rating >= 4)
    const isDisliked = (row: TrackedRow) => (row.rating !== null && row.rating <= 2) || row.status === ContentStatus.ABANDONADO
    const toItem = (row: TrackedRow) => ({ title: row.content.title, type: row.content.type, genres: row.content.genres })

    const liked = audiovisual.filter(isLiked).slice(0, MAX_AUDIOVISUAL_POSITIVE)
    // Quien registra pero no califica también tiene gusto: se completa con
    // lo último que vio.
    const seen = audiovisual.filter((row) => !isLiked(row) && !isDisliked(row)).slice(0, MAX_AUDIOVISUAL_POSITIVE - liked.length)
    const disliked = [...audiovisual, ...books].filter(isDisliked).slice(0, MAX_AUDIOVISUAL_NEGATIVE)

    // Solo cuenta como gusto lo que se leyó o se está leyendo; "quiero leer"
    // no dice nada todavía y lo abandonado es señal negativa. Calificados primero.
    const readBooks = books
      .filter((row) => row.status !== ContentStatus.ABANDONADO && row.status !== ContentStatus.PENDIENTE)
      .sort((a, b) => (b.rating ?? 0) - (a.rating ?? 0))
      .slice(0, MAX_READ_BOOKS)

    const taste: TasteSignal = {
      readBooks: readBooks.map((row) => ({
        title: row.content.title,
        authors: authorsOf(row.content.metadata),
        genres: row.content.genres,
        rating: row.rating,
        isFavorite: row.isFavorite,
      })),
      liked: liked.map(toItem),
      seen: seen.map(toItem),
      disliked: disliked.map(toItem),
      exclude: pastSuggestions
        .slice(0, MAX_EXCLUDED_IN_PROMPT)
        .map((s) => [s.content.title, authorsOf(s.content.metadata).join(', ')].filter(Boolean).join(' — ')),
    }
    const knownTitles = [...taste.readBooks, ...taste.liked, ...taste.seen, ...taste.disliked].map((item) => item.title)
    return { taste, knownTitles }
  }

  /** Solo libros que existen en Open Library y no están en `seen` (que se
   *  actualiza con los elegidos), hasta `limit`. */
  async function verify(suggestions: AiBookSuggestion[], seen: Set<string>, limit: number) {
    const matches = await Promise.all(
      suggestions.map(async (suggestion) => {
        let doc = pickMatchingDoc(suggestion, await openLibrary.searchByTitleAuthor(suggestion.title, suggestion.author))
        // La búsqueda por campos falla con algunos títulos traducidos; la
        // general es más tolerante.
        doc ??= pickMatchingDoc(suggestion, await openLibrary.search(`${suggestion.title} ${suggestion.author}`, 5))
        return doc ? { suggestion, doc } : null
      }),
    )
    const picked: { suggestion: AiBookSuggestion; doc: OpenLibrarySearchDoc }[] = []
    for (const match of matches) {
      if (!match || picked.length >= limit) continue
      const id = workId(match.doc)
      if (seen.has(id)) continue
      seen.add(id)
      picked.push(match)
    }
    return picked
  }

  async function generateWithAi(data: UserData, limit: number, seen: Set<string>): Promise<SuggestionToStore[]> {
    if (!ai.isConfigured()) return []
    const { taste, knownTitles } = buildTaste(data)
    if (!hasPositiveSignal(taste)) return []

    const result = await ai.generateJson(buildBookPrompt(taste))
    if (!result) return []

    const parsed = parseAiSuggestions(result.text, knownTitles)
    const verified = await verify(parsed, seen, limit)
    console.log(`IA (${result.provider}): ${parsed.length} sugeridos, ${verified.length} verificados`)
    return verified.map(({ suggestion, doc }) => ({
      doc,
      source: 'ai' as const,
      genres: suggestion.genres,
      synopsis: suggestion.synopsis,
      reason: suggestion.reason,
      basedOn: suggestion.basedOn,
    }))
  }

  // ---- Motor de géneros (respaldo) ---------------------------------------

  async function generateByGenres(data: UserData, limit: number, seen: Set<string>): Promise<SuggestionToStore[]> {
    const topGenres = rankBookGenres(data)
    if (topGenres.length === 0) return []

    const perGenre = await Promise.all(
      topGenres.map(async ({ genre, basedOn }) => {
        const docs = await openLibrary.searchBySubject(BOOK_GENRE_SUBJECTS[genre])
        // Las etiquetas de Open Library son ruidosas: solo cuentan los libros
        // que, reclasificados, sí caen en el género buscado.
        return docs
          .filter((doc) => genre === 'Ficción' || normalizeBookSubjects(doc.subject ?? []).includes(genre))
          .map((doc) => ({ doc, basedOn }))
      }),
    )

    // Se alternan los géneros para que no salgan seguidos los del mismo.
    const picked: SuggestionToStore[] = []
    for (let i = 0; picked.length < limit; i++) {
      const round = perGenre.map((list) => list[i]).filter(Boolean)
      if (round.length === 0) break
      for (const { doc, basedOn } of round) {
        const id = workId(doc)
        if (seen.has(id) || picked.length >= limit) continue
        seen.add(id)
        picked.push({ doc, source: 'genre', synopsis: null, reason: null, basedOn })
      }
    }
    console.log(`Géneros (${topGenres.map((g) => g.genre).join(', ')}): ${picked.length} sugeridos`)
    return picked
  }

  /** Populares, para quien no tiene señal o para completar lo que falte. */
  async function generateTrending(limit: number, seen: Set<string>): Promise<SuggestionToStore[]> {
    const picked: SuggestionToStore[] = []
    for (const doc of await openLibrary.getTrending()) {
      if (picked.length >= limit) break
      const id = workId(doc)
      if (seen.has(id)) continue
      seen.add(id)
      picked.push({ doc, source: 'trending', synopsis: null, reason: null, basedOn: [] })
    }
    return picked
  }

  // ---- Guardado ------------------------------------------------------------

  async function store(items: SuggestionToStore[], now: string, { replace }: { replace: boolean }) {
    const contents = await catalog.cacheAll(
      items.map(({ doc, genres }) => {
        const normalized = normalizeOpenLibrarySearchDoc(doc)
        // Open Library a veces no da géneros o no dice más que "Fiction";
        // ahí los de la IA son mejores.
        const weak = normalized.genres.length === 0 || (normalized.genres.length === 1 && normalized.genres[0] === 'Ficción')
        return weak && genres?.length ? { ...normalized, genres } : normalized
      }),
    )

    // En un lote nuevo las sugerencias anteriores dejan de mostrarse, pero se
    // conservan para el enfriamiento. Al completar huecos se quedan y las
    // nuevas vencen junto con ellas.
    let expiresAt = new Date(new Date(now).getTime() + SUGGESTION_TTL_MS).toISOString()
    if (replace) {
      await db
        .prepare('UPDATE book_suggestions SET expires_at = ?1 WHERE status = ?2 AND expires_at > ?1')
        .bind(now, SuggestionStatus.SUGGESTED)
        .run()
    } else {
      const current = await db
        .prepare('SELECT MIN(expires_at) AS expires_at FROM book_suggestions WHERE status = ? AND expires_at > ?')
        .bind(SuggestionStatus.SUGGESTED, now)
        .first<{ expires_at: string | null }>()
      if (current?.expires_at) expiresAt = current.expires_at
    }

    const rows = contents.map((content, i) => {
      const { source, synopsis, reason, basedOn } = items[i]
      return { id: crypto.randomUUID(), contentId: content.id, source, synopsis, reason, basedOn: JSON.stringify(basedOn) }
    })
    await db
      .prepare(
        `INSERT INTO book_suggestions (id, content_id, status, source, synopsis, reason, based_on, created_at, expires_at)
         SELECT j.value ->> 'id', j.value ->> 'contentId', ?2, j.value ->> 'source', j.value ->> 'synopsis',
                j.value ->> 'reason', j.value ->> 'basedOn', ?3, ?4
         FROM json_each(?1) AS j WHERE true
         ON CONFLICT (content_id) DO UPDATE SET
           status = excluded.status, source = excluded.source, synopsis = excluded.synopsis, reason = excluded.reason,
           based_on = excluded.based_on, created_at = excluded.created_at, expires_at = excluded.expires_at`,
      )
      .bind(JSON.stringify(rows), SuggestionStatus.SUGGESTED, now, expiresAt)
      .run()

    return findCurrent(now)
  }

  /**
   * Sugerencias vigentes, siempre `SUGGESTIONS_SHOWN` si se puede. Un lote se
   * reutiliza durante 24 h; con `refresh` (o sin vigentes) se genera uno
   * nuevo: primero con IA y lo que falte con géneros y luego con populares.
   * Si al guardar o descartar quedan menos, se completan los huecos sin IA
   * (para no gastar cuota en cada clic). Si todo falla, se devuelven las que
   * hubiera.
   */
  async function forUser({ refresh = false } = {}) {
    const now = nowIso()
    const current = await findCurrent(now)
    if (!refresh && current.length >= SUGGESTIONS_SHOWN) return current

    const topUp = !refresh && current.length > 0
    const needed = SUGGESTIONS_SHOWN - (topUp ? current.length : 0)

    const data = await loadUserData(now)
    const seen = new Set([...data.excludedExternalIds, ...current.map((s) => s.content.externalId)])

    const items: SuggestionToStore[] = []
    if (!topUp) items.push(...(await generateWithAi(data, needed, seen)))
    if (items.length < needed) items.push(...(await generateByGenres(data, needed - items.length, seen)))
    if (items.length < needed) items.push(...(await generateTrending(needed - items.length, seen)))

    console.log(`Libros (${topUp ? 'completar' : 'lote nuevo'}): ${items.length}/${needed} [${items.map((i) => i.source).join(', ')}]`)
    if (items.length === 0) return current
    return store(items, now, { replace: !topUp })
  }

  return {
    forUser,

    /** Fuerza un lote nuevo, con un límite por hora. */
    async refresh() {
      const since = new Date(Date.now() - HOUR_MS).toISOString()
      // Cada lote se guarda con un mismo `created_at`: los lotes de la última
      // hora son los `created_at` distintos. Solo los lotes con IA gastan cuota.
      const row = await db
        .prepare("SELECT COUNT(DISTINCT created_at) AS n FROM book_suggestions WHERE source = 'ai' AND created_at >= ?")
        .bind(since)
        .first<{ n: number }>()
      if ((row?.n ?? 0) >= MAX_GENERATIONS_PER_HOUR) {
        throw new HttpError(429, 'Ya pediste muchas recomendaciones nuevas. Intenta de nuevo en un rato.')
      }
      return forUser({ refresh: true })
    },

    /** Guardar para después o descartar. Descartar excluye el libro para
     *  siempre; guardar lo agrega como "quiero leer" (si ya estaba en la
     *  lista se respeta su estado). */
    async updateStatus(id: string, status: typeof SuggestionStatus.SAVED | typeof SuggestionStatus.DISMISSED) {
      const suggestion = await db.prepare('SELECT content_id FROM book_suggestions WHERE id = ?').bind(id).first<{ content_id: string }>()
      if (!suggestion) throw notFound('Sugerencia no encontrada')

      const now = nowIso()
      const statements = [db.prepare('UPDATE book_suggestions SET status = ? WHERE id = ?').bind(status, id)]
      if (status === SuggestionStatus.SAVED) {
        statements.push(
          db
            .prepare(
              `INSERT INTO user_contents (id, content_id, status, added_at, updated_at) VALUES (?, ?, ?, ?, ?)
               ON CONFLICT (content_id) DO NOTHING`,
            )
            .bind(crypto.randomUUID(), suggestion.content_id, ContentStatus.PENDIENTE, now, now),
        )
      }
      await db.batch(statements)
      const row = await db.prepare(`${SUGGESTION_SELECT} WHERE bs.id = ?`).bind(id).first<Record<string, unknown>>()
      return toSuggestion(row!)
    },

    /** Guardados que siguen en "quiero leer". Lo usan las versiones de la app
     *  anteriores a los estados de lectura; las nuevas leen /tracking. */
    async saved() {
      const { results } = await db
        .prepare(
          `${SUGGESTION_SELECT} WHERE bs.status = ?
             AND NOT EXISTS (SELECT 1 FROM user_contents uc WHERE uc.content_id = bs.content_id AND uc.status <> ?)
           ORDER BY bs.created_at DESC`,
        )
        .bind(SuggestionStatus.SAVED, ContentStatus.PENDIENTE)
        .all<Record<string, unknown>>()
      return results.map(toSuggestion)
    },
  }
}
