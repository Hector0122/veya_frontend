// Portado de backend/src/recommendations/*.spec.ts: ahora por HTTP contra el
// Worker con D1 real y un fetch falso para TMDB/AniList/Open Library/IA.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { rankBookGenres } from '../src/recommendations/book-recommendations.service'
import type { OpenLibrarySearchDoc } from '../src/openlibrary/types/openlibrary.types'
import { CONTENT_KEYS, createHarness, mockFetch, SUGGESTION_KEYS } from './fakes'

let h: ReturnType<typeof createHarness>
afterEach(() => vi.unstubAllGlobals())

async function tracked(c: Parameters<typeof h.seedContent>[0], body: Record<string, unknown> = {}) {
  const contentId = h.seedContent(c)
  expect((await h.call('POST', '/tracking', { contentId, ...body })).status).toBe(201)
  return contentId
}

// ---- Audiovisual -----------------------------------------------------------

describe('GET /catalog/recommendations', () => {
  beforeEach(() => {
    h = createHarness()
  })

  const tmdbItems = (start: number, n: number) => Array.from({ length: n }, (_, i) => ({ id: start + i, title: `TMDB ${start + i}` }))
  const anime = (start: number, n: number) => Array.from({ length: n }, (_, i) => ({ id: start + i, title: { romaji: `Anime ${start + i}` } }))

  function pool({ movies = tmdbItems(1, 15), animes = anime(5000, 15) } = {}) {
    return mockFetch((url, body) => {
      if (url.pathname.startsWith('/3/discover/')) return { page: 1, results: movies, total_pages: 1, total_results: movies.length }
      if (url.pathname === '/3/trending/movie/week') return { page: 1, results: [{ id: 9, media_type: 'movie', title: 'Trending' }] }
      if (url.hostname === 'graphql.anilist.co') return { data: { Page: { media: body.variables.genre ? animes : [] } } }
    })
  }

  it('sin nada en la lista: trending, marcado como tal', async () => {
    pool()
    const res = await h.call('GET', '/catalog/recommendations')
    expect(res.body.map((c: any) => [c.title, c.recommendationSource])).toEqual([['Trending', 'trending']])
    expect(Object.keys(res.body[0]).sort()).toEqual([...CONTENT_KEYS, 'recommendationSource'].sort())
  })

  it('con señal solo negativa: trending', async () => {
    pool()
    await tracked({ genres: ['Terror'] }, { rating: 1 })
    await tracked({ genres: ['Drama'] }, { status: 'abandonado' })
    const res = await h.call('GET', '/catalog/recommendations')
    expect(res.body.every((c: any) => c.recommendationSource === 'trending')).toBe(true)
  })

  it('con señal positiva: personalizado, pidiendo los géneros fuertes y sin lo ya registrado', async () => {
    const spy = pool()
    // un favorito pesa más que varios registros simples de otro género
    await tracked({ genres: ['Terror'] }, { isFavorite: true })
    for (let i = 0; i < 2; i++) await tracked({ genres: ['Comedia'] })
    const res = await h.call('GET', '/catalog/recommendations')
    expect(res.body).toHaveLength(20)
    expect(res.body.every((c: any) => c.recommendationSource === 'personalized')).toBe(true)
    const discover = spy.mock.calls.map(([u]) => new URL(String(u))).find((u) => u.pathname === '/3/discover/movie')!
    expect(discover.searchParams.get('with_genres')).toBe('27,35') // Terror primero
  })

  it('rota: la segunda vez devuelve otras cosas', async () => {
    pool()
    await tracked({ genres: ['Terror'] })
    const first = new Set((await h.call('GET', '/catalog/recommendations')).body.map((c: any) => c.id))
    const second = (await h.call('GET', '/catalog/recommendations')).body.map((c: any) => c.id)
    expect(second.length).toBeGreaterThan(0)
    expect(second.filter((id: string) => first.has(id)).length).toBeLessThan(second.length)
  })

  it('con el pool agotado, repite lo ya recomendado en vez de devolver menos', async () => {
    pool({ movies: tmdbItems(1, 20), animes: [] })
    await tracked({ genres: ['Terror'] })
    expect((await h.call('GET', '/catalog/recommendations')).body).toHaveLength(20)
    const second = (await h.call('GET', '/catalog/recommendations')).body
    expect(second).toHaveLength(20)
    expect(second.every((c: any) => c.recommendationSource === 'personalized')).toBe(true)
  })

  it('rechaza un type que no sea book', async () => {
    expect((await h.call('GET', '/catalog/recommendations?type=movie')).status).toBe(400)
  })
})

