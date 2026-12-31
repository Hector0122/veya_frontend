// Vellum → Veya → Vital: ligar el libro, avanzar en la lista y dejar un solo registro por título y día.
import { beforeEach, describe, expect, it } from 'vitest'
import { Avances } from '../src/index'
import { emparejar, type Avance } from '../src/lecturas'
import { hoyEn, notaDe, type AvisoVital, type BuzonVital, type Contenido } from '../src/vital'
import { createHarness, mockFetch } from './fakes'

/** Vital falso con las mismas reglas que su buzón (vital_frontend, cloud-worker/src/buzon.ts). */
function fakeVital() {
  const registros = new Map<string, Contenido & { actividad: string; fecha: string }>()
  const estado = { caido: false, llamadas: 0 }
  const igual = (a: Contenido, b: Contenido) => a.duracionMin === b.duracionMin && a.nota === b.nota
  const entrar = () => {
    estado.llamadas++
    if (estado.caido) throw new Error('caído')
  }
  const vital: BuzonVital = {
    async dejar(a: AvisoVital) {
      entrar()
      const ya = registros.get(a.ref)
      if (ya) return { ok: true, id: a.ref, nuevo: false, quedo: { duracionMin: ya.duracionMin, nota: ya.nota } }
      registros.set(a.ref, { actividad: a.actividad, fecha: a.fecha, duracionMin: a.duracionMin, nota: a.nota })
      return { ok: true, id: a.ref, nuevo: true }
    },
    async actualizar(a, antes) {
      entrar()
      const ya = registros.get(a.ref)
      if (!ya) return 'no-esta'
      if (igual(ya, a)) return 'igual'
      if (!igual(ya, antes)) return 'editado'
      registros.set(a.ref, { ...ya, duracionMin: a.duracionMin, nota: a.nota })
      return 'actualizado'
    },
    async quitar(_app, ref, antes) {
      entrar()
      const ya = registros.get(ref)
      if (!ya || (antes && !igual(ya, antes))) return false
      return registros.delete(ref)
    },
  }
  return { vital, estado, registros, lista: () => [...registros.values()] }
}

let v: ReturnType<typeof fakeVital>
let h: ReturnType<typeof createHarness>
let vellum: Avances
beforeEach(() => {
  v = fakeVital()
  h = createHarness({ VITAL: v.vital })
  vellum = new Avances({} as never, h.env)
})

const DIA = '2026-12-29'
const solaris = (extra: Partial<Avance> = {}): Avance => ({
  ref: 'abc123', titulo: 'Solaris', autor: 'Stanislaw Lem', fecha: DIA, segundos: 600, fraccion: 0.1, capitulo: 'La llegada', terminado: false, leido: 1000, ...extra,
})
async function libro(title = 'Solaris', authors = ['Stanisław Lem'], body: Record<string, unknown> = { status: 'pendiente' }) {
  const contentId = h.seedContent({ type: 'book', title, metadata: { authors, pages: 200 } })
  const { body: row } = await h.call('POST', '/tracking', { contentId, ...body })
  return { contentId, id: row.id as string }
}
const fila = async (contentId: string) => (await h.call('GET', '/tracking?type=book')).body.find((r: any) => r.contentId === contentId)

describe('emparejar', () => {
  const c = (title: string, authors: string[] = []) => ({ id: title, title, metadata: { authors } }) as never

  it('liga solo con el mismo título y autor, y si hay uno solo', () => {
    const lista = [c('Solaris', ['Stanisław Lem']), c('El túnel', ['Ernesto Sabato']), c('Un mundo feliz')]
    expect(emparejar({ titulo: 'SOLARIS', autor: 'Lem, Stanislaw' }, lista).ligado?.id).toBe('Solaris')
    expect(emparejar({ titulo: 'El Tunel (Spanish Edition)', autor: 'Ernesto Sábato' }, lista).ligado?.id).toBe('El túnel')
    expect(emparejar({ titulo: 'Solaris', autor: 'Otra Persona' }, lista).ligado).toBeNull()
    const dos = [c('Solaris', ['Stanisław Lem']), c('Solaris', ['Lem'])]
    expect(emparejar({ titulo: 'Solaris', autor: 'Lem' }, dos)).toMatchObject({ ligado: null, candidatos: [{}, {}] })
  })

  it('sin autor en Veya no adivina: lo propone primero', () => {
    const r = emparejar({ titulo: 'Un mundo feliz', autor: 'Aldous Huxley' }, [c('Un mundo aparte'), c('Un mundo feliz'), c('Carrie')])
    expect(r.ligado).toBeNull()
    expect(r.candidatos[0].id).toBe('Un mundo feliz')
    expect(r.candidatos.map((x) => x.id)).not.toContain('Carrie')
  })
})

