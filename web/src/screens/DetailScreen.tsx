import { mdiArrowLeft, mdiHeart, mdiHeartOutline, mdiImageOffOutline, mdiMinus, mdiPlus, mdiTrashCanOutline } from '@mdi/js'
import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import { StarRating } from '../components/StarRating'
import { useMyBooks } from '../hooks/queries/useBooks'
import { useElegir } from '../hooks/queries/useEnlaces'
import { useContentDetail } from '../hooks/queries/useContentDetail'
import { useMyList } from '../hooks/queries/useMyList'
import { useTrackingMutations } from '../hooks/queries/useTrackingMutations'
import { useFavorite } from '../hooks/useFavorite'
import { Icon } from '../Icon'
import { back } from '../router'
import { Toast } from '../toast'
import { BOOK_STATUSES, BOOK_STATUS_LABELS, CONTENT_STATUSES, CONTENT_STATUS_LABELS, type ContentStatus, type UserContent } from '../types/tracking'
import { formatAuthors, formatContentType, formatGenres, formatYear, readingPercent } from '../utils/format'

export function DetailScreen({ contentId }: { contentId: string }) {
  const { data: content, isLoading, isError } = useContentDetail(contentId)
  const myList = useMyList()
  // Los libros viven en su propia lista (GET /tracking?type=book).
  const myBooks = useMyBooks()
  const { addToList, updateTracking, removeFromList } = useTrackingMutations()
  const { isFavorite, toggleFavorite } = useFavorite()
  const elegir = useElegir()

  const isBook = content?.type === 'book'
  const trackingEntry = useMemo(
    () => (isBook ? myBooks.data : myList.data)?.find((row) => row.contentId === contentId),
    [isBook, myBooks.data, myList.data, contentId],
  )
  const isSeries = content?.type === 'series' || content?.type === 'anime'

  const volver = (
    <button type="button" className="icono-boton detalle-volver" onClick={back} aria-label="Volver">
      <Icon path={mdiArrowLeft} />
    </button>
  )

  if (!content) {
    return (
      <main className="pantalla detalle">
        {volver}
        {isLoading ? <div className="cargando" aria-label="Cargando" /> : <p className="vacio">{isError ? 'No se pudo cargar este título.' : null}</p>}
      </main>
    )
  }

  const changeStatus = (status: ContentStatus) => {
    if (trackingEntry) {
      if (trackingEntry.status !== status) updateTracking.mutate({ id: trackingEntry.id, input: { status } })
    } else {
      addToList.mutate({ contentId: content.id, status })
    }
  }

  const setRating = (rating: number) => {
    if (trackingEntry) {
      updateTracking.mutate({ id: trackingEntry.id, input: { rating } })
    } else if (isBook) {
      // Calificar un libro sin estado es marcarlo como leído: un solo request.
      addToList.mutate({ contentId: content.id, rating })
    } else {
      addToList.mutate({ contentId: content.id }, { onSuccess: (created) => updateTracking.mutate({ id: created.id, input: { rating } }) })
    }
  }

  // Un libro fuera de la lista no tiene favorito: el corazón aparece al agregarlo.
  const showFavorite = !isBook || Boolean(trackingEntry)
  const onToggleFavorite = () => {
    if (isBook && trackingEntry) updateTracking.mutate({ id: trackingEntry.id, input: { isFavorite: !trackingEntry.isFavorite } })
    else toggleFavorite(content)
  }
  const favorite = isBook ? Boolean(trackingEntry?.isFavorite) : isFavorite(content.id)

  const authors = isBook ? formatAuthors(content.metadata, 3) : null
  const genres = formatGenres(content.genres, 4)
  const statuses = isBook ? BOOK_STATUSES : CONTENT_STATUSES
  const labels = isBook ? BOOK_STATUS_LABELS : CONTENT_STATUS_LABELS
  // Sin backdrop (libros, algunos animes) se usa el póster difuminado.
  const backdrop = content.backdropUrl ?? content.posterUrl

  return (
    <main className="detalle">
      <div className="detalle-fondo">
        {backdrop ? <img className={content.backdropUrl ? '' : 'difuminado'} src={backdrop} alt="" /> : null}
      </div>
      {volver}

      <div className="detalle-cuerpo">
        <header className="detalle-cabecera">
          <div className="detalle-poster">{content.posterUrl ? <img src={content.posterUrl} alt="" /> : <Icon path={mdiImageOffOutline} size={28} />}</div>
          <div>
            <h1>{content.title}</h1>
            <p className="detalle-meta">
              {formatContentType(content.type)} · {formatYear(content.releaseDate)}
              {authors ? ` · ${authors}` : ''}
            </p>
            {genres ? <p className="detalle-generos">{genres}</p> : null}
          </div>
        </header>

        <div className="detalle-columnas">
          <section className="tarjeta">
            <span className="etiqueta">{isBook ? 'Tu lectura' : 'Tu lista'}</span>
            <div className="estados" role="radiogroup" aria-label="Estado">
              {statuses.map((status) => {
                const selected = trackingEntry?.status === status
                return (
                  <button
                    key={status}
                    type="button"
                    role="radio"
                    aria-checked={selected}
                    className={selected ? 'activo' : ''}
                    style={selected ? { color: `var(--status-${status})`, borderColor: `var(--status-${status})` } : undefined}
                    onClick={() => changeStatus(status)}
                  >
                    {labels[status]}
                  </button>
                )
              })}
            </div>
            {!trackingEntry ? <p className="pista">Elegí un estado para agregarlo a tu lista.</p> : null}

            <hr />
            <div className="calificacion">
              <div>
                <span className="etiqueta">Tu calificación</span>
                <StarRating value={trackingEntry?.rating ?? null} onChange={setRating} />
              </div>
              {showFavorite ? (
                <button
                  type="button"
                  className={`favorito${favorite ? ' activo' : ''}`}
                  onClick={onToggleFavorite}
                  aria-pressed={favorite}
                  aria-label="Favorito"
                >
                  <Icon path={favorite ? mdiHeart : mdiHeartOutline} />
                </button>
              ) : null}
            </div>

            {trackingEntry && isBook && (trackingEntry.status === 'viendo' || trackingEntry.status === 'abandonado') ? (
              <>
                <hr />
                {/* La key reinicia los campos cuando el servidor devuelve otro avance. */}
                <BookProgress
                  key={`${trackingEntry.currentPage}/${trackingEntry.totalPages}`}
                  entry={trackingEntry}
                  onSave={(input) => updateTracking.mutate({ id: trackingEntry.id, input })}
                />
              </>
            ) : null}

            {trackingEntry?.lectura ? (
              <>
                <hr />
                <span className="etiqueta">{trackingEntry.lectura.app === 'vibes' ? 'En Vibes' : 'En Vellum'}</span>
                <p className="lectura">
                  {[trackingEntry.lectura.capitulo, `${Math.round(trackingEntry.lectura.fraccion * 100)}%`].filter(Boolean).join(' · ')}
                </p>
                <button type="button" className="enlace" disabled={elegir.isPending} onClick={() => elegir.mutate({ libro: trackingEntry.lectura!, eleccion: { accion: 'soltar' } })}>
                  «{trackingEntry.lectura.titulo}» no es este libro
                </button>
              </>
            ) : null}

            {trackingEntry && isSeries ? (
              <>
                <hr />
                <SeriesProgress
                  key={`${trackingEntry.currentSeason}/${trackingEntry.currentEpisode}`}
                  entry={trackingEntry}
                  onSave={(input) => updateTracking.mutate({ id: trackingEntry.id, input })}
                />
              </>
            ) : null}
          </section>

          <div>
            {content.overview ? <Overview text={content.overview} /> : null}
            {trackingEntry ? (
              <button type="button" className="enlace-tenue" onClick={() => removeFromList.mutate(trackingEntry.id)}>
                <Icon path={mdiTrashCanOutline} size={18} />
                Quitar de mi lista
              </button>
            ) : null}
          </div>
        </div>
      </div>
    </main>
  )
}

