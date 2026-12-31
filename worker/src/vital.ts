// Veya → Vital: lo que lees y ves aparece solo en tu día. Va por service binding al buzón de
// Vital (vital_frontend, cloud-worker/src/buzon.ts): no pasa por internet ni necesita llaves.
//
// Hay UN registro por título y día (ref = contenido + fecha), venga de donde venga: los minutos
// que midieron Vellum y Vibes, la página o el episodio que guardaste aquí y "terminado" van al mismo. Por
// eso nada se cuenta dos veces. Si Vital no contesta, el día queda pendiente y se reintenta.
import { ContentStatus, ContentType } from './common/constants/content.constants'
import { findContent, type UserContent } from './db'
import type { Env } from './env'

export interface Contenido {
  duracionMin?: number
  nota?: string
}

export interface AvisoVital extends Contenido {
  app: 'veya'
  ref: string
  actividad: string
  fecha: string
  titulo: string
}

/** Lo que expone el buzón de Vital (entrypoint "Buzon" de vital-cloud). */
export interface BuzonVital {
  dejar(aviso: AvisoVital): Promise<{ ok: true; id: string; nuevo: boolean; quedo?: Contenido; yaContado?: true } | { ok: false; motivo: string }>
  actualizar(aviso: AvisoVital, antes: Contenido): Promise<'actualizado' | 'igual' | 'editado' | 'no-esta' | 'aviso-invalido'>
  quitar(app: string, ref: string, antes?: Contenido): Promise<boolean>
}

/** [temporada, episodio], o [0, página] en un libro. */
export type Punto = [number, number]

/** Fecha de hoy en Tijuana (el Worker corre en UTC: de noche ya sería mañana). */
export const hoyEn = (ahora = new Date(), zona = 'America/Tijuana'): string =>
  new Intl.DateTimeFormat('en-CA', { timeZone: zona, year: 'numeric', month: '2-digit', day: '2-digit' }).format(ahora)

interface Dia {
  desde: Punto | null
  hasta: Punto | null
  terminado: boolean
  minutos: number
  capitulo: string
  fraccion: number | null
  /** De dónde salieron los minutos: Vibes es audiolibro; lo demás, leído. */
  apps?: string[]
}

const avanzo = (d: Dia) => !!d.hasta && d.hasta[1] > 0 && (!d.desde || d.hasta[0] > d.desde[0] || (d.hasta[0] === d.desde[0] && d.hasta[1] > d.desde[1]))

/** La nota como él la diría, o null si ese día no hay nada que anotar. */
export function notaDe(content: { type: string; title: string }, d: Dia): string | null {
  const t = content.title.slice(0, 180)
  if (content.type === ContentType.BOOK) {
    if (d.terminado) return `Terminé ${t}`
    if (d.minutos >= 1) {
      const oido = d.apps?.includes('vibes')
      const leido = !oido || d.apps!.some((a) => a !== 'vibes') || avanzo(d)
      const verbo = !oido ? 'Leí' : leido ? 'Leí y escuché' : 'Escuché'
      const donde = [d.capitulo && `«${d.capitulo.slice(0, 80)}»`, d.fraccion !== null && `${Math.round(d.fraccion * 100)}%`].filter(Boolean)
      return donde.length ? `${verbo} ${t}, voy en ${donde.join(', ')}` : `${verbo} ${t}`
    }
    if (!avanzo(d)) return null
    return d.desde?.[1] ? `Leí ${t}, de la página ${d.desde[1]} a la ${d.hasta![1]}` : `Leí ${t}, voy en la página ${d.hasta![1]}`
  }
  if (content.type === ContentType.PODCAST) {
    if (d.minutos < 1) return null
    return d.capitulo ? `Escuché ${t}, «${d.capitulo.slice(0, 80)}»` : `Escuché ${t}`
  }
  if (avanzo(d)) {
    const [temp, ep] = d.hasta!
    const punto = (te: number, e: number) => (te ? `T${te} E${e}` : `E${e}`)
    const fin = d.terminado ? 'Terminé' : 'Vi'
    if (!d.desde) return `${fin} ${t}, ${punto(temp, ep)}`
    if (d.desde[0] !== temp) return `${fin} ${t}, hasta ${punto(temp, ep)}`
    return ep === d.desde[1] + 1 ? `${fin} ${t}, ${punto(temp, ep)}` : `${fin} ${t}, ${punto(temp, d.desde[1] + 1)} a E${ep}`
  }
  if (!d.terminado) return null
  return content.type === ContentType.MOVIE ? `Vi ${t}` : `Terminé de ver ${t}`
}

