// Portado de backend/src/tracking/tracking.service.spec.ts, ahora contra el
// Worker real con D1 (sin mocks de Prisma). Los casos de "otro usuario" ya no
// aplican: no hay usuarios.
import { beforeEach, describe, expect, it } from 'vitest'
import { createHarness, USER_CONTENT_KEYS, CONTENT_KEYS } from './fakes'

let h: ReturnType<typeof createHarness>
beforeEach(() => {
  h = createHarness()
})

async function track(contentId: string, body: Record<string, unknown> = {}) {
  const res = await h.call('POST', '/tracking', { contentId, ...body })
  expect(res.status).toBe(201)
  return res.body
}

describe('auth', () => {
  it('rechaza sin llave o con una llave incorrecta', async () => {
    expect((await h.call('GET', '/tracking', undefined, null)).status).toBe(401)
    expect((await h.call('GET', '/tracking', undefined, 'otra')).status).toBe(401)
    const res = await h.call('GET', '/tracking', undefined, 'otra')
    expect(res.body).toMatchObject({ statusCode: 401, error: 'UnauthorizedException' })
  })

  it('sin SYNC_TOKEN configurado no entra nadie', async () => {
    h = createHarness({ SYNC_TOKEN: undefined })
    expect((await h.call('GET', '/tracking')).status).toBe(401)
  })
})

describe('list', () => {
  it('sin type devuelve solo lo audiovisual; con type=book solo libros', async () => {
    const movie = h.seedContent({ type: 'movie' })
    const book = h.seedContent({ type: 'book' })
    await track(movie)
    await track(book)

    const av = await h.call('GET', '/tracking')
    expect(av.body.map((r: any) => r.contentId)).toEqual([movie])
    const books = await h.call('GET', '/tracking?type=book')
    expect(books.body.map((r: any) => r.contentId)).toEqual([book])
  })

  it('filtra por estado y favorito y ordena por updatedAt desc', async () => {
    const a = h.seedContent()
    const b = h.seedContent()
    await track(a, { status: 'viendo', isFavorite: true })
    await new Promise((r) => setTimeout(r, 5))
    await track(b, { status: 'pendiente' })

    expect((await h.call('GET', '/tracking')).body.map((r: any) => r.contentId)).toEqual([b, a])
    expect((await h.call('GET', '/tracking?status=viendo')).body.map((r: any) => r.contentId)).toEqual([a])
    expect((await h.call('GET', '/tracking?favorite=true')).body.map((r: any) => r.contentId)).toEqual([a])
    expect((await h.call('GET', '/tracking?favorite=false')).body.map((r: any) => r.contentId)).toEqual([b])
  })

  it('rechaza un estado inválido', async () => {
    expect((await h.call('GET', '/tracking?status=visto')).status).toBe(400)
  })
})

describe('create', () => {
  it('responde con la misma forma que UserContent del frontend (sin userId)', async () => {
    const row = await track(h.seedContent({ genres: ['Drama'], metadata: { voteAverage: 8 } }))
    expect(Object.keys(row).sort()).toEqual(USER_CONTENT_KEYS)
    expect(Object.keys(row.content).sort()).toEqual(CONTENT_KEYS)
    expect(row.isFavorite).toBe(false)
    expect(row.content.genres).toEqual(['Drama'])
    expect(row.content.metadata).toEqual({ voteAverage: 8 })
    expect(row.addedAt).toMatch(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/)
  })

  it('guarda un libro sin estado como leído (versiones viejas de la app)', async () => {
    const row = await track(h.seedContent({ type: 'book', metadata: { pages: 320 } }), { rating: 4, isFavorite: true })
    expect(row).toMatchObject({ status: 'terminado', rating: 4, isFavorite: true, totalPages: 320, currentPage: 320 })
    expect(row.finishedAt).toEqual(expect.any(String))
  })

  it('guarda un libro como "quiero leer" con las páginas de Open Library', async () => {
    const row = await track(h.seedContent({ type: 'book', metadata: { pages: 210 } }), { status: 'pendiente' })
    expect(row).toMatchObject({ status: 'pendiente', totalPages: 210, currentPage: null, finishedAt: null })
  })

  it('rechaza páginas en contenido audiovisual', async () => {
    const res = await h.call('POST', '/tracking', { contentId: h.seedContent(), totalPages: 100 })
    expect(res.status).toBe(400)
    expect(res.body.message).toBe('Solo los libros tienen páginas')
  })

  it('respeta el estado pedido en audiovisual; sin estado queda pendiente', async () => {
    expect(await track(h.seedContent(), { status: 'viendo' })).toMatchObject({ status: 'viendo', finishedAt: null })
    expect(await track(h.seedContent())).toMatchObject({ status: 'pendiente' })
  })

  it('agregar dos veces actualiza el mismo registro (upsert)', async () => {
    const id = h.seedContent()
    const first = await track(id, { rating: 3 })
    const second = await track(id, { status: 'viendo' })
    expect(second.id).toBe(first.id)
    expect(second).toMatchObject({ status: 'viendo', rating: 3 })
    expect((await h.call('GET', '/tracking')).body).toHaveLength(1)
  })

  it('404 si el contenido no existe; 400 si contentId no es un uuid', async () => {
    expect((await h.call('POST', '/tracking', { contentId: crypto.randomUUID() })).status).toBe(404)
    expect((await h.call('POST', '/tracking', { contentId: 'x' })).status).toBe(400)
    expect((await h.call('POST', '/tracking', {})).status).toBe(400)
  })
})

