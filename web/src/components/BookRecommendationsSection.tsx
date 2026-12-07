import { mdiBookCheckOutline, mdiRefresh } from '@mdi/js'
import { useBookRecommendations, useBookSuggestionMutations } from '../hooks/queries/useBooks'
import { Icon } from '../Icon'
import { navigate } from '../router'
import { BookSuggestionCard } from './BookSuggestionCard'
import { SectionTitle } from './ContentRow'

/** "Libros para ti" en Inicio: sugerencias con su razón, separadas de lo audiovisual. */
export function BookRecommendationsSection() {
  const { data, isLoading } = useBookRecommendations()
  const { save, dismiss, refresh } = useBookSuggestionMutations()
  const suggestions = data ?? []
  const isGenerating = (isLoading && suggestions.length === 0) || refresh.isPending

  return (
    <section className="seccion">
      <SectionTitle
        title="Libros para ti"
        action={
          <button
            type="button"
            className="icono-boton acento"
            onClick={() => refresh.mutate()}
            disabled={refresh.isPending}
            aria-label="Pedir otras recomendaciones de libros"
            title="Pedir otras"
          >
            <Icon path={mdiRefresh} />
          </button>
        }
      />
      {isGenerating ? (
        <div className="generando">
          <div className="cargando" />
          <p className="pista">Buscando libros para ti…</p>
        </div>
      ) : suggestions.length === 0 ? (
        <div className="generando">
          <p className="pista">Ya revisaste todas. Pedí otras o marcá libros que leíste para afinar las recomendaciones.</p>
          <button type="button" className="boton" onClick={() => refresh.mutate()}>
            Pedir otras
          </button>
        </div>
      ) : (
        <div className="fila">
          {suggestions.map((item) => (
            <BookSuggestionCard key={item.id} suggestion={item} onSave={() => save.mutate(item.id)} onDismiss={() => dismiss.mutate(item.id)} />
          ))}
        </div>
      )}
      <button type="button" className="enlace-tenue" onClick={() => navigate({ p: 'buscar', libros: true })}>
        <Icon path={mdiBookCheckOutline} size={18} />
        Marcar libros que ya leí
      </button>
    </section>
  )
}