function Overview({ text }: { text: string }) {
  const [expanded, setExpanded] = useState(false)
  const [truncated, setTruncated] = useState(false)
  const ref = useRef<HTMLParagraphElement>(null)
  useLayoutEffect(() => {
    if (!expanded && ref.current) setTruncated(ref.current.scrollHeight > ref.current.clientHeight + 1)
  }, [text, expanded])

  return (
    <section className="seccion-texto">
      <h2>Sinopsis</h2>
      <p ref={ref} className={`sinopsis${expanded ? '' : ' recortada'}`}>
        {text}
      </p>
      {truncated || expanded ? (
        <button type="button" className="enlace" onClick={() => setExpanded((v) => !v)}>
          {expanded ? 'Ver menos' : 'Ver más'}
        </button>
      ) : null}
    </section>
  )
}

/** Temporada y episodio: se guardan con un botón para no mandar un request por cada toque. */
function SeriesProgress({ entry, onSave }: { entry: UserContent; onSave: (input: { currentSeason: number; currentEpisode: number }) => void }) {
  const [season, setSeason] = useState(entry.currentSeason ?? 0)
  const [episode, setEpisode] = useState(entry.currentEpisode ?? 0)
  const dirty = season !== (entry.currentSeason ?? 0) || episode !== (entry.currentEpisode ?? 0)

  return (
    <>
      <span className="etiqueta">Progreso</span>
      <div className="progreso-fila">
        <Stepper label="Temporada" value={season} onChange={setSeason} />
        <Stepper label="Episodio" value={episode} onChange={setEpisode} />
      </div>
      {dirty ? (
        <button type="button" className="boton primario ancho" onClick={() => onSave({ currentSeason: season, currentEpisode: episode })}>
          Guardar progreso
        </button>
      ) : null}
    </>
  )
}