describe('update', () => {
  async function bookRow(extra: Record<string, unknown> = {}) {
    const row = await track(h.seedContent({ type: 'book' }), { status: 'pendiente' })
    if (Object.keys(extra).length) await h.call('PATCH', `/tracking/${row.id}`, extra)
    return row.id as string
  }

  it('un libro cambia de calificación y de estado de lectura', async () => {
    const id = await bookRow()
    expect((await h.call('PATCH', `/tracking/${id}`, { rating: 2 })).body.rating).toBe(2)
    expect((await h.call('PATCH', `/tracking/${id}`, { status: 'viendo' })).body).toMatchObject({ status: 'viendo', finishedAt: null })
  })

  it('registra la página actual y rechaza pasarse del total', async () => {
    const id = await bookRow({ totalPages: 300 })
    expect((await h.call('PATCH', `/tracking/${id}`, { currentPage: 120 })).body.currentPage).toBe(120)
    const res = await h.call('PATCH', `/tracking/${id}`, { currentPage: 301 })
    expect(res.status).toBe(400)
    expect(res.body.message).toBe('La página actual no puede pasar de 300')
  })

  it('terminar un libro lo deja en la última página', async () => {
    const id = await bookRow({ totalPages: 300, currentPage: 80 })
    const res = await h.call('PATCH', `/tracking/${id}`, { status: 'terminado' })
    expect(res.body.currentPage).toBe(300)
    expect(res.body.finishedAt).toEqual(expect.any(String))
  })

  it('achicar el total recorta la página actual', async () => {
    const id = await bookRow({ totalPages: 300, currentPage: 280 })
    expect((await h.call('PATCH', `/tracking/${id}`, { totalPages: 250 })).body).toMatchObject({ totalPages: 250, currentPage: 250 })
  })

  it.each([{ currentSeason: 1 }, { currentEpisode: 3 }])('rechaza campos audiovisuales en un libro: %o', async (dto) => {
    const id = await bookRow()
    expect((await h.call('PATCH', `/tracking/${id}`, dto)).status).toBe(400)
  })

  it.each([{ currentPage: 10 }, { totalPages: 100 }])('rechaza campos de libro en una película: %o', async (dto) => {
    const { id } = await track(h.seedContent())
    expect((await h.call('PATCH', `/tracking/${id}`, dto)).status).toBe(400)
  })

  it('temporada, episodio, favorito y notas en audiovisual; ignora campos desconocidos', async () => {
    const { id } = await track(h.seedContent({ type: 'series' }))
    const res = await h.call('PATCH', `/tracking/${id}`, { currentSeason: 2, currentEpisode: 5, isFavorite: true, notes: 'buena', userId: 'x', id: 'y' })
    expect(res.body).toMatchObject({ id, currentSeason: 2, currentEpisode: 5, isFavorite: true, notes: 'buena' })
  })

  it('404 para un registro que no existe', async () => {
    expect((await h.call('PATCH', '/tracking/no-existe', { rating: 3 })).status).toBe(404)
  })
})

describe('remove', () => {
  it('borra y responde { success: true }', async () => {
    const { id } = await track(h.seedContent())
    expect((await h.call('DELETE', `/tracking/${id}`)).body).toEqual({ success: true })
    expect((await h.call('GET', '/tracking')).body).toEqual([])
    expect((await h.call('DELETE', `/tracking/${id}`)).status).toBe(404)
  })
})

describe('validación de rating', () => {
  it.each([0, 6, 3.5])('rechaza rating %p al crear y al editar', async (rating) => {
    const contentId = h.seedContent()
    expect((await h.call('POST', '/tracking', { contentId, rating })).status).toBe(400)
    const { id } = await track(contentId)
    expect((await h.call('PATCH', `/tracking/${id}`, { rating })).status).toBe(400)
  })

  it('acepta de 1 a 5', async () => {
    for (const rating of [1, 5]) expect((await h.call('POST', '/tracking', { contentId: h.seedContent(), rating })).status).toBe(201)
  })
})