describe('leer en Vellum', () => {
  it('avanza el libro en Veya y deja la lectura en Vital', async () => {
    const { contentId } = await libro()
    expect(await vellum.dejar('vellum', [solaris()])).toEqual({ porElegir: [] })
    expect(await fila(contentId)).toMatchObject({ status: 'viendo', currentPage: 20, lectura: { app: 'vellum', ref: 'abc123', capitulo: 'La llegada', fraccion: 0.1 } })
    expect(v.lista()).toEqual([{ actividad: 'Libros', fecha: DIA, duracionMin: 10, nota: 'Leí Solaris, voy en «La llegada», 10%' }])
  })

  it('varias lecturas del día son un solo registro que crece; repetir no suma', async () => {
    await libro()
    await vellum.dejar('vellum', [solaris()])
    const mas = solaris({ segundos: 1500, fraccion: 0.2, leido: 2000 })
    await vellum.dejar('vellum', [mas])
    await vellum.dejar('vellum', [mas])
    await vellum.dejar('vellum', [solaris()]) // la vieja, repetida tarde
    expect(v.lista()).toEqual([expect.objectContaining({ duracionMin: 25, nota: 'Leí Solaris, voy en «La llegada», 20%' })])
    await vellum.dejar('vellum', [solaris({ fecha: '2026-12-30', segundos: 300, leido: 9000 })])
    expect(v.lista().map((r) => [r.fecha, r.duracionMin])).toEqual([[DIA, 25], ['2026-12-30', 5]])
  })

  it('abrirlo menos de un minuto no se anota en Vital', async () => {
    await libro()
    await vellum.dejar('vellum', [solaris({ segundos: 20 })])
    expect(v.lista()).toEqual([])
  })

  it('una lectura vieja que llega tarde no te regresa de página', async () => {
    const { contentId } = await libro()
    await vellum.dejar('vellum', [solaris({ fraccion: 0.5, leido: 5000 })])
    await vellum.dejar('vellum', [solaris({ fecha: '2026-12-28', fraccion: 0.3, leido: 3000 })])
    expect(await fila(contentId)).toMatchObject({ currentPage: 100, lectura: { fraccion: 0.5 } })
    expect(v.lista()).toHaveLength(2)
  })

  it('terminarlo lo marca leído y queda en el mismo registro', async () => {
    const { contentId } = await libro()
    await vellum.dejar('vellum', [solaris()])
    await vellum.dejar('vellum', [solaris({ segundos: 1200, fraccion: 1, terminado: true, leido: 2000 })])
    expect(await fila(contentId)).toMatchObject({ status: 'terminado', currentPage: 200, finishedAt: expect.any(String) })
    expect(v.lista()).toEqual([expect.objectContaining({ duracionMin: 20, nota: 'Terminé Solaris' })])
  })

  it('releer un libro terminado no lo saca de leídos', async () => {
    const { contentId } = await libro('Solaris', ['Stanisław Lem'], { status: 'terminado' })
    await vellum.dejar('vellum', [solaris({ fecha: '2026-01-15' })]) // otro día que el de agregarlo
    expect(await fila(contentId)).toMatchObject({ status: 'terminado', currentPage: 200 })
    expect(v.registros.get(`${contentId}-2026-01-15`)?.nota).toMatch(/^Leí Solaris/)
  })

  it('si Vital no contesta, espera y llega después una sola vez', async () => {
    await libro()
    v.estado.caido = true
    await vellum.dejar('vellum', [solaris()])
    await vellum.dejar('vellum', [solaris({ segundos: 1200, leido: 2000 })])
    expect(v.lista()).toEqual([])
    v.estado.caido = false
    await h.call('GET', '/tracking')
    expect(v.lista()).toEqual([expect.objectContaining({ duracionMin: 20 })])
    const { llamadas } = v.estado
    await h.call('GET', '/tracking')
    expect(v.estado.llamadas).toBe(llamadas)
  })

  it('lo que editas o borras en Vital se respeta', async () => {
    const { contentId } = await libro()
    await vellum.dejar('vellum', [solaris()])
    v.registros.delete(`${contentId}-${DIA}`)
    await vellum.dejar('vellum', [solaris({ segundos: 1200, leido: 2000 })])
    await vellum.dejar('vellum', [solaris({ segundos: 1800, leido: 3000 })])
    expect(v.lista()).toEqual([])
  })

  it('dos avisos iguales al mismo tiempo dejan un solo registro que sigue creciendo', async () => {
    await libro()
    await Promise.all([vellum.dejar('vellum', [solaris()]), vellum.dejar('vellum', [solaris()])])
    const mas = solaris({ segundos: 1200, leido: 2000 })
    await Promise.all([vellum.dejar('vellum', [mas]), vellum.dejar('vellum', [mas])])
    // la tablet estaba sin internet: misma última lectura, más tiempo
    await vellum.dejar('vellum', [{ ...mas, segundos: 1800 }])
    expect(v.lista()).toEqual([expect.objectContaining({ duracionMin: 30 })])
  })

  it('ignora avances raros y rechaza otras apps', async () => {
    await libro()
    await vellum.dejar('vellum', [null, { ...solaris(), fraccion: 3 }, { ...solaris(), fecha: 'hoy' }, { ...solaris(), titulo: '' }])
    expect(v.lista()).toEqual([])
    await expect(vellum.dejar('otra', [])).rejects.toThrow()
  })
})