function Stepper({ label, value, onChange }: { label: string; value: number; onChange: (v: number) => void }) {
  return (
    <div className="stepper-campo">
      <span className="pista">{label}</span>
      <div className="stepper">
        <button type="button" onClick={() => onChange(Math.max(0, value - 1))} aria-label={`${label} menos`}>
          <Icon path={mdiMinus} size={18} />
        </button>
        <output aria-label={label}>{value}</output>
        <button type="button" onClick={() => onChange(value + 1)} aria-label={`${label} más`}>
          <Icon path={mdiPlus} size={18} />
        </button>
      </div>
    </div>
  )
}

/** Avance de lectura: página actual y total (cada edición tiene distinto número de páginas). */
function BookProgress({ entry, onSave }: { entry: UserContent; onSave: (input: { currentPage?: number; totalPages?: number }) => void }) {
  const [page, setPage] = useState(entry.currentPage?.toString() ?? '')
  const [total, setTotal] = useState(entry.totalPages?.toString() ?? '')
  const percent = readingPercent(entry)

  const parsedPage = page.trim() === '' ? undefined : Number(page)
  const parsedTotal = total.trim() === '' ? undefined : Number(total)
  const dirty = (parsedPage ?? null) !== entry.currentPage || (parsedTotal ?? null) !== entry.totalPages

  const save = () => {
    if (
      (parsedPage !== undefined && !(Number.isInteger(parsedPage) && parsedPage >= 0)) ||
      (parsedTotal !== undefined && !(Number.isInteger(parsedTotal) && parsedTotal >= 1))
    ) {
      Toast.show({ type: 'error', text1: 'Escribí números enteros' })
      return
    }
    if (parsedPage !== undefined && parsedTotal !== undefined && parsedPage > parsedTotal) {
      Toast.show({ type: 'error', text1: `La página no puede pasar de ${parsedTotal}` })
      return
    }
    onSave({ currentPage: parsedPage, totalPages: parsedTotal })
  }

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault()
        if (dirty) save()
      }}
    >
      <div className="progreso-cabecera">
        <span className="etiqueta">Progreso</span>
        {percent !== null ? <span className="porcentaje">{percent}%</span> : null}
      </div>
      {percent !== null ? (
        <div className="barra">
          <div style={{ width: `${percent}%` }} />
        </div>
      ) : null}
      <div className="paginas">
        <label>
          <span className="pista">Página</span>
          <input inputMode="numeric" value={page} onChange={(e) => setPage(e.target.value)} placeholder="0" />
        </label>
        <span className="pista">de</span>
        <label>
          <span className="visualmente-oculto">Total de páginas</span>
          <input inputMode="numeric" value={total} onChange={(e) => setTotal(e.target.value)} placeholder="?" aria-label="Total de páginas" />
        </label>
      </div>
      {dirty ? (
        <button type="submit" className="boton primario ancho">
          Guardar progreso
        </button>
      ) : null}
    </form>
  )
}