/** Cómo se llama en Vital; lo demás es de "Películas / series". */
const ACTIVIDADES: Record<string, string> = { [ContentType.BOOK]: 'Libros', [ContentType.PODCAST]: 'Podcast' }

type FilaDia = { desde: string | null; hasta: string | null; terminado: number; enviado: string | null; suelto: number }
const filaDe = (db: D1Database, contentId: string, fecha: string) =>
  db.prepare('SELECT desde, hasta, terminado, enviado, suelto FROM vital_dias WHERE content_id = ? AND fecha = ?').bind(contentId, fecha).first<FilaDia>()

/** Lo que Vital debería tener de ese título ese día; null = nada. */
async function avisoDe(db: D1Database, contentId: string, fecha: string, fila: FilaDia | null): Promise<AvisoVital | null> {
  const content = await findContent(db, contentId)
  if (!content) return null
  const { results } = await db
    .prepare(
      `SELECT a.app, a.segundos, a.fraccion, a.capitulo FROM avances a JOIN enlaces e ON e.app = a.app AND e.ref = a.ref
       WHERE e.estado = 'ligado' AND e.content_id = ? AND a.fecha = ? ORDER BY a.leido DESC`,
    )
    .bind(contentId, fecha)
    .all<{ app: string; segundos: number; fraccion: number; capitulo: string }>()
  const minutos = Math.min(1440, Math.round(results.reduce((s, r) => s + r.segundos, 0) / 60))
  const nota = notaDe(content, {
    desde: fila?.desde ? JSON.parse(fila.desde) : null,
    hasta: fila?.hasta ? JSON.parse(fila.hasta) : null,
    terminado: !!fila?.terminado,
    minutos,
    capitulo: results[0]?.capitulo ?? '',
    fraccion: results[0]?.fraccion ?? null,
    apps: results.filter((r) => r.segundos >= 30).map((r) => r.app),
  })
  if (!nota) return null
  return {
    app: 'veya',
    ref: `${contentId}-${fecha}`,
    actividad: ACTIVIDADES[content.type] ?? 'Películas',
    fecha,
    titulo: content.title,
    nota,
    ...(minutos >= 1 ? { duracionMin: minutos } : {}),
  }
}

const contenido = (a: Contenido): Contenido => ({ ...(a.duracionMin ? { duracionMin: a.duracionMin } : {}), ...(a.nota ? { nota: a.nota } : {}) })
const iguales = (a: Contenido, b: Contenido) => a.duracionMin === b.duracionMin && a.nota === b.nota

/** Deja en Vital ese título y ese día como están ahora. Llamarla de más no hace nada. */
export async function sincronizarDia(env: Env, contentId: string, fecha: string): Promise<void> {
  const db = env.DB
  const fila = await filaDe(db, contentId, fecha)
  if (fila?.suelto) return
  const aviso = await avisoDe(db, contentId, fecha, fila)
  let enviado: Contenido | null = fila?.enviado ? JSON.parse(fila.enviado) : null
  let suelto = false
  let pendiente = false
  if (aviso ? enviado && iguales(enviado, contenido(aviso)) : !enviado) {
    if (fila) await db.prepare('UPDATE vital_dias SET pendiente = 0 WHERE content_id = ? AND fecha = ?').bind(contentId, fecha).run()
    return
  }
  try {
    if (!env.VITAL) throw new Error('sin binding VITAL')
    const actualizar = async (a: AvisoVital, antes: Contenido) => {
      const r = await env.VITAL!.actualizar(a, antes)
      if (r === 'actualizado' || r === 'igual') enviado = contenido(a)
      else {
        // Lo editaste o lo borraste allá: se queda como lo dejaste. Salvo que otro aviso
        // de Veya se haya adelantado justo ahora: entonces se reintenta desde ese.
        const otro = (await filaDe(db, contentId, fecha))?.enviado ?? null
        if (otro && otro !== (fila?.enviado ?? null)) {
          enviado = JSON.parse(otro)
          pendiente = true
        } else suelto = true
      }
    }
    if (!aviso) {
      await env.VITAL.quitar('veya', `${contentId}-${fecha}`, enviado!)
      enviado = null
    } else if (enviado) await actualizar(aviso, enviado)
    else {
      const r = await env.VITAL.dejar(aviso)
      // Vital lo rechazó (p. ej. no tiene esa actividad): reintentar no lo arregla.
      if (!r.ok) console.error('vital: rechazó el aviso', r.motivo)
      else if (r.nuevo) enviado = contenido(aviso)
      // Ya estaba (se perdió una respuesta): se pone al día desde como quedó allá.
      else if (r.quedo) await actualizar(aviso, r.quedo)
    }
  } catch (e) {
    console.error('vital: no contestó', String(e).slice(0, 100))
    pendiente = true
  }
  await db
    .prepare(
      `INSERT INTO vital_dias (content_id, fecha, enviado, pendiente, suelto) VALUES (?, ?, ?, ?, ?)
       ON CONFLICT (content_id, fecha) DO UPDATE SET enviado = excluded.enviado, pendiente = excluded.pendiente, suelto = excluded.suelto`,
    )
    .bind(contentId, fecha, enviado ? JSON.stringify(enviado) : null, Number(pendiente), Number(suelto))
    .run()
}

