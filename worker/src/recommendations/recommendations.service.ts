import { anilist } from '../anilist/anilist.service'
import { normalizeAniListMedia, normalizeTmdbSearchItem } from '../catalog/catalog.normalizer'
import type { CatalogService } from '../catalog/catalog.service'
import type { NormalizedContent } from '../catalog/types/normalized-content.type'
import { ContentType } from '../common/constants/content.constants'
import { nowIso, type Content } from '../db'
import { mapTmdbGenreNamesToIds } from '../tmdb/tmdb-genres'
import type { TmdbClient } from '../tmdb/tmdb.service'

const TOP_GENRES_COUNT = 3
const RESULT_LIMIT = 20

// Pesos de señal por género (ver openspec/changes/improve-recommendations-quality
// - design.md, "Weighting scheme"). Elegidos a mano, no calibrados con uso real.
const WEIGHT_TRACKED = 1
const WEIGHT_STRONG = 3
const WEIGHT_NEGATIVE = -2

/** Peso de un registro como señal de género. Compartido con las
 *  recomendaciones de libros para que usen la misma escala. */
export function genreWeight(row: { status: string; isFavorite: boolean; rating: number | null }): number {
  if (row.isFavorite || (row.rating !== null && row.rating >= 4)) return WEIGHT_STRONG
  if ((row.rating !== null && row.rating <= 2) || row.status === 'abandonado') return WEIGHT_NEGATIVE
  return WEIGHT_TRACKED
}

const DAY_MS = 24 * 60 * 60 * 1000
const RECOMMENDATION_COOLDOWN_MS = 14 * DAY_MS

// Tope de páginas extra cuando, tras excluir lo recomendado hace poco, el pool
// queda corto: evita pedir páginas sin límite para gustos muy nicho.
const MAX_EXTRA_PAGES = 2

interface TrackedRow {
  contentId: string
  status: string
  isFavorite: boolean
  rating: number | null
  content: { genres: string[] }
}

type Recommended = Content & { recommendationSource: 'personalized' | 'trending' }

export function rankGenres(rows: TrackedRow[]): string[] {
  const scores = new Map<string, number>()
  for (const row of rows) {
    const weight = genreWeight(row)
    for (const genre of row.content.genres) scores.set(genre, (scores.get(genre) ?? 0) + weight)
  }
  return [...scores.entries()]
    .filter(([, score]) => score > 0)
    .sort((a, b) => b[1] - a[1])
    .slice(0, TOP_GENRES_COUNT)
    .map(([genre]) => genre)
}

/**
 * Recomendaciones audiovisuales sin IA: toda la lista como señal de género
 * ponderada, contenido similar de TMDB/AniList y rotación (lo recomendado en
 * los últimos 14 días se evita). Sin señal positiva -> trending, marcado con
 * `recommendationSource: 'trending'`.
 */