describe('escuchar en Vibes', () => {
  const oido = (extra: Partial<Avance> = {}) => solaris({ ref: 'libro-1', capitulo: '', fraccion: 0.25, segundos: 1800, leido: 5000, ...extra })

  it('el audiolibro avanza el libro y queda en Vital como escuchado', async () => {
    const { contentId } = await libro()
    expect(await vellum.dejar('vibes', [oido()])).toEqual({ porElegir: [] })
    expect(await fila(contentId)).toMatchObject({ status: 'viendo', currentPage: 50, lectura: { app: 'vibes', fraccion: 0.25 } })
    expect(v.lista()).toEqual([{ actividad: 'Libros', fecha: DIA, duracionMin: 30, nota: 'Escuché Solaris, voy en 25%' }])
  })

  it('el mismo libro leído y escuchado es un solo registro, y no te regresa de página', async () => {
    const { contentId } = await libro()
    await vellum.dejar('vellum', [solaris({ fraccion: 0.5 })])
    await vellum.dejar('vibes', [oido({ fraccion: 0.02 })])
    expect(v.lista()).toEqual([expect.objectContaining({ duracionMin: 40, nota: 'Leí y escuché Solaris, voy en 2%' })])
    expect(await fila(contentId)).toMatchObject({ currentPage: 100 })
    await vellum.dejar('vibes', [oido({ fraccion: 0.6, segundos: 2400, leido: 9000 })])
    expect(await fila(contentId)).toMatchObject({ currentPage: 120 })
    await vellum.dejar('vibes', [oido({ fraccion: 1, terminado: true, segundos: 3000, leido: 9500 })])
    expect(v.lista()).toEqual([expect.objectContaining({ duracionMin: 60, nota: 'Terminé Solaris' })])
    expect(await fila(contentId)).toMatchObject({ status: 'terminado' })
  })

  it('sin autor pregunta; lo que ya elegiste en Vellum no se vuelve a preguntar', async () => {
    const { contentId } = await libro('Project Hail Mary', ['Andy Weir'])
    const hail = { titulo: 'Proyecto Hail Mary', autor: 'Andy Weir' }
    await vellum.dejar('vellum', [solaris(hail)])
    await h.call('POST', '/enlaces', { app: 'vellum', ref: 'abc123', contentId })
    expect(await vellum.dejar('vibes', [oido(hail)])).toEqual({ porElegir: [] })
    expect(await vellum.dejar('vibes', [oido({ ref: 'libro-2', titulo: 'Otro libro', autor: '' })])).toEqual({ porElegir: ['Otro libro'] })
    expect((await h.call('GET', '/enlaces')).body).toEqual([expect.objectContaining({ app: 'vibes', titulo: 'Otro libro', minutos: 30 })])
    const { body } = await h.call('POST', '/enlaces', { app: 'vibes', ref: 'libro-2', accion: 'nuevo' })
    expect(await fila(body.contentId)).toMatchObject({ content: { source: 'vibes', title: 'Otro libro' }, lectura: { fraccion: 0.25 } })
  })
})

