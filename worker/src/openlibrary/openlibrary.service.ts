import { fetchJson } from '../http'
import type {
  OpenLibrarySearchDoc,
  OpenLibrarySearchResponse,
  OpenLibraryTrendingResponse,
  OpenLibraryWork,
} from './types/openlibrary.types'

export const OPEN_LIBRARY_COVER_BASE = 'https://covers.openlibrary.org/b/id'

const BASE_URL = 'https://openlibrary.org'
const SEARCH_FIELDS = 'key,title,author_name,subject,cover_i,first_publish_year,number_of_pages_median'

const get = <T>(label: string, path: string, params: Record<string, string | number> = {}) =>
  fetchJson<T>(`Open Library ${label}`, `${BASE_URL}${path}?${new URLSearchParams(Object.entries(params).map(([k, v]) => [k, String(v)]))}`, {
    // Open Library pide identificar la app en el User-Agent; sin él aplica un
    // límite de requests más bajo (el navegador no deja ponerlo, el Worker sí).
    headers: { 'User-Agent': 'Veya (https://github.com/Hector0122/veya_frontend)' },
  })

/** Cliente de Open Library (antes OpenLibraryService con axios). Nunca lanza. */
export const openLibrary = {
  search: async (q: string, limit = 20): Promise<OpenLibrarySearchDoc[]> =>
    (await get<OpenLibrarySearchResponse>('search', '/search.json', { q, limit, fields: SEARCH_FIELDS }))?.docs ?? [],
  /** Búsqueda por campos, más precisa que `search` para comprobar que un
   *  libro sugerido por la IA existe. */
  searchByTitleAuthor: async (title: string, author: string, limit = 5): Promise<OpenLibrarySearchDoc[]> =>
    (await get<OpenLibrarySearchResponse>('searchByTitleAuthor', '/search.json', { title, author, limit, fields: SEARCH_FIELDS }))?.docs ?? [],
  /** Libros mejor valorados de un subject; usado por el motor de géneros. */
  searchBySubject: async (subject: string, limit = 30): Promise<OpenLibrarySearchDoc[]> =>
    (await get<OpenLibrarySearchResponse>('searchBySubject', '/search.json', { subject, sort: 'rating', limit, fields: SEARCH_FIELDS }))?.docs ?? [],
  getTrending: async (limit = 30): Promise<OpenLibrarySearchDoc[]> =>
    (await get<OpenLibraryTrendingResponse>('getTrending', '/trending/weekly.json', { limit }))?.works ?? [],
  getWork: (workId: string) => get<OpenLibraryWork>(`getWork(${workId})`, `/works/${workId}.json`),
}