/** Reintenta lo que Vital no recibió (unos pocos a la vez). */
export async function reintentarDias(env: Env, max = 20): Promise<void> {
  if (!env.VITAL) return
  const { results } = await env.DB.prepare('SELECT content_id, fecha FROM vital_dias WHERE pendiente = 1 ORDER BY fecha LIMIT ?')
    .bind(max)
    .all<{ content_id: string; fecha: string }>()
  for (const r of results) await sincronizarDia(env, r.content_id, r.fecha)
}

/** Guarda lo marcado ese día. Queda pendiente hasta que `sincronizarDia` lo deje en Vital. */
export async function marcar(db: D1Database, contentId: string, fecha: string, m: { desde?: Punto | null; hasta?: Punto | null; terminado?: boolean }): Promise<void> {
  const antes = await filaDe(db, contentId, fecha)
  // `desde` es de antes del primer cambio del día: los siguientes no lo mueven.
  const desde = m.hasta === null ? null : antes?.hasta ? antes.desde : m.desde ? JSON.stringify(m.desde) : null
  const hasta = m.hasta === undefined ? (antes?.hasta ?? null) : m.hasta && JSON.stringify(m.hasta)
  await db
    .prepare(
      `INSERT INTO vital_dias (content_id, fecha, desde, hasta, terminado, pendiente) VALUES (?, ?, ?, ?, ?, 1)
       ON CONFLICT (content_id, fecha) DO UPDATE SET desde = excluded.desde, hasta = excluded.hasta, terminado = excluded.terminado, pendiente = 1`,
    )
    .bind(contentId, fecha, hasta ? desde : null, hasta, Number(m.terminado ?? !!antes?.terminado))
    .run()
}

const puntoDe = (r: UserContent): Punto | null =>
  r.content.type === ContentType.BOOK
    ? r.currentPage === null ? null : [0, r.currentPage]
    : r.currentEpisode === null && r.currentSeason === null ? null : [r.currentSeason ?? 0, r.currentEpisode ?? 0]

/**
 * Lo que cambiaste a mano en Veya (PATCH /tracking/:id). Devuelve la fecha a sincronizar, o
 * null si el cambio no es algo que hiciste hoy (calificar, favorito, total de páginas…).
 */
export async function marcarCambio(db: D1Database, antes: UserContent, ahora: UserContent, dto: Record<string, unknown>, fecha = hoyEn()): Promise<string | null> {
  const fin = ContentStatus.TERMINADO as string
  const movio = dto.currentPage != null || dto.currentSeason != null || dto.currentEpisode != null
  const [a, b] = [puntoDe(antes), puntoDe(ahora)]
  const punto = movio && b && JSON.stringify(a) !== JSON.stringify(b) ? { desde: a, hasta: b } : {}
  const termino = antes.status !== fin && ahora.status === fin
  const retomo = antes.status === fin && ahora.status !== fin
  if (!('hasta' in punto) && !termino && !retomo) return null
  if (retomo && !('hasta' in punto) && !(await filaDe(db, ahora.contentId, fecha))) return null
  await marcar(db, ahora.contentId, fecha, { ...punto, ...(termino ? { terminado: true } : retomo ? { terminado: false } : {}) })
  return fecha
}
