import { anilist } from '../anilist/anilist.service'
import { ContentType } from '../common/constants/content.constants'
import { cacheAll, findContent, nowIso, toContent, toDateOnly, type Content } from '../db'
import { notFound } from '../http'
import { openLibrary } from '../openlibrary/openlibrary.service'
import type { TmdbClient } from '../tmdb/tmdb.service'
import {
  normalizeAniListManga,
  normalizeAniListMedia,
  normalizeOpenLibrarySearchDoc,
  normalizeOpenLibraryWork,
  normalizeTmdbDetails,
  normalizeTmdbSearchItem,
} from './catalog.normalizer'
import type { NormalizedContent } from './types/normalized-content.type'

const isContent = (item: NormalizedContent | null): item is NormalizedContent => item !== null

export const searchManga = async (db: D1Database, query: string, cuantos?: number) =>
  cacheAll(db, (await anilist.searchManga(query, cuantos)).map(normalizeAniListManga))

export function catalogService(db: D1Database, tmdb: TmdbClient) {
  /** Trending audiovisual: TMDB (películas y series) + AniList. */
  async function trending() {
    const [tmdbMovies, tmdbTv, anilistTrending] = await Promise.all([
      tmdb.getTrending('movie'),
      tmdb.getTrending('tv'),
      anilist.getTrending(),
    ])
    return cacheAll(db, [
      ...tmdbMovies.results.map(normalizeTmdbSearchItem),
      ...tmdbTv.results.map(normalizeTmdbSearchItem),
      ...anilistTrending.map(normalizeAniListMedia),
    ].filter(isContent))
  }

  async function refreshFromSource(cached: Content): Promise<NormalizedContent | null> {
    const { source, externalId, type } = cached
    if (source === 'tmdb') {
      const mediaType = type === 'series' ? 'tv' : 'movie'
      const details = mediaType === 'tv' ? await tmdb.getTvDetails(externalId) : await tmdb.getMovieDetails(externalId)
      return details ? normalizeTmdbDetails(details, mediaType) : null
    }
    if (source === 'anilist' && type === ContentType.BOOK) {
      const media = await anilist.getMangaById(Number(externalId))
      return media ? normalizeAniListManga(media) : null
    }
    if (source === 'anilist') {
      const media = await anilist.getById(Number(externalId))
      return media ? normalizeAniListMedia(media) : null
    }
    if (source === 'openlibrary') {
      const work = await openLibrary.getWork(externalId)
      return work
        ? normalizeOpenLibraryWork(work, { metadata: cached.metadata, releaseDate: cached.releaseDate ? new Date(cached.releaseDate) : null })
        : null
    }
    return null
  }

  return {
    cacheAll: (items: NormalizedContent[]) => cacheAll(db, items),
    trending,

    /** Búsqueda unificada: TMDB (películas/series) + AniList (anime) en paralelo. */
    async search(query: string) {
      const [tmdbResults, anilistResults] = await Promise.all([tmdb.searchMulti(query), anilist.search(query)])
      return cacheAll(db, [
        ...tmdbResults.results.map(normalizeTmdbSearchItem).filter(isContent),
        ...anilistResults.map(normalizeAniListMedia),
      ])
    },

    /** Libros (Open Library), aparte para no mezclarlos con lo audiovisual. */
    async searchBooks(query: string) {
      return cacheAll(db, (await openLibrary.search(query)).map(normalizeOpenLibrarySearchDoc))
    },

    /** Manga (AniList): una serie por resultado. Open Library los tiene tomo por tomo y muchas veces sin portada. */
    searchManga: (query: string) => searchManga(db, query),

    /** Detalle desde la caché local (contents), refrescado desde la fuente. */
    async getById(id: string) {
      const cached = await findContent(db, id)
      if (!cached) throw notFound('Contenido no encontrado')

      const fresh = await refreshFromSource(cached)
      if (!fresh) return cached

      const row = await db
        .prepare(
          `UPDATE contents SET source = ?, external_id = ?, type = ?, title = ?, original_title = ?, poster_url = ?,
             backdrop_url = ?, overview = ?, genres = ?, release_date = ?, metadata = ?, cached_at = ?
           WHERE id = ? RETURNING *`,
        )
        .bind(
          fresh.source,
          fresh.externalId,
          fresh.type,
          fresh.title,
          fresh.originalTitle,
          // El work de Open Library muchas veces no trae `covers` aunque la
          // búsqueda sí tenía portada: no borrar la que ya estaba.
          fresh.posterUrl ?? cached.posterUrl,
          fresh.backdropUrl,
          fresh.overview,
          JSON.stringify(fresh.genres),
          toDateOnly(fresh.releaseDate),
          JSON.stringify(fresh.metadata),
          nowIso(),
          id,
        )
        .first<Record<string, unknown>>()
      return toContent(row!)
    },
  }
}
export type CatalogService = ReturnType<typeof catalogService>