describe('manga de Vellum', () => {
  const tomo = (extra: Partial<Avance> = {}) => solaris({ ref: 'manga-berserk', titulo: 'Berserk', autor: '', capitulo: 'Tomo 3', fraccion: 0.45, ...extra })
  const berserk = {
    id: 30002, title: { romaji: 'Berserk', english: 'Berserk', native: 'ベルセルク' }, coverImage: { extraLarge: 'https://img/berserk.jpg' },
    genres: ['Action', 'Horror', 'Fantasy'], startDate: { year: 1989 }, volumes: null,
    staff: { edges: [
      { role: 'Story & Art', node: { name: { full: 'Kentarou Miura' } } },
      { role: 'Translator (English)', node: { name: { full: 'Otra Persona' } } },
      { role: 'Art Assistant', node: { name: { full: 'Asistente' } } },
    ] },
  }

  it('propone la serie de AniList; con un toque queda ligada para todos los tomos', async () => {
    const pedidos = mockFetch((url, body) => (url.hostname === 'graphql.anilist.co' && body.query.includes('type: MANGA') ? { data: { Page: { media: [berserk] } } } : undefined))
    expect(await vellum.dejar('vellum', [tomo()])).toEqual({ porElegir: ['Berserk'] })
    const { body } = await h.call('GET', '/enlaces')
    expect(body[0].candidatos).toEqual([expect.objectContaining({ title: 'Berserk', type: 'book', source: 'anilist', posterUrl: 'https://img/berserk.jpg', metadata: expect.objectContaining({ authors: ['Kentarou Miura'] }) })])
    const contentId = body[0].candidatos[0].id
    await h.call('POST', '/enlaces', { app: 'vellum', ref: 'manga-berserk', contentId })
    expect(v.lista()).toEqual([{ actividad: 'Libros', fecha: DIA, duracionMin: 10, nota: 'Leí Berserk, voy en «Tomo 3», 45%' }])

    // el siguiente tomo, el mismo día: ya no pregunta y sigue siendo un registro
    expect(await vellum.dejar('vellum', [tomo({ capitulo: 'Tomo 4', fraccion: 0.1, segundos: 2400, leido: 9000 })])).toEqual({ porElegir: [] })
    expect(v.lista()).toEqual([expect.objectContaining({ duracionMin: 40, nota: 'Leí Berserk, voy en «Tomo 4», 10%' })])
    expect(await fila(contentId)).toMatchObject({ status: 'viendo', currentPage: null, lectura: { capitulo: 'Tomo 4' } })
    pedidos.mockClear()
    expect((await h.call('GET', '/enlaces')).body).toEqual([])
    expect(pedidos).not.toHaveBeenCalled()
  })

  it('si AniList no contesta igual se puede elegir, y los libros no lo consultan', async () => {
    const pedidos = mockFetch(() => undefined)
    await vellum.dejar('vellum', [solaris(), tomo()])
    expect((await h.call('GET', '/enlaces')).body.map((e: any) => [e.ref, e.candidatos])).toEqual([['abc123', []], ['manga-berserk', []]])
    expect(pedidos).toHaveBeenCalledTimes(1)
    const { body } = await h.call('POST', '/enlaces', { app: 'vellum', ref: 'manga-berserk', accion: 'nuevo' })
    expect(await fila(body.contentId)).toMatchObject({ content: { title: 'Berserk', source: 'vellum' } })
  })

  it('buscarlo a mano busca mangas, y su detalle se refresca como manga', async () => {
    mockFetch((_url, body) => (body?.variables.search ? { data: { Page: { media: [berserk] } } } : body?.query.includes('type: MANGA') ? { data: { Media: { ...berserk, volumes: 41 } } } : undefined))
    const { body } = await h.call('GET', '/catalog/books/search?q=berserk&manga=1')
    expect(body).toEqual([expect.objectContaining({ type: 'book', title: 'Berserk' })])
    expect((await h.call('GET', `/catalog/${body[0].id}`)).body).toMatchObject({ type: 'book', metadata: { volumes: 41 } })
  })
})

