import { mdiBookOpenPageVariantOutline, mdiKeyRemove, mdiMovieOpenOutline } from '@mdi/js'
import { useMemo, useState } from 'react'
import { useMyBooks } from '../hooks/queries/useBooks'
import { useMyList } from '../hooks/queries/useMyList'
import { Icon } from '../Icon'
import { olvidarLlave } from '../llave'
import { colors } from '../theme/colors'
import { BOOK_STATUS_LABELS, CONTENT_STATUS_LABELS, type ContentStatus, type UserContent } from '../types/tracking'

const STATUS_ORDER: ContentStatus[] = ['viendo', 'pendiente', 'terminado', 'abandonado']

interface Summary {
  total: number
  byStatus: Record<ContentStatus, number>
  favorites: number
  averageRating: number | null
}

function summarize(rows: UserContent[]): Summary {
  const byStatus = { pendiente: 0, viendo: 0, terminado: 0, abandonado: 0 }
  let ratingSum = 0
  let rated = 0
  for (const row of rows) {
    byStatus[row.status] += 1
    if (row.rating) {
      ratingSum += row.rating
      rated += 1
    }
  }
  return { total: rows.length, byStatus, favorites: rows.filter((r) => r.isFavorite).length, averageRating: rated > 0 ? ratingSum / rated : null }
}

const stars = (avg: number | null) => (avg ? `★ ${avg.toFixed(1)}` : '—')

export function ProfileScreen() {
  const audiovisual = useMyList()
  const books = useMyBooks()
  const [confirmar, setConfirmar] = useState(false)

  const watched = useMemo(() => summarize(audiovisual.data ?? []), [audiovisual.data])
  const read = useMemo(() => summarize(books.data ?? []), [books.data])
  // Páginas recorridas: las de los libros leídos y lo avanzado en los demás.
  const pagesRead = useMemo(
    () => (books.data ?? []).reduce((sum, row) => sum + (row.status === 'terminado' ? (row.totalPages ?? row.currentPage ?? 0) : (row.currentPage ?? 0)), 0),
    [books.data],
  )

  return (
    <main className="pantalla">
      <h1>Perfil</h1>
      <div className="perfil-tarjetas">
        <StatsCard
          icon={mdiMovieOpenOutline}
          title="Películas y series"
          summary={watched}
          labels={CONTENT_STATUS_LABELS}
          extra={[
            { label: 'Favoritos', value: String(watched.favorites) },
            { label: 'Calificación media', value: stars(watched.averageRating) },
          ]}
        />
        <StatsCard
          icon={mdiBookOpenPageVariantOutline}
          title="Libros"
          summary={read}
          labels={BOOK_STATUS_LABELS}
          extra={[
            { label: 'Páginas leídas', value: pagesRead > 0 ? pagesRead.toLocaleString('es') : '—' },
            { label: 'Calificación media', value: stars(read.averageRating) },
          ]}
        />
      </div>

      <div className="tarjeta llave-tarjeta">
        <div>
          <strong>Llave personal</strong>
          <p className="pista">Guardada solo en este dispositivo. Al olvidarla se borra también la lista guardada aquí.</p>
        </div>
        {/* Dos pasos en vez de confirm(): los diálogos del navegador bloquean la página. */}
        <button type="button" className={`boton peligro${confirmar ? ' lleno' : ''}`} onClick={() => (confirmar ? olvidarLlave() : setConfirmar(true))}>
          <Icon path={mdiKeyRemove} size={18} />
          {confirmar ? 'Sí, olvidarla' : 'Olvidar llave'}
        </button>
      </div>
      <p className="version">Veya {import.meta.env.VITE_APP_VERSION}</p>
    </main>
  )
}

function StatsCard({
  icon,
  title,
  summary,
  labels,
  extra,
}: {
  icon: string
  title: string
  summary: Summary
  labels: Record<ContentStatus, string>
  extra: { label: string; value: string }[]
}) {
  return (
    <section className="tarjeta">
      <div className="stats-cabecera">
        <Icon path={icon} />
        <h2>{title}</h2>
        <span className="stats-total">{summary.total}</span>
      </div>
      {/* Reparto por estado: una barra apilada y su leyenda. */}
      {summary.total > 0 ? (
        <div className="stats-barra">
          {STATUS_ORDER.map((status) =>
            summary.byStatus[status] > 0 ? <div key={status} style={{ flex: summary.byStatus[status], background: colors.status[status] }} /> : null,
          )}
        </div>
      ) : null}
      <ul className="leyenda">
        {STATUS_ORDER.map((status) => (
          <li key={status}>
            <span className="punto" style={{ background: colors.status[status] }} />
            <span>{labels[status]}</span>
            <strong>{summary.byStatus[status]}</strong>
          </li>
        ))}
      </ul>
      <div className="stats-extra">
        {extra.map((item) => (
          <div key={item.label}>
            <strong>{item.value}</strong>
            <span>{item.label}</span>
          </div>
        ))}
      </div>
    </section>
  )
}
