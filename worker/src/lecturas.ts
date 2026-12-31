// Lo que lees y escuchas en otras apps llega aquí por service binding (entrypoint "Avances"):
// Vellum (libros) y Vibes (audiolibros) mandan, por libro y día, cuánto llevas, en qué capítulo
// y en qué porcentaje vas. Veya lo pone en el libro que corresponde de tu lista y lo deja en
// Vital (src/vital.ts). El mismo libro leído y escuchado es uno solo: los minutos se suman.
// Un manga de Vellum es la serie completa (ref 'manga-berserk'): el tomo en el que vas llega como capítulo.
// Los podcasts de Vibes solo pasan a Vital: no entran a tu lista.
import { searchManga } from './catalog/catalog.service'
import { ContentStatus, ContentType } from './common/constants/content.constants'
import { findContent, nowIso, type Content } from './db'
import type { Env } from './env'
import { badRequest, notFound } from './http'
import { trackingService } from './tracking/tracking.service'
import { marcar, reintentarDias, sincronizarDia } from './vital'

export interface Avance {
  tipo?: 'book' | 'podcast' // sin tipo, libro (lo que manda Vellum)
  ref: string // id del libro en esa app
  titulo: string
  autor: string
  fecha: string // YYYY-MM-DD
  segundos: number // total leído ese día
  fraccion: number // 0 a 1
  capitulo: string
  terminado: boolean
  leido: number // ms de la última lectura
}

const APPS = new Set(['vellum', 'vibes'])
const FECHA = /^\d{4}-\d{2}-\d{2}$/

export function validarAvance(x: any): Avance | null {
  if (!x || typeof x.ref !== 'string' || !/^[\w-]{1,80}$/.test(x.ref)) return null
  if (typeof x.titulo !== 'string' || !x.titulo.trim() || typeof x.autor !== 'string' || typeof x.capitulo !== 'string') return null
  if (typeof x.fecha !== 'string' || !FECHA.test(x.fecha)) return null
  if (!(Number.isFinite(x.segundos) && x.segundos >= 0) || !(x.fraccion >= 0 && x.fraccion <= 1) || !Number.isFinite(x.leido)) return null
  return {
    tipo: x.tipo === 'podcast' ? 'podcast' : 'book',
    ref: x.ref,
    titulo: x.titulo.trim().slice(0, 300),
    autor: x.autor.trim().slice(0, 300),
    fecha: x.fecha,
    segundos: Math.min(86400, Math.round(x.segundos)),
    fraccion: x.fraccion,
    capitulo: x.capitulo.trim().slice(0, 200),
    terminado: x.terminado === true,
    leido: Math.round(x.leido),
  }
}

// --- Qué libro es ---

export const normalizar = (s: string) =>
  s
    .replace(/\([^)]*\)|\[[^\]]*\]/g, ' ') // "(Spanish Edition)"
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()

const palabras = (s: string) => normalizar(s).split(' ').filter((p) => p.length >= 3)
const autoresDe = (c: Content): string[] => {
  const a = c.metadata?.authors
  return Array.isArray(a) ? a.filter((x): x is string => typeof x === 'string') : []
}

/**
 * El libro de tu lista que es ese EPUB, solo cuando es seguro: mismo título, mismo autor y uno
 * solo. En cualquier otro caso `ligado` es null y tú eliges; `candidatos` van del más parecido al menos.
 */
