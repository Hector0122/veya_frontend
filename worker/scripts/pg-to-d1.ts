// Convierte un `pg_dump` (formato plano, el de siempre) del Postgres de
// Railway en SQL para D1:
//
//   node scripts/pg-to-d1.ts veya-respaldo.sql [--email tu@correo] > veya-d1.sql
//   npx wrangler d1 execute veya --remote --file veya-d1.sql
//
// - Conserva los UUID de `contents` (y de los registros), así la caché del
//   cliente y los ids siguen sirviendo.
// - Solo pasa los datos de una persona (`--email`, o la única que haya).
// - Arrays de Postgres y JSONB -> texto JSON; fechas -> ISO 8601 en UTC.
// No se conecta a ninguna base: solo lee el archivo del dump.
import { readFileSync } from 'node:fs'

type Field = string | null
export interface Table {
  columns: string[]
  rows: Field[][]
}

/** Lee los bloques `COPY public.<tabla> (...) FROM stdin;` del dump. */
export function parseDump(dump: string): Map<string, Table> {
  const tables = new Map<string, Table>()
  const lines = dump.split('\n')
  for (let i = 0; i < lines.length; i++) {
    const m = /^COPY (?:"?public"?\.)?"?(\w+)"? \((.+)\) FROM stdin;$/.exec(lines[i])
    if (!m) continue
    const columns = m[2].split(', ').map((c) => c.replace(/"/g, ''))
    const rows: Field[][] = []
    for (i++; lines[i] !== '\\.'; i++) {
      if (i >= lines.length) throw new Error(`COPY de ${m[1]} sin terminar`)
      rows.push(lines[i].split('\t').map(decodeCopyField))
    }
    tables.set(m[1], { columns, rows })
  }
  return tables
}

const ESCAPES: Record<string, string> = { b: '\b', f: '\f', n: '\n', r: '\r', t: '\t', v: '\v' }

/** Formato texto de COPY: `\N` es NULL y el resto usa escapes con barra. */
export function decodeCopyField(field: string): Field {
  if (field === '\\N') return null
  return field.replace(/\\(x[0-9a-fA-F]{1,2}|[0-7]{1,3}|.)/g, (_, e: string) =>
    e[0] === 'x' ? String.fromCharCode(parseInt(e.slice(1), 16))
    : /^[0-7]/.test(e) ? String.fromCharCode(parseInt(e, 8))
    : (ESCAPES[e] ?? e),
  )
}

/** Literal de array de Postgres (`{a,"b, c",NULL}`) -> string[] (sin NULL). */
export function parsePgArray(literal: Field): string[] {
  if (literal === null) return []
  const body = literal.slice(1, -1)
  const out: string[] = []
  let i = 0
  while (i < body.length) {
    if (body[i] === '"') {
      let s = ''
      for (i++; body[i] !== '"'; i++) s += body[i] === '\\' ? body[++i] : body[i]
      out.push(s)
      i += 2 // comilla de cierre y coma
    } else {
      const end = body.indexOf(',', i) === -1 ? body.length : body.indexOf(',', i)
      const s = body.slice(i, end)
      if (s !== 'NULL') out.push(s)
      i = end + 1
    }
  }
  return out
}

/** timestamptz de pg_dump (`2026-11-02 18:00:00.123456+00`) -> ISO con ms en UTC. */
export function pgTimestampToIso(ts: Field): string | null {
  if (ts === null) return null
  const m = /^(\d{4}-\d\d-\d\d)[ T](\d\d:\d\d:\d\d)(?:\.(\d+))?([+-]\d\d)(?::?(\d\d))?(?::?\d\d)?$/.exec(ts)
  if (!m) throw new Error(`Fecha con formato inesperado: ${ts}`)
  const ms = (m[3] ?? '').padEnd(3, '0').slice(0, 3)
  return new Date(`${m[1]}T${m[2]}.${ms}${m[4]}:${m[5] ?? '00'}`).toISOString()
}

const pgDateToIso = (d: Field) => (d === null ? null : `${d}T00:00:00.000Z`)
const toInt = (v: Field) => (v === null ? null : Number(v))
const toBool = (v: Field) => (v === 't' ? 1 : 0)
const sqlLiteral = (v: string | number | null) => (v === null ? 'NULL' : typeof v === 'number' ? String(v) : `'${v.replace(/'/g, "''")}'`)

function rowsOf(tables: Map<string, Table>, name: string): Record<string, Field>[] {
  const t = tables.get(name)
  if (!t) throw new Error(`El dump no trae datos de la tabla ${name} (¿es un pg_dump en formato plano?)`)
  return t.rows.map((r) => Object.fromEntries(t.columns.map((c, i) => [c, r[i]])))
}

function insert(table: string, row: Record<string, string | number | null>): string {
  const cols = Object.keys(row)
  return `INSERT INTO ${table} (${cols.join(', ')}) VALUES (${cols.map((c) => sqlLiteral(row[c])).join(', ')});`
}

export function convert(dump: string, email?: string): { sql: string; counts: Record<string, number>; user: string } {
  const tables = parseDump(dump)
  const users = rowsOf(tables, 'users')
  const user = email ? users.find((u) => u.email === email) : users.length === 1 ? users[0] : undefined
  if (!user) {
    throw new Error(
      email ? `No hay ningún usuario con el correo ${email}` : `Hay ${users.length} usuarios: elige uno con --email (${users.map((u) => u.email).join(', ')})`,
    )
  }
  const mine = (r: Record<string, Field>) => r.user_id === user.id

  // Todos los contents: son caché del catálogo, sin datos personales, y así
  // ningún id que el cliente tenga guardado queda colgando.
  const contents = rowsOf(tables, 'contents').map((r) =>
    insert('contents', {
      id: r.id,
      source: r.source,
      external_id: r.external_id,
      type: r.type,
      title: r.title,
      original_title: r.original_title,
      poster_url: r.poster_url,
      backdrop_url: r.backdrop_url,
      overview: r.overview,
      genres: JSON.stringify(parsePgArray(r.genres)),
      release_date: pgDateToIso(r.release_date),
      metadata: r.metadata,
      cached_at: pgTimestampToIso(r.cached_at),
    }),
  )
  const userContents = rowsOf(tables, 'user_contents').filter(mine).map((r) =>
    insert('user_contents', {
      id: r.id,
      content_id: r.content_id,
      status: r.status,
      is_favorite: toBool(r.is_favorite),
      rating: toInt(r.rating),
      current_season: toInt(r.current_season),
      current_episode: toInt(r.current_episode),
      current_page: toInt(r.current_page),
      total_pages: toInt(r.total_pages),
      added_at: pgTimestampToIso(r.added_at),
      updated_at: pgTimestampToIso(r.updated_at),
      finished_at: pgTimestampToIso(r.finished_at),
      notes: r.notes,
    }),
  )
  const suggestions = rowsOf(tables, 'book_suggestions').filter(mine).map((r) =>
    insert('book_suggestions', {
      id: r.id,
      content_id: r.content_id,
      status: r.status,
      source: r.source,
      synopsis: r.synopsis,
      reason: r.reason,
      based_on: JSON.stringify(parsePgArray(r.based_on)),
      created_at: pgTimestampToIso(r.created_at),
      expires_at: pgTimestampToIso(r.expires_at),
    }),
  )
  const log = rowsOf(tables, 'recommendation_log').filter(mine).map((r) =>
    insert('recommendation_log', { id: r.id, content_id: r.content_id, recommended_at: pgTimestampToIso(r.recommended_at) }),
  )

  const sql = [
    `-- Generado por scripts/pg-to-d1.ts para ${user.email}. Correr sobre una D1 recién migrada.`,
    ...contents,
    ...userContents,
    ...suggestions,
    ...log,
    '',
  ].join('\n')
  return {
    sql,
    user: user.email!,
    counts: { contents: contents.length, user_contents: userContents.length, book_suggestions: suggestions.length, recommendation_log: log.length },
  }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const [file, ...rest] = process.argv.slice(2)
  if (!file) {
    console.error('Uso: node scripts/pg-to-d1.ts <dump.sql> [--email tu@correo] > veya-d1.sql')
    process.exit(1)
  }
  const emailIndex = rest.indexOf('--email')
  const { sql, counts, user } = convert(readFileSync(file, 'utf-8'), emailIndex >= 0 ? rest[emailIndex + 1] : undefined)
  process.stdout.write(sql)
  // stderr, para no mezclarlo con el SQL
  console.error(`Datos de ${user}:`, counts)
}
