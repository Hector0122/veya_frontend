import { mdiBookOpenVariant, mdiMagnify } from '@mdi/js'
import { useState } from 'react'
import { useBookSearch } from '../hooks/queries/useBooks'
import { useElegir, usePorElegir } from '../hooks/queries/useEnlaces'
import { useDebouncedValue } from '../hooks/useDebouncedValue'
import { Icon } from '../Icon'
import type { Eleccion, PorElegir } from '../services/enlaces.service'
import type { Content } from '../types/content'
import { formatAuthors } from '../utils/format'

/** Lo que leíste en Vellum o escuchaste en Vibes y Veya no supo qué libro es: lo eliges una vez y ya queda ligado. */
export function ElegirLibro() {
  const { data } = usePorElegir()
  if (!data?.length) return null
  return (
    <section className="seccion elegir-libros">
      {data.map((libro) => (
        <Libro key={`${libro.app}/${libro.ref}`} libro={libro} />
      ))}
    </section>
  )
}

function Libro({ libro }: { libro: PorElegir }) {
  const elegir = useElegir()
  const [buscando, setBuscando] = useState(libro.candidatos.length === 0)
  const [texto, setTexto] = useState(libro.titulo.replace(/\s*\([^)]*\)/g, '')) // sin "(Trad. …)"
  const buscado = useDebouncedValue(texto)
  const busqueda = useBookSearch(buscando ? buscado : '', libro.app === 'vellum' && libro.ref.startsWith('manga-'))
  const mandar = (eleccion: Eleccion) => elegir.mutate({ libro, eleccion })
  const opciones = buscando ? (busqueda.data ?? []).slice(0, 8) : libro.candidatos

  const oido = libro.app === 'vibes'

  return (
    <div className="tarjeta elegir-libro">
      <span className="etiqueta">{oido ? 'Lo escuchaste en Vibes' : 'Lo leíste en Vellum'}</span>
      <h2>¿Cuál es «{libro.titulo}»?</h2>
      <p className="pista">
        {[libro.autor, libro.minutos >= 1 && `${libro.minutos} min ${oido ? 'escuchados' : 'leídos'}`].filter(Boolean).join(' · ')}
      </p>
      {buscando ? (
        <label className="buscar-input">
          <Icon path={mdiMagnify} size={18} />
          <input type="search" value={texto} onChange={(e) => setTexto(e.target.value)} placeholder="Título o autor…" aria-label="Buscar el libro" />
        </label>
      ) : null}
      {buscando && busqueda.isFetching && !opciones.length ? <div className="cargando" aria-label="Buscando" /> : null}
      <ul>
        {opciones.map((c) => (
          <li key={c.id}>
            <Opcion content={c} disabled={elegir.isPending} onClick={() => mandar({ contentId: c.id })} />
          </li>
        ))}
      </ul>
      <div className="elegir-acciones">
        {buscando ? null : (
          <button type="button" className="enlace" onClick={() => setBuscando(true)}>
            Es otro, buscarlo
          </button>
        )}
        <button type="button" className="enlace" disabled={elegir.isPending} onClick={() => mandar({ accion: 'nuevo' })}>
          Agregarlo tal cual
        </button>
        <button type="button" className="enlace-tenue" disabled={elegir.isPending} onClick={() => mandar({ accion: 'ignorar' })}>
          No llevarlo en Veya
        </button>
      </div>
    </div>
  )
}

function Opcion({ content, disabled, onClick }: { content: Content; disabled: boolean; onClick: () => void }) {
  return (
    <button type="button" className="elegir-opcion" disabled={disabled} onClick={onClick}>
      {content.posterUrl ? <img src={content.posterUrl} alt="" loading="lazy" /> : <Icon path={mdiBookOpenVariant} />}
      <span>
        <strong>{content.title}</strong>
        <span className="pista">{formatAuthors(content.metadata) ?? 'Sin autor'}</span>
      </span>
    </button>
  )
}