export function emparejar(libro: { titulo: string; autor: string }, lista: Content[]): { ligado: Content | null; candidatos: Content[] } {
  const titulo = normalizar(libro.titulo)
  const suyas = palabras(libro.titulo)
  const autor = palabras(libro.autor)
  const conPuntos = lista.map((c) => {
    const t = normalizar(c.title)
    const otras = palabras(c.title)
    const mismoTitulo = !!t && t === titulo
    const mismoAutor = autoresDe(c).some((a) => palabras(a).some((p) => autor.includes(p)))
    const comunes = suyas.filter((p) => otras.includes(p)).length / Math.max(1, Math.min(suyas.length, otras.length))
    return { c, seguro: mismoTitulo && mismoAutor, puntos: (mismoTitulo ? 4 : comunes >= 0.5 ? 2 * comunes : 0) + (mismoAutor ? 1 : 0) }
  })
  const seguros = conPuntos.filter((x) => x.seguro)
  return {
    ligado: seguros.length === 1 ? seguros[0].c : null,
    candidatos: conPuntos.filter((x) => x.puntos > 0).sort((a, b) => b.puntos - a.puntos).slice(0, 5).map((x) => x.c),
  }
}

/** El libro que ya ligaste con ese mismo título y autor en otra app (o null): no se pregunta dos veces. */
async function ligadoEnOtraApp(db: D1Database, app: string, libro: { titulo: string; autor: string }): Promise<string | null> {
  const { results } = await db
    .prepare(`SELECT e.titulo, e.autor, e.content_id FROM enlaces e JOIN contents c ON c.id = e.content_id WHERE e.app <> ? AND e.estado = 'ligado' AND c.type = ?`)
    .bind(app, ContentType.BOOK)
    .all<{ titulo: string; autor: string; content_id: string }>()
  const autor = palabras(libro.autor)
  const iguales = results.filter((e) => normalizar(e.titulo) === normalizar(libro.titulo) && palabras(e.autor).some((p) => autor.includes(p)))
  const ids = new Set(iguales.map((e) => e.content_id))
  return ids.size === 1 ? [...ids][0] : null
}

async function misLibros(db: D1Database): Promise<Content[]> {
  return (await trackingService(db).list({ type: ContentType.BOOK })).map((r) => r.content)
}

// --- Recibir ---

type FilaAvance = { fecha: string; segundos: number; fraccion: number; capitulo: string; terminado: number; leido: number }

/**
 * Pone en tu lista la posición y el estado que dice esa lectura. Si ya ibas más adelante en otra
 * app (lo lees en Vellum y empiezas el audiolibro), la página se queda donde ibas.
 */
async function ponerEnLista(db: D1Database, app: string, contentId: string, a: { fraccion: number; terminado: boolean }): Promise<{ termino: boolean }> {
  const tracking = trackingService(db)
  const fila = await db.prepare('SELECT id FROM user_contents WHERE content_id = ?').bind(contentId).first<{ id: string }>()
  const row = fila ? await tracking.findOne(fila.id) : await tracking.create({ contentId, status: ContentStatus.VIENDO })
  // Ya lo habías terminado y lo estás releyendo: sigue terminado, no pierde su fecha.
  if (row.status === ContentStatus.TERMINADO) return { termino: false }
  if (a.terminado) {
    await tracking.update(row.id, { status: ContentStatus.TERMINADO })
    return { termino: true }
  }
  const { otra } = (await db
    .prepare(`SELECT MAX(a.fraccion) AS otra FROM avances a JOIN enlaces e ON e.app = a.app AND e.ref = a.ref WHERE e.estado = 'ligado' AND e.content_id = ? AND a.app <> ?`)
    .bind(contentId, app)
    .first<{ otra: number | null }>())!
  await tracking.update(row.id, {
    ...(row.status !== ContentStatus.VIENDO ? { status: ContentStatus.VIENDO } : {}),
    ...(row.totalPages && a.fraccion >= (otra ?? 0) ? { currentPage: Math.max(1, Math.round(a.fraccion * row.totalPages)) } : {}),
  })
  return { termino: false }
}

const guardarEnlace = (db: D1Database, app: string, a: Avance, e: { estado: string; content_id: string | null }) =>
  db
    .prepare('INSERT INTO enlaces (app, ref, titulo, autor, estado, content_id) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT DO NOTHING')
    .bind(app, a.ref, a.titulo, a.autor, e.estado, e.content_id)
    .run()