// ---- Libros ----------------------------------------------------------------

const work = (id: string, title: string, author: string, subject: string[] = []): OpenLibrarySearchDoc => ({ key: `/works/${id}`, title, author_name: [author], subject })

// Lo que "existe" en Open Library.
const CATALOG: Record<string, OpenLibrarySearchDoc> = {
  'dark matter': work('OL1W', 'Dark Matter', 'Blake Crouch', ['Science fiction']),
  'the martian': work('OL2W', 'The Martian', 'Andy Weir', ['Fiction']),
  'gone girl': work('OL3W', 'Gone Girl', 'Gillian Flynn', ['Thrillers']),
  recursion: work('OL9W', 'Recursion', 'Blake Crouch', ['Thrillers']),
}
// Con el ruido real de Open Library: "The Hobbit" etiquetado como horror.
const SUBJECTS: Record<string, OpenLibrarySearchDoc[]> = {
  thriller: [
    work('OL3W', 'Gone Girl', 'Gillian Flynn', ['Thrillers']),
    work('OL4W', 'The Silent Patient', 'Alex Michaelides', ['Suspense']),
    work('OL5W', 'Big Little Lies', 'Liane Moriarty', ['Mystery fiction']),
  ],
  horror: [work('OL6W', 'The Hobbit', 'J. R. R. Tolkien', ['Fantasy', 'Dragons']), work('OL7W', 'It', 'Stephen King', ['Horror fiction'])],
  science_fiction: [work('OL1W', 'Dark Matter', 'Blake Crouch', ['Science fiction'])],
}
const TRENDING = [work('OL8W', 'Atomic Habits', 'James Clear'), work('OL9W', 'Recursion', 'Blake Crouch')]

const aiResponse = (titles: [string, string][]) =>
  JSON.stringify({
    recommendations: titles.map(([title, author]) => ({ title, author, synopsis: `Sinopsis de ${title}`, genres: ['Suspenso'], reason: 'Porque te gustó Dark.', basedOn: ['Dark'] })),
  })

function openLibraryAndAi({ aiText = null as string | null, subjects = SUBJECTS, trending = TRENDING } = {}) {
  const prompts: string[] = []
  mockFetch((url, body) => {
    if (url.hostname === 'api.groq.com') {
      prompts.push(body.messages[0].content)
      return aiText ? { choices: [{ message: { content: aiText } }] } : undefined
    }
    if (url.pathname === '/trending/weekly.json') return { works: trending }
    if (url.pathname === '/search.json') {
      const p = url.searchParams
      if (p.get('subject')) return { docs: subjects[p.get('subject')!] ?? [] }
      if (p.get('title')) return { docs: CATALOG[p.get('title')!.toLowerCase()] ? [CATALOG[p.get('title')!.toLowerCase()]] : [] }
      return { docs: [] }
    }
  })
  return prompts
}

const books = async () => (await h.call('GET', '/catalog/recommendations?type=book')).body
const ids = (list: any[]) => list.map((s) => s.content.externalId)

