import { mdiBookOpenPageVariantOutline, mdiChevronLeft, mdiMovieOpenOutline } from '@mdi/js'
import { useMemo, useState } from 'react'
import { ContentCard } from '../components/ContentCard'
import { ContentRow } from '../components/ContentRow'
import { ElegirLibro } from '../components/ElegirLibro'
import { useMyBooks } from '../hooks/queries/useBooks'
import { useMyList } from '../hooks/queries/useMyList'
import { Icon } from '../Icon'
import type { Content } from '../types/content'
import { BOOK_STATUS_LABELS, CONTENT_STATUS_LABELS, type ContentStatus, type UserContent } from '../types/tracking'
import { formatAuthors, progressLabel, readingPercent } from '../utils/format'

type ListKind = 'audiovisual' | 'books'

const KINDS: { kind: ListKind; label: string }[] = [
  { kind: 'audiovisual', label: 'Películas y series' },
  { kind: 'books', label: 'Libros' },
]

/** Lo que está en curso primero: es lo que se busca al abrir la lista. */
const SECTION_ORDER: ContentStatus[] = ['viendo', 'pendiente', 'terminado', 'abandonado']
/** Cuántas tarjetas entran en la fila antes de pedir "Ver todo". */
const ROW_LIMIT = 12

const EMPTY_TEXT: Record<ListKind, string> = {
  audiovisual: 'Todavía no agregaste nada. Buscá una película o serie y elegí un estado.',
  books: 'Todavía no agregaste libros. Buscalos desde Inicio o guardá una recomendación.',
}

export function MyListScreen() {
  const [kind, setKind] = useState<ListKind>('audiovisual')
  // Estado abierto en grilla completa ("Ver todo"); null = vista por secciones.
  const [expanded, setExpanded] = useState<ContentStatus | null>(null)

  const audiovisual = useMyList()
  const books = useMyBooks()
  const query = kind === 'books' ? books : audiovisual
  const labels = kind === 'books' ? BOOK_STATUS_LABELS : CONTENT_STATUS_LABELS

  const byStatus = useMemo(() => {
    const groups = new Map<ContentStatus, UserContent[]>()
    for (const row of query.data ?? []) groups.set(row.status, [...(groups.get(row.status) ?? []), row])
    return groups
  }, [query.data])
  const rowsByContent = useMemo(() => new Map((query.data ?? []).map((row) => [row.content.id, row])), [query.data])

  // Qué dice cada tarjeta según el estado: avance si está en curso,
  // calificación si ya se terminó, autor en libros.
  const cardInfo = (content: Content) => {
    const row = rowsByContent.get(content.id)
    if (!row) return {}
    const inProgress = row.status === 'viendo'
    const isBook = row.content.type === 'book'
    return {
      subtitle: inProgress ? (progressLabel(row) ?? (isBook ? formatAuthors(content.metadata) : null)) : isBook ? formatAuthors(content.metadata) : null,
      progress: inProgress && isBook ? readingPercent(row) : null,
      badge: !inProgress && row.rating ? `★ ${row.rating}` : undefined,
    }
  }

  const sections = SECTION_ORDER.filter((status) => (byStatus.get(status) ?? []).length > 0)

  return (
    <main className="pantalla">
      <h1>Mi lista</h1>
      <div className="segmentado" role="tablist">
        {KINDS.map((k) => (
          <button
            key={k.kind}
            type="button"
            role="tab"
            aria-selected={kind === k.kind}
            className={kind === k.kind ? 'activo' : ''}
            onClick={() => {
              setKind(k.kind)
              setExpanded(null)
            }}
          >
            {k.label}
          </button>
        ))}
      </div>

      {kind === 'books' ? <ElegirLibro /> : null}

      {query.isLoading && !query.data ? (
        <div className="cargando" aria-label="Cargando" />
      ) : expanded ? (
        <>
          <button type="button" className="grilla-volver" onClick={() => setExpanded(null)}>
            <Icon path={mdiChevronLeft} />
            {labels[expanded]} · {(byStatus.get(expanded) ?? []).length}
          </button>
          <div className="grilla">
            {(byStatus.get(expanded) ?? []).map((row) => (
              <ContentCard key={row.id} content={row.content} {...cardInfo(row.content)} />
            ))}
          </div>
        </>
      ) : sections.length === 0 ? (
        <div className="vacio">
          <Icon path={kind === 'books' ? mdiBookOpenPageVariantOutline : mdiMovieOpenOutline} size={48} />
          <p>{EMPTY_TEXT[kind]}</p>
        </div>
      ) : (
        sections.map((status) => {
          const rows = byStatus.get(status) ?? []
          return (
            <ContentRow
              key={status}
              title={`${labels[status]} · ${rows.length}`}
              items={rows.slice(0, ROW_LIMIT).map((row) => row.content)}
              getSubtitle={(content) => cardInfo(content).subtitle}
              getProgress={(content) => cardInfo(content).progress}
              getBadge={(content) => cardInfo(content).badge}
              action={
                rows.length > 3 ? (
                  <button type="button" className="enlace" onClick={() => setExpanded(status)}>
                    Ver todo
                  </button>
                ) : undefined
              }
            />
          )
        })
      )}
    </main>
  )
}