describe('podcasts de Vibes', () => {
  const caso = (extra: Partial<Avance> = {}) => solaris({ tipo: 'podcast', ref: 'podcast-123456', titulo: 'Un programa', autor: 'Su autor', capitulo: 'Episodio 2', segundos: 1500, ...extra })

  it('un registro por programa y día, sin preguntar y sin entrar a tu lista', async () => {
    expect(await vellum.dejar('vibes', [caso()])).toEqual({ porElegir: [] })
    expect(v.lista()).toEqual([{ actividad: 'Podcast', fecha: DIA, duracionMin: 25, nota: 'Escuché Un programa, «Episodio 2»' }])
    await vellum.dejar('vibes', [caso({ segundos: 3000, capitulo: 'Episodio 3', leido: 2000 })])
    await vellum.dejar('vibes', [caso({ segundos: 3000, capitulo: 'Episodio 3', leido: 2000 })])
    await vellum.dejar('vibes', [caso({ ref: 'podcast-2', titulo: 'Otro programa', segundos: 600, capitulo: '' })])
    expect(v.lista().map((r) => [r.duracionMin, r.nota])).toEqual([[50, 'Escuché Un programa, «Episodio 3»'], [10, 'Escuché Otro programa']])
    expect((await h.call('GET', '/tracking')).body).toEqual([])
    expect((await h.call('GET', '/tracking?type=book')).body).toEqual([])
    expect((await h.call('GET', '/enlaces')).body).toEqual([])
  })
})