describe('GET /catalog/recommendations?type=book', () => {
  beforeEach(async () => {
    h = createHarness({ GROQ_API_KEY: 'g' })
  })
  const darkRow = () => tracked({ type: 'series', title: 'Dark', genres: ['Misterio'] }, { rating: 5 })

  it('siempre llena 6: primero IA, luego géneros y populares', async () => {
    openLibraryAndAi({ aiText: aiResponse([['Dark Matter', 'Blake Crouch'], ['The Martian', 'Andy Weir'], ['Gone Girl', 'Gillian Flynn'], ['Dark Matter', 'Blake Crouch']]) })
    await darkRow()
    const result = await books()
    expect(ids(result)).toEqual(['OL1W', 'OL2W', 'OL3W', 'OL4W', 'OL5W', 'OL8W'])
    expect(result.map((s: any) => s.source)).toEqual(['ai', 'ai', 'ai', 'genre', 'genre', 'trending'])
    expect(Object.keys(result[0]).sort()).toEqual(SUGGESTION_KEYS)
    expect(result[0]).toMatchObject({ status: 'suggested', reason: 'Porque te gustó Dark.', basedOn: ['Dark'], synopsis: 'Sinopsis de Dark Matter' })
    // The Martian solo dice "Fiction" en Open Library: quedan los géneros de la IA
    expect(result[1].content.genres).toEqual(['Suspenso'])
    // trending sin subjects: sin géneros, no "Ficción"
    expect(result[5].content.genres).toEqual([])
  })

  it('descarta libros inventados y los ya leídos', async () => {
    openLibraryAndAi({ aiText: aiResponse([['Recursion', 'Blake Crouch'], ['El libro inventado', 'Nadie'], ['Gone Girl', 'Gillian Flynn']]) })
    await darkRow()
    await tracked({ type: 'book', title: 'Recursion', externalId: 'OL9W', genres: ['Suspenso'] }, { rating: 5 })
    const result = await books()
    expect(ids(result.filter((s: any) => s.source === 'ai'))).toEqual(['OL3W'])
    expect(ids(result)).not.toContain('OL9W')
  })

  it('solo lo leído cuenta como gusto; lo abandonado, como disgusto', async () => {
    const prompts = openLibraryAndAi({ aiText: aiResponse([['Gone Girl', 'Gillian Flynn']]) })
    await darkRow()
    await tracked({ type: 'book', title: 'Quiero Leerlo', genres: ['Fantasía'] }, { status: 'pendiente' })
    await tracked({ type: 'book', title: 'Lo Dejé', genres: ['Romance'] }, { status: 'abandonado' })
    await tracked({ type: 'book', title: 'Recursion', externalId: 'OL9W', genres: ['Suspenso'] }, { rating: 5 })
    await books()
    const [, block] = /\n<datos>\n([\s\S]*?)\n<\/datos>/.exec(prompts[0])!
    expect(block).toContain('Recursion')
    expect(block).not.toContain('Quiero Leerlo')
    expect(JSON.parse(block).noLeGusto.map((i: any) => i.titulo)).toContain('Lo Dejé')
  })

  it('reutiliza un lote completo sin generar; completa huecos sin IA', async () => {
    const prompts = openLibraryAndAi({ aiText: aiResponse([['Dark Matter', 'Blake Crouch'], ['The Martian', 'Andy Weir'], ['Gone Girl', 'Gillian Flynn']]) })
    await darkRow()
    const first = await books()
    expect(prompts).toHaveLength(1)
    expect(ids(await books())).toEqual(ids(first))
    expect(prompts).toHaveLength(1)

    // descartar uno deja 5: se completa sin IA y los demás se quedan
    await h.call('PATCH', `/catalog/recommendations/books/${first[0].id}`, { status: 'dismissed' })
    const topped = await books()
    expect(prompts).toHaveLength(1)
    expect(topped).toHaveLength(6)
    expect(ids(topped).slice(0, 5)).toEqual(ids(first).slice(1))
    expect(new Set(topped.map((s: any) => s.expiresAt)).size).toBe(1)
  })

  it.each([
    ['la IA falla', { aiText: null }],
    ['la IA devuelve JSON roto', { aiText: 'no es json' }],
  ])('recomienda por géneros cuando %s', async (_, options) => {
    openLibraryAndAi(options)
    await darkRow()
    const result = await books()
    expect(ids(result)).toEqual(['OL3W', 'OL4W', 'OL5W', 'OL8W', 'OL9W'])
    expect(result[0]).toMatchObject({ source: 'genre', reason: null, basedOn: ['Dark'] })
  })

  it('sin llaves de IA también usa géneros', async () => {
    h = createHarness()
    openLibraryAndAi()
    await tracked({ type: 'anime', title: 'Another', genres: ['Horror'] }, { isFavorite: true })
    const result = await books()
    // The Hobbit viene mal etiquetado como horror: no cuenta
    expect(ids(result.filter((s: any) => s.source === 'genre'))).toEqual(['OL7W'])
  })

  it('sin señal positiva: populares, sin llamar a la IA', async () => {
    const prompts = openLibraryAndAi({ aiText: aiResponse([['Gone Girl', 'Gillian Flynn']]) })
    await tracked({ type: 'book', title: 'Recursion', externalId: 'OL9W', genres: ['Suspenso'] }, { rating: 1 })
    const result = await books()
    expect(prompts).toHaveLength(0)
    expect(ids(result)).toEqual(['OL8W'])
    expect(result[0]).toMatchObject({ source: 'trending', basedOn: [] })
  })

  it('refresh genera un lote nuevo aunque haya vigentes', async () => {
    const prompts = openLibraryAndAi({ aiText: aiResponse([['Dark Matter', 'Blake Crouch']]) })
    await darkRow()
    await books()
    expect((await h.call('POST', '/catalog/recommendations/books/refresh')).status).toBe(201)
    expect(prompts).toHaveLength(2)
  })

  it('refresh rechaza un sexto lote con IA en la misma hora', async () => {
    const prompts = openLibraryAndAi({ aiText: aiResponse([['Dark Matter', 'Blake Crouch']]) })
    await darkRow()
    for (let i = 0; i < 5; i++) {
      const at = new Date(Date.now() - i * 60_000).toISOString()
      h.sqlite
        .prepare("INSERT INTO book_suggestions (id, content_id, status, source, created_at, expires_at) VALUES (?, ?, 'dismissed', 'ai', ?, ?)")
        .run(crypto.randomUUID(), h.seedContent({ type: 'book' }), at, at)
    }
    const res = await h.call('POST', '/catalog/recommendations/books/refresh')
    expect(res.status).toBe(429)
    expect(res.body.message).toBe('Ya pediste muchas recomendaciones nuevas. Intenta de nuevo en un rato.')
    expect(prompts).toHaveLength(0)
  })

  it('si todo falla en refresh, conserva las vigentes', async () => {
    openLibraryAndAi({ aiText: aiResponse([['Dark Matter', 'Blake Crouch']]), subjects: {}, trending: [] })
    await darkRow()
    const current = await books()
    expect(ids(current)).toEqual(['OL1W'])
    openLibraryAndAi({ subjects: {}, trending: [] })
    expect(ids((await h.call('POST', '/catalog/recommendations/books/refresh')).body)).toEqual(['OL1W'])
  })
})

