import type { Content } from '../types/content'
import { enlace } from '../router'

interface ContentCardProps {
  content: Content
  badge?: string
  /** Línea bajo el título (p. ej. el autor de un libro). */
  subtitle?: string | null
  /** Avance de 0 a 100: barra al pie del póster. */
  progress?: number | null
}

/** Póster + título. Es un enlace a la ficha: se abre con clic, Enter o en otra pestaña. */
export function ContentCard({ content, badge, subtitle, progress }: ContentCardProps) {
  return (
    <a className="card" {...enlace({ p: 'detalle', id: content.id })}>
      <div className="poster">
        {content.posterUrl ? (
          <img src={content.posterUrl} alt="" loading="lazy" />
        ) : (
          <span className="poster-vacio">{content.title}</span>
        )}
        {progress != null ? (
          <div className="poster-progreso">
            <div style={{ width: `${progress}%` }} />
          </div>
        ) : null}
        {badge ? <span className="poster-badge">{badge}</span> : null}
      </div>
      <span className="card-titulo">{content.title}</span>
      {subtitle ? <span className="card-sub">{subtitle}</span> : null}
    </a>
  )
}
