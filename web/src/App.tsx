import { mdiAccountCircleOutline, mdiBookmarkMultipleOutline, mdiHomeVariant, mdiMagnify } from '@mdi/js'
import { useQueryClient } from '@tanstack/react-query'
import { useEffect } from 'react'
import { Icon } from './Icon'
import { useLlave } from './llave'
import { enlace, useRuta, type Ruta } from './router'
import { DetailScreen } from './screens/DetailScreen'
import { HomeScreen } from './screens/HomeScreen'
import { LlaveScreen } from './screens/LlaveScreen'
import { MyListScreen } from './screens/MyListScreen'
import { ProfileScreen } from './screens/ProfileScreen'
import { SearchScreen } from './screens/SearchScreen'
import { queryPersister } from './services/queryPersister'

const TABS: { ruta: Ruta; label: string; icon: string; soloEscritorio?: boolean }[] = [
  { ruta: { p: 'inicio' }, label: 'Inicio', icon: mdiHomeVariant },
  { ruta: { p: 'buscar' }, label: 'Buscar', icon: mdiMagnify, soloEscritorio: true },
  { ruta: { p: 'lista' }, label: 'Mi lista', icon: mdiBookmarkMultipleOutline },
  { ruta: { p: 'perfil' }, label: 'Perfil', icon: mdiAccountCircleOutline },
]

export function App() {
  const llave = useLlave()
  const ruta = useRuta()
  const queryClient = useQueryClient()

  // Sin llave (o si el Worker la rechazó) no queda nada de la lista en este dispositivo.
  useEffect(() => {
    if (!llave) {
      queryClient.clear()
      queryPersister.removeClient()
    }
  }, [llave, queryClient])

  if (!llave) return <LlaveScreen />

  // Buscar y el detalle son pantallas "encima" (como el stack nativo): en el
  // celular esconden las pestañas; en la laptop la barra lateral se queda.
  const encima = ruta.p === 'buscar' || ruta.p === 'detalle'
  return (
    <div className={`app${encima ? ' encima' : ''}`}>
      <nav className="tabs" aria-label="Secciones">
        <span className="wordmark solo-escritorio">VEYA</span>
        {TABS.map((t) => (
          <a key={t.label} {...enlace(t.ruta)} aria-current={ruta.p === t.ruta.p ? 'page' : undefined} className={t.soloEscritorio ? 'solo-escritorio' : ''}>
            <Icon path={t.icon} />
            <span>{t.label}</span>
          </a>
        ))}
      </nav>
      {/* La key reinicia el estado de la pantalla al cambiar de título. */}
      {ruta.p === 'detalle' ? (
        <DetailScreen key={ruta.id} contentId={ruta.id} />
      ) : ruta.p === 'buscar' ? (
        <SearchScreen books={Boolean(ruta.libros)} />
      ) : ruta.p === 'lista' ? (
        <MyListScreen />
      ) : ruta.p === 'perfil' ? (
        <ProfileScreen />
      ) : (
        <HomeScreen />
      )}
    </div>
  )
}