/** Un título que no está en ningún catálogo: se guarda con lo que dice la otra app. */
async function crearContenido(db: D1Database, app: string, ref: string, tipo: ContentType, x: { titulo: string; autor: string }): Promise<string> {
  const r = await db
    .prepare(
      `INSERT INTO contents (id, source, external_id, type, title, metadata, cached_at) VALUES (?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT (source, type, external_id) DO UPDATE SET cached_at = excluded.cached_at RETURNING id`,
    )
    .bind(crypto.randomUUID(), app, ref, tipo, x.titulo, JSON.stringify({ authors: x.autor ? [x.autor] : [] }), nowIso())
    .first<{ id: string }>()
  return r!.id
}

/** Otra app deja lo que llevas leído. Mandar lo mismo dos veces no cambia nada. */
export async function recibirAvances(env: Env, app: string, lista: unknown): Promise<{ porElegir: string[] }> {
  if (!APPS.has(app) || !Array.isArray(lista)) throw new Error('avances inválidos')
  const db = env.DB
  const avances = lista.map(validarAvance).filter((a): a is Avance => a !== null).sort((a, b) => a.leido - b.leido)
  const dias = new Map<string, [string, string]>()
  for (const a of avances) {
    let enlace = await db.prepare('SELECT estado, content_id FROM enlaces WHERE app = ? AND ref = ?').bind(app, a.ref).first<{ estado: string; content_id: string | null }>()
    if (!enlace && a.tipo === 'podcast') {
      // El id del programa es exacto: no hay nada que preguntar.
      enlace = { estado: 'ligado', content_id: await crearContenido(db, app, a.ref, ContentType.PODCAST, a) }
      await guardarEnlace(db, app, a, enlace)
    }
    if (!enlace) {
      const ligado = emparejar(a, await misLibros(db)).ligado?.id ?? (await ligadoEnOtraApp(db, app, a))
      enlace = { estado: ligado ? 'ligado' : 'por-elegir', content_id: ligado }
      await guardarEnlace(db, app, a, enlace)
    }
    const previo = await db.prepare('SELECT segundos, terminado, leido FROM avances WHERE app = ? AND ref = ? AND fecha = ?').bind(app, a.ref, a.fecha).first<{ segundos: number; terminado: number; leido: number }>()
    // Con la misma última lectura puede traer más tiempo: el de otro dispositivo que no tenía internet.
    if (previo && (previo.leido > a.leido || (previo.leido === a.leido && previo.segundos >= a.segundos))) continue
    const { ultimo } = (await db
      .prepare('SELECT MAX(leido) AS ultimo FROM avances WHERE (app = ?1 AND ref = ?2) OR (app, ref) IN (SELECT app, ref FROM enlaces WHERE content_id = ?3)')
      .bind(app, a.ref, enlace.content_id)
      .first<{ ultimo: number | null }>())!
    await db
      .prepare(
        `INSERT INTO avances (app, ref, fecha, segundos, fraccion, capitulo, terminado, leido) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT (app, ref, fecha) DO UPDATE SET segundos = excluded.segundos, fraccion = excluded.fraccion, capitulo = excluded.capitulo,
           terminado = MAX(terminado, excluded.terminado), leido = excluded.leido`,
      )
      .bind(app, a.ref, a.fecha, a.segundos, a.fraccion, a.capitulo, Number(a.terminado), a.leido)
      .run()
    if (enlace.estado !== 'ligado' || !enlace.content_id) continue
    // Una lectura vieja que llega tarde (otro dispositivo sin internet) suma su tiempo, pero no te regresa de página.
    if (a.tipo !== 'podcast' && a.leido > (ultimo ?? 0)) {
      const { termino } = await ponerEnLista(db, app, enlace.content_id, { fraccion: a.fraccion, terminado: a.terminado && !previo?.terminado })
      if (termino) await marcar(db, enlace.content_id, a.fecha, { terminado: true })
    }
    dias.set(`${enlace.content_id}|${a.fecha}`, [enlace.content_id, a.fecha])
  }
  for (const [contentId, fecha] of dias.values()) await sincronizarDia(env, contentId, fecha)
  await reintentarDias(env)
  const { results } = await db.prepare(`SELECT titulo FROM enlaces WHERE app = ? AND estado = 'por-elegir' ORDER BY titulo`).bind(app).all<{ titulo: string }>()
  return { porElegir: results.map((r) => r.titulo) }
}

