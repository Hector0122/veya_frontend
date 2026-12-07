// Dobles de prueba: un D1 sobre node:sqlite que corre las migraciones reales
// (como vibes) y un fetch falso para TMDB/AniList/Open Library/Groq/Gemini.
// Solo implementa lo que usa el Worker.
import { DatabaseSync, type SQLInputValue } from 'node:sqlite'
import { readdirSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { vi } from 'vitest'
import worker from '../src/index'
import type { Env } from '../src/env'

class FakeStatement {
  args: SQLInputValue[] = []
  constructor(private db: DatabaseSync, private sql: string) {}
  bind(...args: unknown[]) {
    this.args = args as SQLInputValue[]
    return this
  }
  async first<T>(): Promise<T | null> {
    return (this.db.prepare(this.sql).get(...this.args) as T | undefined) ?? null
  }
  async all<T>(): Promise<{ results: T[] }> {
    return { results: this.db.prepare(this.sql).all(...this.args) as T[] }
  }
  async run() {
    const r = this.db.prepare(this.sql).run(...this.args)
    return { meta: { changes: Number(r.changes) } }
  }
}

export function createFakeD1() {
  const db = new DatabaseSync(':memory:')
  db.exec('PRAGMA foreign_keys = ON')
  const dir = fileURLToPath(new URL('../migrations/', import.meta.url).href)
  for (const f of readdirSync(dir).filter((f) => f.endsWith('.sql')).sort()) db.exec(readFileSync(dir + f, 'utf-8'))
  const d1 = {
    prepare: (sql: string) => new FakeStatement(db, sql),
    async batch(stmts: FakeStatement[]) {
      db.exec('BEGIN')
      try {
        const out = []
        for (const s of stmts) out.push(await s.all())
        db.exec('COMMIT')
        return out
      } catch (e) {
        db.exec('ROLLBACK')
        throw e
      }
    },
  }
  return { d1: d1 as unknown as D1Database, sqlite: db }
}

/** Responde a cada fetch con lo que devuelva `handler` (JSON), o 404 si devuelve undefined. */
export type FetchHandler = (url: URL, body: any) => unknown
export function mockFetch(handler: FetchHandler) {
  const spy = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input))
    const body = typeof init?.body === 'string' ? JSON.parse(init.body) : undefined
    const out = handler(url, body)
    return out === undefined ? new Response('no', { status: 404 }) : Response.json(out)
  })
  vi.stubGlobal('fetch', spy)
  return spy
}

export const TOKEN = 'test-token-0123456789'

export function createHarness(env: Partial<Env> = {}) {
  const { d1, sqlite } = createFakeD1()
  const ASSETS = { fetch: async () => new Response('pwa') } as unknown as Fetcher
  const fullEnv: Env = { DB: d1, ASSETS, SYNC_TOKEN: TOKEN, TMDB_API_KEY: 'tmdb-key', ...env }
  const call = async (method: string, path: string, body?: unknown, token: string | null = TOKEN) => {
    const headers: Record<string, string> = {}
    if (token !== null) headers.authorization = `Bearer ${token}`
    if (body !== undefined) headers['content-type'] = 'application/json'
    const res = await worker.fetch(
      new Request(`https://veya.test/api${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) }),
      fullEnv,
    )
    return { status: res.status, body: (await res.json()) as any }
  }

  let n = 0
  /** Inserta un contenido directo en D1 y devuelve su id. */
  const seedContent = (c: { type?: string; source?: string; title?: string; genres?: string[]; metadata?: unknown; externalId?: string } = {}) => {
    const id = crypto.randomUUID()
    sqlite
      .prepare(
        `INSERT INTO contents (id, source, external_id, type, title, genres, metadata, cached_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        id,
        c.source ?? (c.type === 'book' ? 'openlibrary' : c.type === 'anime' ? 'anilist' : 'tmdb'),
        c.externalId ?? `ext-${++n}`,
        c.type ?? 'movie',
        c.title ?? `Contenido ${n}`,
        JSON.stringify(c.genres ?? []),
        c.metadata === undefined ? null : JSON.stringify(c.metadata),
        new Date().toISOString(),
      )
    return id
  }

  return { env: fullEnv, call, sqlite, seedContent }
}

/** Llaves de los tipos del frontend (src/types/*.ts), sin `userId`. */
export const CONTENT_KEYS = ['id', 'source', 'externalId', 'type', 'title', 'originalTitle', 'posterUrl', 'backdropUrl', 'overview', 'genres', 'releaseDate', 'metadata', 'cachedAt'].sort()
export const USER_CONTENT_KEYS = ['id', 'contentId', 'status', 'isFavorite', 'rating', 'currentSeason', 'currentEpisode', 'currentPage', 'totalPages', 'addedAt', 'updatedAt', 'finishedAt', 'notes', 'content'].sort()
export const SUGGESTION_KEYS = ['id', 'contentId', 'status', 'source', 'synopsis', 'reason', 'basedOn', 'createdAt', 'expiresAt', 'content'].sort()
