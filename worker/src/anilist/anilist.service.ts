import { fetchJson } from '../http'
import type { AniListMedia, AniListMediaResponse, AniListPageResponse } from './types/anilist.types'

const BASE_URL = 'https://graphql.anilist.co'

const MEDIA_FIELDS = `
  id
  title { romaji english native }
  description(asHtml: false)
  coverImage { large extraLarge }
  bannerImage
  genres
  startDate { year month day }
  averageScore
  status
  episodes
`

const SEARCH_QUERY = `
  query ($search: String, $perPage: Int) {
    Page(page: 1, perPage: $perPage) {
      media(search: $search, type: ANIME, sort: SEARCH_MATCH) {
        ${MEDIA_FIELDS}
      }
    }
  }
`

const BY_GENRE_QUERY = `
  query ($genre: String, $perPage: Int, $page: Int) {
    Page(page: $page, perPage: $perPage) {
      media(genre: $genre, type: ANIME, sort: POPULARITY_DESC) {
        ${MEDIA_FIELDS}
      }
    }
  }
`

const BY_ID_QUERY = `
  query ($id: Int) {
    Media(id: $id, type: ANIME) {
      ${MEDIA_FIELDS}
    }
  }
`

const TRENDING_QUERY = `
  query ($perPage: Int) {
    Page(page: 1, perPage: $perPage) {
      media(type: ANIME, sort: TRENDING_DESC) {
        ${MEDIA_FIELDS}
      }
    }
  }
`

const query = <T>(q: string, variables: Record<string, unknown>) =>
  fetchJson<T>('AniList query', BASE_URL, {
    method: 'POST',
    headers: { 'content-type': 'application/json', accept: 'application/json' },
    body: JSON.stringify({ query: q, variables }),
  })

/** Cliente de AniList (antes AnilistService con axios). Nunca lanza. */
export const anilist = {
  search: async (search: string, perPage = 20): Promise<AniListMedia[]> =>
    (await query<AniListPageResponse>(SEARCH_QUERY, { search, perPage }))?.data?.Page?.media ?? [],
  getById: async (id: number): Promise<AniListMedia | null> =>
    (await query<AniListMediaResponse>(BY_ID_QUERY, { id }))?.data?.Media ?? null,
  getTrending: async (perPage = 20): Promise<AniListMedia[]> =>
    (await query<AniListPageResponse>(TRENDING_QUERY, { perPage }))?.data?.Page?.media ?? [],
  discoverByGenre: async (genre: string, perPage = 20, page = 1): Promise<AniListMedia[]> =>
    (await query<AniListPageResponse>(BY_GENRE_QUERY, { genre, perPage, page }))?.data?.Page?.media ?? [],
}
