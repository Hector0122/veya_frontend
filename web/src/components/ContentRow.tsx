import type { ReactNode } from 'react'
import type { Content } from '../types/content'
import { ContentCard } from './ContentCard'

interface ContentRowProps {
  title: string
  items: Content[]
  emptyLabel?: string
  /** True mientras la query no resolvió ni una vez: distinto de "cargó y está vacía". */
  isLoading?: boolean
  getSubtitle?: (content: Content) => string | null | undefined
  getProgress?: (content: Content) => number | null | undefined
  getBadge?: (content: Content) => string | undefined
  /** Algo a la derecha del título, p. ej. "Ver todo". */
  action?: ReactNode
}

/** Sección de pósters: fila con scroll horizontal en el celular, más ancha en la laptop. */
export function ContentRow({ title, items, emptyLabel, isLoading, getSubtitle, getProgress, getBadge, action }: ContentRowProps) {
  if (items.length === 0 && !emptyLabel && !isLoading) return null
  return (
    <section className="seccion">
      <SectionTitle title={title} action={action} />
      {isLoading && items.length === 0 ? (
        <div className="cargando" aria-label="Cargando" />
      ) : items.length === 0 ? (
        <p className="vacio-linea">{emptyLabel}</p>
      ) : (
        <div className="fila">
          {items.map((item) => (
            <ContentCard key={item.id} content={item} subtitle={getSubtitle?.(item)} progress={getProgress?.(item)} badge={getBadge?.(item)} />
          ))}
        </div>
      )}
    </section>
  )
}

export function SectionTitle({ title, action }: { title: string; action?: ReactNode }) {
  return (
    <div className="seccion-titulo">
      <span className="marca" />
      <h2>{title}</h2>
      {action}
    </div>
  )
}
