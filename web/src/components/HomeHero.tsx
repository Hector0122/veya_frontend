import { mdiBookOpenPageVariantOutline, mdiMovieOpenOutline, mdiPlay } from '@mdi/js'
import { Icon } from '../Icon'
import { enlace } from '../router'
import type { Content } from '../types/content'
import { formatContentType, formatGenres, formatYear } from '../utils/format'

interface HomeHeroProps {
  content: Content
  /** "Continuar viendo", "Continuar leyendo" o "Para ti". */
  eyebrow: string
  /** Avance (p. ej. "T2 · E5"); si falta, tipo, año y géneros. */
  detail?: string | null
  /** 0–100, solo cuando se conoce el total (libros). */
  progress?: number | null
  actionLabel: string
}

/** Pieza principal de Inicio: lo último en curso o, si no hay, la mejor recomendación. */
export function HomeHero({ content, eyebrow, detail, progress, actionLabel }: HomeHeroProps) {
  const image = content.backdropUrl ?? content.posterUrl
  const meta = detail ?? [formatContentType(content.type), formatYear(content.releaseDate), formatGenres(content.genres, 2)].filter(Boolean).join(' · ')
  return (
    <a
      className="hero"
      {...enlace({ p: 'detalle', id: content.id })}
    >
      {image ? (
        // Sin backdrop, el póster vertical estirado se ve pixelado: mejor difuminado.
        <img className={`hero-fondo${content.backdropUrl ? '' : ' difuminado'}`} src={image} alt="" />
      ) : (
        <div className="hero-fondo hero-sin-imagen">
          <Icon path={content.type === 'book' ? mdiBookOpenPageVariantOutline : mdiMovieOpenOutline} size={96} />
        </div>
      )}
      <div className="hero-sombra" />
      <div className="hero-cuerpo">
        {!content.backdropUrl && content.posterUrl ? <img className="hero-poster" src={content.posterUrl} alt="" /> : null}
        <span className="eyebrow">{eyebrow}</span>
        <h2 className="hero-titulo">{content.title}</h2>
        {meta ? <span className="hero-meta">{meta}</span> : null}
        {progress != null ? (
          <div className="barra">
            <div style={{ width: `${progress}%` }} />
          </div>
        ) : null}
        <span className="boton primario hero-accion">
          <Icon path={mdiPlay} size={18} />
          {actionLabel}
        </span>
      </div>
    </a>
  )
}
