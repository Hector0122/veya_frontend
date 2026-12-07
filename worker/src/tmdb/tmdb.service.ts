import { fetchJson } from '../http'
import type { TmdbDetails, TmdbSearchResponse } from './types/tmdb.types'

export const TMDB_POSTER_BASE = 'https://image.tmdb.org/t/p/w500'
export const TMDB_BACKDROP_BASE = 'https://image.tmdb.org/t/p/w1280'

const BASE_URL = 'https://api.themoviedb.org/3'
const empty = (page = 1): TmdbSearchResponse => ({ page, results: [], total_pages: 0, total_results: 0 })

/** Cliente de TMDB (antes TmdbService con axios). Nunca lanza. */
export function tmdbClient(apiKey: string | undefined) {
  const get = <T>(path: string, params: Record<string, string | number | boolean> = {}) => {
    const query = new URLSearchParams(Object.entries({ ...(apiKey ? { api_key: apiKey } : {}), ...params }).map(([k, v]) => [k, String(v)]))
    return fetchJson<T>(`TMDB ${path}`, `${BASE_URL}${path}?${query}`)
  }
  return {
    /** Busca películas y series en un solo llamado (endpoint multi de TMDB). */
    searchMulti: async (query: string) => (await get<TmdbSearchResponse>('/search/multi', { query, include_adult: false })) ?? empty(),
    getMovieDetails: (id: string | number) => get<TmdbDetails>(`/movie/${id}`),
    getTvDetails: (id: string | number) => get<TmdbDetails>(`/tv/${id}`),
    getTrending: async (mediaType: 'movie' | 'tv' | 'all' = 'all', window: 'day' | 'week' = 'week') =>
      (await get<TmdbSearchResponse>(`/trending/${mediaType}/${window}`)) ?? empty(),
    /** Búsqueda por género, usada por el motor de recomendaciones. */
    discoverByGenres: async (mediaType: 'movie' | 'tv', genreIds: number[], page = 1) =>
      (await get<TmdbSearchResponse>(`/discover/${mediaType}`, { with_genres: genreIds.join(','), sort_by: 'popularity.desc', page })) ?? empty(),
  }
}
export type TmdbClient = ReturnType<typeof tmdbClient>