describe('elegir qué libro es', () => {
  it('lo que no es seguro espera; al elegirlo recibe todo lo leído', async () => {
    const { contentId } = await libro('Un mundo feliz', [])
    const feliz = solaris({ titulo: 'Un mundo feliz', autor: 'Aldous Huxley' })
    expect(await vellum.dejar('vellum', [feliz, { ...feliz, fecha: '2026-12-30', segundos: 300, fraccion: 0.4, leido: 2000 }])).toEqual({ porElegir: ['Un mundo feliz'] })
    expect(v.lista()).toEqual([])
    const { body } = await h.call('GET', '/enlaces')
    expect(body).toEqual([expect.objectContaining({ app: 'vellum', ref: 'abc123', minutos: 15, candidatos: [expect.objectContaining({ id: contentId })] })])

    expect((await h.call('POST', '/enlaces', { app: 'vellum', ref: 'abc123', contentId })).body).toEqual({ contentId })
    expect(v.lista().map((r) => r.duracionMin)).toEqual([10, 5])
    expect(await fila(contentId)).toMatchObject({ status: 'viendo', currentPage: 80 })
    expect((await h.call('GET', '/enlaces')).body).toEqual([])
    expect(await vellum.dejar('vellum', [])).toEqual({ porElegir: [] })
  })

  it('agregarlo tal cual crea el libro con su título y autor', async () => {
    await vellum.dejar('vellum', [solaris({ titulo: 'Blame! 1', autor: 'Tsutomu Nihei' })])
    const { body } = await h.call('POST', '/enlaces', { app: 'vellum', ref: 'abc123', accion: 'nuevo' })
    expect(await fila(body.contentId)).toMatchObject({ status: 'viendo', content: { title: 'Blame! 1', source: 'vellum', metadata: { authors: ['Tsutomu Nihei'] } } })
    expect((await h.call('GET', `/catalog/${body.contentId}`)).body.title).toBe('Blame! 1')
    expect(v.lista()).toHaveLength(1)
  })

  it('no llevarlo lo deja fuera; "no es este" mueve los minutos al correcto', async () => {
    const malo = await libro()
    const bueno = await libro('Solaris, edición ilustrada', [])
    await vellum.dejar('vellum', [solaris()])
    await h.call('POST', '/enlaces', { app: 'vellum', ref: 'abc123', accion: 'soltar' })
    expect(v.lista()).toEqual([])
    expect((await fila(malo.contentId)).lectura).toBeUndefined()
    await h.call('POST', '/enlaces', { app: 'vellum', ref: 'abc123', contentId: bueno.contentId })
    expect([...v.registros.keys()]).toEqual([`${bueno.contentId}-${DIA}`])
    await h.call('POST', '/enlaces', { app: 'vellum', ref: 'abc123', accion: 'ignorar' })
    expect(await vellum.dejar('vellum', [solaris({ leido: 9000 })])).toEqual({ porElegir: [] })
    expect(v.lista()).toEqual([])
  })

  it('valida lo que llega', async () => {
    const pelicula = h.seedContent()
    await vellum.dejar('vellum', [solaris()])
    expect((await h.call('POST', '/enlaces', { app: 'vellum', ref: 'abc123' })).status).toBe(400)
    expect((await h.call('POST', '/enlaces', { app: 'vellum', ref: 'abc123', contentId: pelicula })).status).toBe(400)
    expect((await h.call('POST', '/enlaces', { app: 'vellum', ref: 'nada', accion: 'nuevo' })).status).toBe(404)
  })
})