// --- Elegir a mano ---

const esManga = (e: { app: string; ref: string }) => e.app === 'vellum' && e.ref.startsWith('manga-')

export interface PorElegir {
  app: string
  ref: string
  titulo: string
  autor: string
  minutos: number
  candidatos: Content[]
}

export async function porElegir(db: D1Database): Promise<PorElegir[]> {
  const { results } = await db
    .prepare(
      `SELECT e.app, e.ref, e.titulo, e.autor, COALESCE(SUM(a.segundos), 0) AS segundos, MAX(a.leido) AS leido
       FROM enlaces e LEFT JOIN avances a ON a.app = e.app AND a.ref = e.ref
       WHERE e.estado = 'por-elegir' GROUP BY e.app, e.ref ORDER BY leido DESC`,
    )
    .all<{ app: string; ref: string; titulo: string; autor: string; segundos: number }>()
  if (!results.length) return []
  const libros = await misLibros(db)
  return Promise.all(results.map(async ({ segundos, ...e }) => {
    const mios = emparejar(e, libros).candidatos
    // Un manga casi nunca está ya en tu lista: se propone la serie de AniList para que sea un solo toque.
    const otros = esManga(e) ? (await searchManga(db, e.titulo, 4)).filter((c) => !mios.some((m) => m.id === c.id)) : []
    return { ...e, minutos: Math.round(segundos / 60), candidatos: [...mios, ...otros] }
  }))
}

export type Eleccion = { contentId: string } | { accion: 'nuevo' | 'ignorar' | 'soltar' }

/** Dice qué libro es (y le pasa todo lo leído hasta hoy), que no se lleve aquí, o que no era ese. */
export async function elegir(env: Env, app: string, ref: string, eleccion: Eleccion): Promise<{ contentId: string | null }> {
  const db = env.DB
  const enlace = await db.prepare('SELECT titulo, autor, content_id FROM enlaces WHERE app = ? AND ref = ?').bind(app, ref).first<{ titulo: string; autor: string; content_id: string | null }>()
  if (!enlace) throw notFound('Ese libro no está esperando')
  let contentId: string | null = null
  if ('contentId' in eleccion) {
    const content = await findContent(db, eleccion.contentId)
    if (!content) throw notFound('Contenido no encontrado')
    if (content.type !== ContentType.BOOK) throw badRequest('Eso no es un libro')
    contentId = content.id
  } else if (eleccion.accion === 'nuevo') {
    contentId = await crearContenido(db, app, ref, ContentType.BOOK, enlace)
  }
  const estado = contentId ? 'ligado' : 'accion' in eleccion && eleccion.accion === 'ignorar' ? 'ignorado' : 'por-elegir'
  await db.prepare('UPDATE enlaces SET estado = ?, content_id = ? WHERE app = ? AND ref = ?').bind(estado, contentId, app, ref).run()

  const { results } = await db.prepare('SELECT * FROM avances WHERE app = ? AND ref = ? ORDER BY leido').bind(app, ref).all<FilaAvance>()
  if (contentId && results.length) {
    const ultima = results[results.length - 1]
    const { termino } = await ponerEnLista(db, app, contentId, { fraccion: ultima.fraccion, terminado: !!ultima.terminado })
    if (termino) await marcar(db, contentId, ultima.fecha, { terminado: true })
  }
  // El libro que estaba ligado antes pierde esos minutos en Vital, y el nuevo los gana.
  for (const anterior of new Set([enlace.content_id, contentId])) if (anterior) for (const r of results) await sincronizarDia(env, anterior, r.fecha)
  return { contentId }
}
