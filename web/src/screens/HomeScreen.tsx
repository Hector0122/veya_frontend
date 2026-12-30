import { mdiMagnify } from '@mdi/js'
import { useMemo } from 'react'
import { BookRecommendationsSection } from '../components/BookRecommendationsSection'
import { ContentRow } from '../components/ContentRow'
import { ElegirLibro } from '../components/ElegirLibro'
import { HomeHero } from '../components/HomeHero'
import { useMyBooks } from '../hooks/queries/useBooks'
import { useMyList } from '../hooks/queries/useMyList'
import { useRecommendations } from '../hooks/queries/useRecommendations'
import { Icon } from '../Icon'
import { enlace } from '../router'
import type { UserContent } from '../types/tracking'
import { progressLabel, readingPercent } from '../utils/format'

export function HomeScreen() {
  const myList = useMyList()
  const myBooks = useMyBooks()
  const recommendations = useRecommendations()

  // Lo que está en curso, series y libros juntos, lo último tocado primero.
  const inProgress = useMemo(
    () =>
      [...(myList.data ?? []), ...(myBooks.data ?? [])]
        .filter((row) => row.status === 'viendo')
        .sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime()),
    [myList.data, myBooks.data],
  )
  const rowsByContent = useMemo(() => new Map(inProgress.map((row) => [row.content.id, row])), [inProgress])

  // El hero es lo más reciente que tenga imagen; sin imagen queda pobre.
  const current = inProgress.find((row) => row.content.backdropUrl || row.content.posterUrl) ?? inProgress[0]
  const continuing = inProgress.filter((row) => row !== current)
  const forYou = recommendations.data ?? []
  // Sin nada en curso, el hero muestra la mejor recomendación (y sale de "Para ti").
  const heroPick = current ? null : forYou[0]

  const percentOf = (row: UserContent | undefined) => (row && row.content.type === 'book' ? readingPercent(row) : null)

  return (
    <main className="pantalla">
      <header className="inicio-cabecera">
        <div className="solo-movil">
          <span className="wordmark">VEYA</span>
          <span className="wordmark-raya" />
        </div>
        <a className="buscador-falso" {...enlace({ p: 'buscar' })} aria-label="Buscar películas, series, anime o libros">
          <Icon path={mdiMagnify} />
          <span className="solo-escritorio">Buscar películas, series, anime o libros</span>
        </a>
      </header>

      <ElegirLibro />

      {current ? (
        <HomeHero
          content={current.content}
          eyebrow={current.content.type === 'book' ? 'Continuar leyendo' : 'Continuar viendo'}
          detail={progressLabel(current)}
          progress={percentOf(current)}
          actionLabel="Continuar"
        />
      ) : heroPick ? (
        <HomeHero content={heroPick} eyebrow="Para ti" actionLabel="Ver detalle" />
      ) : null}

      {continuing.length > 0 ? (
        <ContentRow
          title="Continuar"
          items={continuing.map((row) => row.content)}
          getSubtitle={(content) => {
            const row = rowsByContent.get(content.id)
            return row ? progressLabel(row) : null
          }}
          getProgress={(content) => percentOf(rowsByContent.get(content.id))}
        />
      ) : null}

      <ContentRow
        title="Para ti"
        items={heroPick ? forYou.slice(1) : forYou}
        emptyLabel="Calificá o marcá favoritos para recibir recomendaciones."
        isLoading={recommendations.isLoading}
      />

      <BookRecommendationsSection />
    </main>
  )
}
