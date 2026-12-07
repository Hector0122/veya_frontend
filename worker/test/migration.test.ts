// scripts/pg-to-d1.ts contra un pg_dump real (test/fixtures/railway-dump.sql,
// generado con las 5 migraciones de Prisma en un Postgres local desechable y
// datos de prueba con tabs, saltos, comillas, arrays raros y dos usuarios).
import { readFileSync } from 'node:fs'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { convert, decodeCopyField, parsePgArray, pgTimestampToIso } from '../scripts/pg-to-d1'
import { createHarness, mockFetch } from './fakes'

const dump = readFileSync(new URL('./fixtures/railway-dump.sql', import.meta.url).pathname, 'utf-8')
afterEach(() => vi.unstubAllGlobals())

describe('pg-to-d1', () => {
  it('pide --email si hay más de un usuario', () => {
    expect(() => convert(dump)).toThrow(/elige uno con --email/)
    expect(() => convert(dump, 'nadie@example.com')).toThrow(/No hay ningún usuario/)
  })

  it('pasa solo los datos de esa persona y todos los contents', () => {
    expect(convert(dump, 'yo@example.com').counts).toEqual({ contents: 5, user_contents: 2, book_suggestions: 1, recommendation_log: 1 })
  })

  it('el SQL entra a D1 y el Worker lo sirve con los mismos UUID', async () => {
    const h = createHarness()
    h.sqlite.exec(convert(dump, 'yo@example.com').sql)
    mockFetch(() => undefined) // fuentes caídas: /catalog/:id devuelve lo cacheado

    const list = (await h.call('GET', '/tracking')).body
    expect(list).toHaveLength(1)
    expect(list[0]).toMatchObject({
      id: 'bbbbbbbb-0000-4000-8000-000000000001',
      contentId: 'aaaaaaaa-0000-4000-8000-000000000001',
      status: 'viendo',
      isFavorite: true,
      rating: 5,
      currentSeason: 3,
      currentEpisode: 7,
      currentPage: null,
      addedAt: '2026-09-01T14:00:00.000Z',
      updatedAt: '2026-11-21T03:15:00.500Z',
      finishedAt: null,
      notes: "notas con 'comillas' y\nsalto",
      content: {
        title: 'Game of Thrones',
        overview: 'Línea 1\nLínea 2\tcon tab y \\ barra',
        genres: ['Drama', 'Ciencia ficción y fantasía'],
        releaseDate: '2011-04-17T00:00:00.000Z',
        metadata: { status: 'Ended', voteAverage: 8.4 },
        cachedAt: '2026-11-01T18:30:15.123Z',
      },
    })

    const books = (await h.call('GET', '/tracking?type=book')).body
    expect(books.map((b: any) => [b.id, b.currentPage, b.totalPages, b.finishedAt])).toEqual([
      ['bbbbbbbb-0000-4000-8000-000000000002', 600, 600, '2026-10-01T14:00:00.000Z'],
    ])

    const anime = (await h.call('GET', '/catalog/aaaaaaaa-0000-4000-8000-000000000003')).body
    expect(anime).toMatchObject({ originalTitle: 'デスノート', overview: 'It\'s "quoted"', genres: ['Mystery', 'Psychological, Dark', 'Say "hi"'] })
    expect((await h.call('GET', '/catalog/aaaaaaaa-0000-4000-8000-000000000002')).body).toMatchObject({ genres: [], metadata: null, releaseDate: null })

    const suggestion = h.sqlite.prepare('SELECT * FROM book_suggestions').all()
    expect(suggestion).toEqual([
      expect.objectContaining({ id: 'cccccccc-0000-4000-8000-000000000001', status: 'dismissed', based_on: '["Dark","Game of Thrones"]', created_at: '2026-11-30T16:00:00.000Z' }),
    ])
  })
})

describe('helpers', () => {
  it('decodeCopyField', () => {
    expect(decodeCopyField('\\N')).toBeNull()
    expect(decodeCopyField('a\\tb\\nc\\\\d\\101')).toBe('a\tb\nc\\dA')
  })

  it('parsePgArray', () => {
    expect(parsePgArray(null)).toEqual([])
    expect(parsePgArray('{}')).toEqual([])
    expect(parsePgArray('{a,NULL,"b, c","d \\"e\\"",""}')).toEqual(['a', 'b, c', 'd "e"', ''])
  })

  it('pgTimestampToIso', () => {
    expect(pgTimestampToIso('2026-11-02 18:00:00+00')).toBe('2026-11-02T18:00:00.000Z')
    expect(pgTimestampToIso('2026-11-02 18:00:00.123456+05:30')).toBe('2026-11-02T12:30:00.123Z')
    expect(() => pgTimestampToIso('ayer')).toThrow()
  })
})