describe('PATCH /catalog/recommendations/books/:id y /saved', () => {
  beforeEach(() => {
    h = createHarness()
    openLibraryAndAi()
  })

  it('guardar la agrega como "quiero leer" sin pisar un estado previo; aparece en /saved', async () => {
    const [a, b] = await books()
    // b ya estaba en la lista como leyendo
    expect((await h.call('POST', '/tracking', { contentId: b.contentId, status: 'viendo' })).status).toBe(201)

    const saved = await h.call('PATCH', `/catalog/recommendations/books/${a.id}`, { status: 'saved' })
    expect(saved.body).toMatchObject({ id: a.id, status: 'saved' })
    await h.call('PATCH', `/catalog/recommendations/books/${b.id}`, { status: 'saved' })

    const list = (await h.call('GET', '/tracking?type=book')).body
    expect(list.find((r: any) => r.contentId === a.contentId).status).toBe('pendiente')
    expect(list.find((r: any) => r.contentId === b.contentId).status).toBe('viendo')
    // /saved: solo los que siguen en "quiero leer"
    expect((await h.call('GET', '/catalog/recommendations/books/saved')).body.map((s: any) => s.id)).toEqual([a.id])
  })

  it('descartar no la agrega a la lista', async () => {
    const [a] = await books()
    await h.call('PATCH', `/catalog/recommendations/books/${a.id}`, { status: 'dismissed' })
    expect((await h.call('GET', '/tracking?type=book')).body).toEqual([])
  })

  it('404 si no existe; 400 con id o estado inválidos', async () => {
    expect((await h.call('PATCH', `/catalog/recommendations/books/${crypto.randomUUID()}`, { status: 'saved' })).status).toBe(404)
    expect((await h.call('PATCH', '/catalog/recommendations/books/nope', { status: 'saved' })).status).toBe(400)
    const [a] = await books()
    expect((await h.call('PATCH', `/catalog/recommendations/books/${a.id}`, { status: 'suggested' })).status).toBe(400)
  })
})

describe('rankBookGenres', () => {
  const row = (type: string, title: string, genres: string[], extra: { rating?: number; isFavorite?: boolean } = {}) =>
    ({ status: 'terminado', rating: extra.rating ?? null, isFavorite: extra.isFavorite ?? false, content: { type, title, genres } }) as never

  it('lo leído pesa más que lo visto', () => {
    const ranked = rankBookGenres({ books: [row('book', 'Dune', ['Ciencia Ficción'], { rating: 5 })], audiovisual: [row('series', 'Dark', ['Misterio'], { rating: 5 })] })
    expect(ranked.map((g) => g.genre)).toEqual(['Ciencia Ficción', 'Suspenso'])
  })

  it('suprime géneros de libros con 1 o 2', () => {
    expect(rankBookGenres({ books: [row('book', 'Twilight', ['Romance'], { rating: 1 })], audiovisual: [row('anime', 'Toradora', ['Romance'])] })).toEqual([])
  })

  it('mapea géneros de AniList y TMDB e ignora los que no tienen equivalente', () => {
    const ranked = rankBookGenres({ books: [], audiovisual: [row('anime', 'Steins;Gate', ['Sci-Fi', 'Sports']), row('movie', 'Coco', ['Animación', 'Familiar'])] })
    expect(ranked).toEqual([{ genre: 'Ciencia Ficción', basedOn: ['Steins;Gate'] }])
  })
})
