import { mdiBookmarkPlusOutline, mdiBookOpenVariant, mdiClose } from '@mdi/js'
import { Icon } from '../Icon'
import { enlace } from '../router'
import type { BookSuggestion } from '../types/books'
import { formatAuthors, formatGenres } from '../utils/format'

/** Libro sugerido: portada, autor, la razón (o en qué se basa) y acciones. */
export function BookSuggestionCard({ suggestion, onSave, onDismiss }: { suggestion: BookSuggestion; onSave: () => void; onDismiss: () => void }) {
  const { content } = suggestion
  const authors = formatAuthors(content.metadata)
  // La razón solo existe cuando la escribió la IA; sin IA se explica con lo
  // que ya viste o leíste, y en populares no hay nada que explicar.
  const why =
    suggestion.reason ??
    (suggestion.basedOn.length > 0
      ? `Porque te gustó ${suggestion.basedOn.join(' y ')}`
      : suggestion.source === 'trending'
        ? 'Popular esta semana'
        : formatGenres(content.genres))

  return (
    <div className="card libro-sugerido">
      <a className="poster" {...enlace({ p: 'detalle', id: content.id })} aria-label={content.title}>
        {content.posterUrl ? (
          <img src={content.posterUrl} alt="" loading="lazy" />
        ) : (
          <span className="poster-vacio">
            <Icon path={mdiBookOpenVariant} size={28} />
          </span>
        )}
      </a>
      <div className="libro-acciones">
        <button type="button" aria-label="No me interesa" title="No me interesa" onClick={onDismiss}>
          <Icon path={mdiClose} size={18} />
        </button>
        <button type="button" className="acento" aria-label="Agregar a Quiero leer" title="Agregar a Quiero leer" onClick={onSave}>
          <Icon path={mdiBookmarkPlusOutline} size={18} />
        </button>
      </div>
      <span className="card-titulo">{content.title}</span>
      {authors ? <span className="card-sub">{authors}</span> : null}
      {why ? <span className="card-porque">{why}</span> : null}
    </div>
  )
}