describe('lo que marcas en Veya', () => {
  const hoy = hoyEn()
  async function track(c: Parameters<typeof h.seedContent>[0], body: Record<string, unknown> = {}) {
    const contentId = h.seedContent(c)
    const { body: row } = await h.call('POST', '/tracking', { contentId, ...body })
    return { contentId, id: row.id as string, row, patch: (dto: object) => h.call('PATCH', `/tracking/${row.id}`, dto) }
  }

  it('una película terminada queda hoy en Películas, una vez, y se quita si la desmarcas', async () => {
    const p = await track({ title: 'Watchmen' })
    expect((await p.patch({ status: 'terminado' })).body.vital).toBe('anotado')
    await p.patch({ status: 'terminado' })
    expect(v.lista()).toEqual([{ actividad: 'Películas', fecha: hoy, nota: 'Vi Watchmen', duracionMin: undefined }])
    await p.patch({ status: 'viendo' })
    expect(v.lista()).toEqual([])
  })

  it('los episodios del día se juntan, y corregir corrige', async () => {
    const s = await track({ type: 'series', title: 'From' }, { status: 'viendo' })
    await s.patch({ currentSeason: 3, currentEpisode: 1 })
    expect(v.lista()[0].nota).toBe('Vi From, T3 E1')
    // otro día: parte de donde iba
    h.sqlite.exec(`DELETE FROM vital_dias`)
    v.registros.clear()
    await s.patch({ currentSeason: 3, currentEpisode: 2 })
    expect(v.lista()[0].nota).toBe('Vi From, T3 E2')
    await s.patch({ currentSeason: 3, currentEpisode: 5 })
    expect(v.lista()).toEqual([expect.objectContaining({ nota: 'Vi From, T3 E2 a E5' })])
    await s.patch({ currentSeason: 3, currentEpisode: 1 })
    expect(v.lista()).toEqual([])
  })

  it('las páginas a mano van en el mismo registro que lo leído en Vellum', async () => {
    const { contentId, id } = await libro()
    await h.call('PATCH', `/tracking/${id}`, { currentPage: 12 })
    await h.call('PATCH', `/tracking/${id}`, { currentPage: 30 })
    expect(v.lista()).toEqual([expect.objectContaining({ actividad: 'Libros', nota: 'Leí Solaris, voy en la página 30' })])
    await vellum.dejar('vellum', [solaris({ fecha: hoy })])
    await h.call('PATCH', `/tracking/${id}`, { status: 'terminado' })
    expect(v.registros.size).toBe(1)
    expect(v.registros.get(`${contentId}-${hoy}`)).toMatchObject({ duracionMin: 10, nota: 'Terminé Solaris' })
  })

  it('calificar, favorito, notas o el total de páginas no son algo que hiciste', async () => {
    const { id } = await libro()
    const r = await h.call('PATCH', `/tracking/${id}`, { rating: 5, isFavorite: true, notes: 'x', totalPages: 300 })
    expect(r.body.vital).toBeUndefined()
    expect(v.lista()).toEqual([])
  })

  it('agregar algo ya terminado se anota solo, y "No fue hoy" lo quita y no vuelve', async () => {
    const p = await track({ title: 'Akira' }, { status: 'terminado' })
    expect(p.row.vital).toBe('anotado')
    expect(v.lista()).toEqual([{ actividad: 'Películas', fecha: hoy, nota: 'Vi Akira', duracionMin: undefined }])
    await h.call('DELETE', `/vital/${p.contentId}`)
    await p.patch({ rating: 5 })
    await h.call('GET', '/tracking')
    expect(v.lista()).toEqual([])
    expect((await h.call('DELETE', `/vital/${crypto.randomUUID()}`)).status).toBe(404)
  })

  it('agregar sin terminar no se anota, y un libro calificado al agregarlo sí', async () => {
    expect((await track({ title: 'Akira' })).row.vital).toBeUndefined()
    expect((await track({ type: 'series', title: 'From' }, { status: 'viendo' })).row.vital).toBeUndefined()
    expect((await track({ type: 'book', title: 'Carrie' }, { rating: 4 })).row.vital).toBe('anotado')
    expect(v.lista().map((r) => r.nota)).toEqual(['Terminé Carrie'])
  })

  it('sin Vital conectado, Veya funciona igual', async () => {
    h.env.VITAL = undefined
    const p = await track({ title: 'Akira' })
    expect((await p.patch({ status: 'terminado' })).status).toBe(200)
    h.env.VITAL = v.vital
    await h.call('GET', '/tracking')
    expect(v.lista()).toHaveLength(1)
  })
})

it('notaDe: temporada nueva, rango de páginas y terminar una serie', () => {
  const base = { desde: null, hasta: null, terminado: false, minutos: 0, capitulo: '', fraccion: null }
  const serie = { type: 'series', title: 'From' }
  const lib = { type: 'book', title: 'Solaris' }
  expect(notaDe(serie, { ...base, desde: [3, 10], hasta: [4, 2] })).toBe('Vi From, hasta T4 E2')
  expect(notaDe(serie, { ...base, desde: [3, 10], hasta: [4, 0] })).toBeNull()
  expect(notaDe(serie, { ...base, hasta: [0, 7] })).toBe('Vi From, E7')
  expect(notaDe(serie, { ...base, terminado: true })).toBe('Terminé de ver From')
  expect(notaDe(serie, { ...base, terminado: true, desde: [3, 9], hasta: [3, 10] })).toBe('Terminé From, T3 E10')
  expect(notaDe(lib, { ...base, desde: [0, 120], hasta: [0, 150] })).toBe('Leí Solaris, de la página 120 a la 150')
  expect(notaDe(lib, { ...base, minutos: 3, fraccion: 0.184 })).toBe('Leí Solaris, voy en 18%')
  expect(notaDe(lib, { ...base, minutos: 3, apps: ['vibes'], desde: [0, 1], hasta: [0, 9] })).toBe('Leí y escuché Solaris')
  expect(notaDe(lib, base)).toBeNull()
})
