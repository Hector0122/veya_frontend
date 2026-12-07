import { mdiArrowLeft, mdiBookSearchOutline, mdiCloseCircle, mdiMagnify, mdiMagnifyClose, mdiMovieSearchOutline } from '@mdi/js'
import { useMemo, useState } from 'react'
import { ContentCard } from '../components/ContentCard'
import { useBookSearch, useMyBooks } from '../hooks/queries/useBooks'
import { useMyList } from '../hooks/queries/useMyList'
import { useSearch } from '../hooks/queries/useSearch'
import { useDebouncedValue } from '../hooks/useDebouncedValue'
import { Icon } from '../Icon'
import { back, navigate } from '../router'
import type { Content } from '../types/content'
import { BOOK_STATUS_LABELS, CONTENT_STATUS_LABELS, type ContentStatus } from '../types/tracking'
import { formatAuthors, formatContentType, formatYear } from '../utils/format'

const MODES = [
  { books: false, label: 'Películas y series', placeholder: 'Película, serie o anime…', hint: 'Buscá por título para agregarlo a tu lista.' },
  {
    books: true,
    label: 'Libros',
    placeholder: 'Título o autor…',
    hint: 'Buscá libros por título o autor. Marcar los que leíste mejora tus recomendaciones.',
  },
]

export function SearchScreen({ books: booksMode }: { books: boolean }) {
  const [query, setQuery] = useState('')
  const debouncedQuery = useDebouncedValue(query)

  // Los libros se buscan aparte (Open Library) para no mezclarlos con TMDB/AniList.
  const audiovisual = useSearch(booksMode ? '' : debouncedQuery)
  const books = useBookSearch(booksMode ? debouncedQuery : '')
  const { data, isFetching } = booksMode ? books : audiovisual
  const current = MODES[booksMode ? 1 : 0]

  // Qué de los resultados ya está en la lista, para marcarlo.
  const myList = useMyList()
  const myBooks = useMyBooks()
  const statusById = useMemo(
    () => new Map<string, ContentStatus>([...(myList.data ?? []), ...(myBooks.data ?? [])].map((row) => [row.contentId, row.status])),
    [myList.data, myBooks.data],
  )

  const badgeFor = (item: Content) => {
    const status = statusById.get(item.id)
    if (status) return `✓ ${(item.type === 'book' ? BOOK_STATUS_LABELS : CONTENT_STATUS_LABELS)[status]}`
    // En libros el badge diría siempre "Libro"; el autor ya va debajo.
    return item.type === 'book' ? undefined : formatContentType(item.type)
  }

  const hasQuery = debouncedQuery.trim().length > 0
  const results = data ?? []

  return (
    <main className="pantalla">
      <div className="buscar-fila">
        <button type="button" className="icono-boton" onClick={back} aria-label="Volver">
          <Icon path={mdiArrowLeft} />
        </button>
        <label className="buscar-input">
          <Icon path={mdiMagnify} size={18} />
          <input
            type="search"
            placeholder={current.placeholder}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            autoFocus
            autoCapitalize="none"
            enterKeyHint="search"
            aria-label={current.placeholder}
          />
          {query ? (
            <button type="button" className="icono-boton chico" onClick={() => setQuery('')} aria-label="Borrar">
              <Icon path={mdiCloseCircle} size={18} />
            </button>
          ) : null}
        </label>
      </div>

      <div className="segmentado" role="tablist">
        {MODES.map((m) => (
          <button
            key={m.label}
            type="button"
            role="tab"
            aria-selected={booksMode === m.books}
            className={booksMode === m.books ? 'activo' : ''}
            onClick={() => navigate({ p: 'buscar', libros: m.books }, { replace: true })}
          >
            {m.label}
          </button>
        ))}
      </div>

      {isFetching && results.length === 0 ? (
        <div className="cargando" aria-label="Buscando" />
      ) : !hasQuery ? (
        <div className="vacio">
          <Icon path={booksMode ? mdiBookSearchOutline : mdiMovieSearchOutline} size={48} />
          <p>{current.hint}</p>
        </div>
      ) : results.length === 0 ? (
        <div className="vacio">
          <Icon path={mdiMagnifyClose} size={48} />
          <p>Sin resultados para “{debouncedQuery}”.</p>
        </div>
      ) : (
        <div className="grilla">
          {results.map((item) => (
            <ContentCard
              key={item.id}
              content={item}
              badge={badgeFor(item)}
              subtitle={item.type === 'book' ? formatAuthors(item.metadata) : item.releaseDate ? formatYear(item.releaseDate) : undefined}
            />
          ))}
        </div>
      )}
    </main>
  )
}