export function recommendationsService(db: D1Database, tmdb: TmdbClient, catalog: CatalogService) {
  async function trendingFallback(): Promise<Recommended[]> {
    return (await catalog.trending()).map((item) => ({ ...item, recommendationSource: 'trending' as const }))
  }

  async function collectCandidates(topGenres: string[], page: number): Promise<NormalizedContent[]> {
    const movieGenreIds = mapTmdbGenreNamesToIds(topGenres, 'movie')
    const tvGenreIds = mapTmdbGenreNamesToIds(topGenres, 'tv')
    const none = { page, results: [], total_pages: 0, total_results: 0 }

    // Los géneros pueden venir de AniList (en inglés) sin equivalente en TMDB:
    // con `with_genres` vacío TMDB devolvería su popular genérico, coleándose
    // como personalizado. Mejor no pedirlo.
    const [tmdbMovies, tmdbTv, anilistResults] = await Promise.all([
      movieGenreIds.length > 0 ? tmdb.discoverByGenres('movie', movieGenreIds, page) : none,
      tvGenreIds.length > 0 ? tmdb.discoverByGenres('tv', tvGenreIds, page) : none,
      Promise.all(topGenres.map((genre) => anilist.discoverByGenre(genre, 20, page))).then((r) => r.flat()),
    ])

    return [
      ...tmdbMovies.results.map(normalizeTmdbSearchItem),
      ...tmdbTv.results.map(normalizeTmdbSearchItem),
      ...anilistResults.map(normalizeAniListMedia),
    ].filter((item): item is NormalizedContent => item !== null)
  }

  /** Registra lo servido y purga lo que ya salió del enfriamiento. */
  async function logRecommendations(contentIds: string[]) {
    const now = nowIso()
    const cutoff = new Date(Date.now() - RECOMMENDATION_COOLDOWN_MS).toISOString()
    await db.batch([
      db
        .prepare(
          `INSERT INTO recommendation_log (id, content_id, recommended_at)
           SELECT j.value ->> 'id', j.value ->> 'contentId', ?2 FROM json_each(?1) AS j WHERE true
           ON CONFLICT (content_id) DO UPDATE SET recommended_at = excluded.recommended_at`,
        )
        .bind(JSON.stringify(contentIds.map((contentId) => ({ id: crypto.randomUUID(), contentId }))), now),
      db.prepare('DELETE FROM recommendation_log WHERE recommended_at < ?').bind(cutoff),
    ])
  }

  async function buildPersonalized(topGenres: string[], trackedContentIds: Set<string>): Promise<Recommended[]> {
    const cutoff = new Date(Date.now() - RECOMMENDATION_COOLDOWN_MS).toISOString()
    const { results: recent } = await db
      .prepare('SELECT content_id, recommended_at FROM recommendation_log WHERE recommended_at >= ?')
      .bind(cutoff)
      .all<{ content_id: string; recommended_at: string }>()
    const recentlyRecommendedAt = new Map(recent.map((row) => [row.content_id, row.recommended_at]))

    const candidatesById = new Map<string, Content>()
    let eligible: Content[] = []
    // Siempre la página 1; páginas extra solo si el pool sigue corto.
    for (let page = 1; ; page++) {
      for (const item of await catalog.cacheAll(await collectCandidates(topGenres, page))) {
        if (!trackedContentIds.has(item.id)) candidatesById.set(item.id, item)
      }
      eligible = [...candidatesById.values()].filter((item) => !recentlyRecommendedAt.has(item.id))
      if (eligible.length >= RESULT_LIMIT || page > MAX_EXTRA_PAGES) break
    }

    let results = eligible.slice(0, RESULT_LIMIT)
    if (results.length < RESULT_LIMIT) {
      // Pool agotado: se rellena con lo ya recomendado, empezando por lo más antiguo.
      const resurface = [...candidatesById.values()]
        .filter((item) => recentlyRecommendedAt.has(item.id))
        .sort((a, b) => recentlyRecommendedAt.get(a.id)!.localeCompare(recentlyRecommendedAt.get(b.id)!))
      results = [...results, ...resurface.slice(0, RESULT_LIMIT - results.length)]
    }

    if (results.length > 0) await logRecommendations(results.map((item) => item.id))
    return results.map((item) => ({ ...item, recommendationSource: 'personalized' as const }))
  }

  return {
    async forUser(): Promise<Recommended[]> {
      // Los libros tienen su propio motor; aquí solo cuenta lo audiovisual.
      const { results } = await db
        .prepare(
          `SELECT uc.content_id, uc.status, uc.is_favorite, uc.rating, c.genres
           FROM user_contents uc JOIN contents c ON c.id = uc.content_id WHERE c.type <> ?`,
        )
        .bind(ContentType.BOOK)
        .all<{ content_id: string; status: string; is_favorite: number; rating: number | null; genres: string }>()
      const tracked: TrackedRow[] = results.map((r) => ({
        contentId: r.content_id,
        status: r.status,
        isFavorite: Boolean(r.is_favorite),
        rating: r.rating,
        content: { genres: JSON.parse(r.genres) as string[] },
      }))

      const topGenres = rankGenres(tracked)
      if (topGenres.length === 0) return trendingFallback()
      return buildPersonalized(topGenres, new Set(tracked.map((row) => row.contentId)))
    },
  }
}
