import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { CONTENT_KEYS, createHarness, mockFetch } from './fakes'

let h: ReturnType<typeof createHarness>
beforeEach(() => {
  h = createHarness()
})
afterEach(() => vi.unstubAllGlobals())

const tmdbMovie = { id: 603, media_type: 'movie', title: 'Matrix', original_title: 'The Matrix', poster_path: '/m.jpg', genre_ids: [28, 878], release_date: '1999-03-31', vote_average: 8.2 }
const tmdbPerson = { id: 1, media_type: 'person', name: 'Keanu' }
const anime = { id: 1535, title: { romaji: 'Death Note', native: 'デスノート' }, description: '<b>Light</b> encuentra un cuaderno', genres: ['Mystery'], startDate: { year: 2006, month: 10, day: 4 }, averageScore: 84, status: 'FINISHED', episodes: 37 }
const olDoc = { key: '/works/OL1W', title: 'Dune', author_name: ['Frank Herbert'], subject: ['Science fiction'], cover_i: 42, first_publish_year: 1965, number_of_pages_median: 600 }

describe('GET /catalog/search', () => {
  it('une TMDB (sin personas) y AniList, normaliza y cachea con id interno', async () => {
    const spy = mockFetch((url) => {
      if (url.hostname === 'api.themoviedb.org' && url.pathname === '/3/search/multi') return { page: 1, results: [tmdbMovie, tmdbPerson], total_pages: 1, total_results: 2 }
      if (url.hostname === 'graphql.anilist.co') return { data: { Page: { media: [anime] } } }
    })
    const res = await h.call('GET', '/catalog/search?q=matrix')
    expect(res.status).toBe(200)
    expect(res.body).toHaveLength(2)
    const [movie, death] = res.body
    expect(Object.keys(movie).sort()).toEqual(CONTENT_KEYS)
    expect(movie).toMatchObject({
      source: 'tmdb', externalId: '603', type: 'movie', title: 'Matrix', originalTitle: 'The Matrix',
      posterUrl: 'https://image.tmdb.org/t/p/w500/m.jpg', genres: ['Acción', 'Ciencia ficción'],
      releaseDate: '1999-03-31T00:00:00.000Z', metadata: { voteAverage: 8.2 },
    })
    expect(death).toMatchObject({ source: 'anilist', type: 'anime', overview: 'Light encuentra un cuaderno', releaseDate: '2006-10-04T00:00:00.000Z' })
    // la llave de TMDB va como api_key, nunca al cliente
    expect(String(spy.mock.calls[0][0])).toContain('api_key=tmdb-key')

    // repetir la búsqueda conserva los ids (upsert por source+type+externalId)
    const again = await h.call('GET', '/catalog/search?q=matrix')
    expect(again.body.map((c: any) => c.id)).toEqual(res.body.map((c: any) => c.id))
  })

  it('si TMDB falla, devuelve lo de AniList igual', async () => {
    mockFetch((url) => (url.hostname === 'graphql.anilist.co' ? { data: { Page: { media: [anime] } } } : undefined))
    const res = await h.call('GET', '/catalog/search?q=x')
    expect(res.body.map((c: any) => c.source)).toEqual(['anilist'])
  })

  it('400 sin q', async () => {
    expect((await h.call('GET', '/catalog/search')).status).toBe(400)
    expect((await h.call('GET', '/catalog/books/search?q=')).status).toBe(400)
  })
})

describe('GET /catalog/books/search', () => {
  it('normaliza libros y no borra una portada ya guardada', async () => {
    let doc: Record<string, unknown> = olDoc
    mockFetch((url) => (url.pathname === '/search.json' ? { numFound: 1, docs: [doc] } : undefined))
    const first = (await h.call('GET', '/catalog/books/search?q=dune')).body[0]
    expect(first).toMatchObject({
      source: 'openlibrary', externalId: 'OL1W', type: 'book', posterUrl: 'https://covers.openlibrary.org/b/id/42-L.jpg',
      genres: ['Ciencia Ficción'], metadata: { authors: ['Frank Herbert'], firstPublishYear: 1965, pages: 600 },
    })
    doc = { ...olDoc, cover_i: undefined }
    const second = (await h.call('GET', '/catalog/books/search?q=dune')).body[0]
    expect(second.id).toBe(first.id)
    expect(second.posterUrl).toBe(first.posterUrl)
  })
})

describe('GET /catalog/trending', () => {
  it('películas, series y anime', async () => {
    mockFetch((url) => {
      if (url.pathname === '/3/trending/movie/week') return { results: [{ ...tmdbMovie, media_type: undefined }] }
      if (url.pathname === '/3/trending/tv/week') return { results: [{ id: 1399, media_type: 'tv', name: 'GoT', genre_ids: [18] }] }
      if (url.hostname === 'graphql.anilist.co') return { data: { Page: { media: [anime] } } }
    })
    const res = await h.call('GET', '/catalog/trending')
    expect(res.body.map((c: any) => c.type)).toEqual(['movie', 'series', 'anime'])
  })
})

describe('GET /catalog/:id', () => {
  it('404 si no está en la caché', async () => {
    const res = await h.call('GET', `/catalog/${crypto.randomUUID()}`)
    expect(res.status).toBe(404)
    expect(res.body).toMatchObject({ statusCode: 404, message: 'Contenido no encontrado', error: 'NotFoundException' })
  })

  it('refresca un libro desde Open Library conservando portada, autores y fecha', async () => {
    mockFetch((url) => {
      if (url.pathname === '/search.json') return { docs: [olDoc] }
      if (url.pathname === '/works/OL1W.json') return { key: '/works/OL1W', title: 'Dune', description: { type: 'text', value: ' Arena. ' }, subjects: ['Science fiction'] }
    })
    const cached = (await h.call('GET', '/catalog/books/search?q=dune')).body[0]
    const res = await h.call('GET', `/catalog/${cached.id}`)
    expect(res.body).toMatchObject({ id: cached.id, overview: 'Arena.', posterUrl: cached.posterUrl, releaseDate: '1965-01-01T00:00:00.000Z', metadata: cached.metadata })
  })

  it('si la fuente falla, devuelve lo cacheado', async () => {
    mockFetch(() => undefined)
    const id = h.seedContent({ type: 'movie', title: 'Guardada' })
    expect((await h.call('GET', `/catalog/${id}`)).body).toMatchObject({ id, title: 'Guardada' })
  })

  it('refresca una serie de TMDB con /tv/:id', async () => {
    mockFetch((url) => (url.pathname === '/3/tv/1399' ? { id: 1399, name: 'Game of Thrones', genres: [{ id: 18, name: 'Drama' }], status: 'Ended' } : undefined))
    const id = h.seedContent({ type: 'series', externalId: '1399' })
    expect((await h.call('GET', `/catalog/${id}`)).body).toMatchObject({ title: 'Game of Thrones', genres: ['Drama'], metadata: { voteAverage: null, status: 'Ended' } })
  })
})

it('ruta desconocida: 404 con la forma de error de Nest', async () => {
  const res = await h.call('GET', '/nada')
  expect(res.status).toBe(404)
  expect(Object.keys(res.body).sort()).toEqual(['error', 'message', 'path', 'statusCode', 'timestamp'])
})
