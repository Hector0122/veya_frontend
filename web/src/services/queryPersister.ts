import { createSyncStoragePersister } from '@tanstack/query-sync-storage-persister'
import { defaultShouldDehydrateQuery, type Query } from '@tanstack/react-query'
import type { PersistQueryClientOptions } from '@tanstack/react-query-persist-client'

/**
 * Caché de React Query persistida en localStorage (antes AsyncStorage), para
 * que Inicio, Mi lista y el detalle no arranquen en blanco y se vean sin red.
 */
function storage() {
  try {
    return window.localStorage
  } catch {
    return undefined // sin almacenamiento: no se persiste nada
  }
}

export const queryPersister = createSyncStoragePersister({ storage: storage(), key: 'veya-query-cache' })

// Solo "lo último que viste"; la búsqueda es efímera y no vale la pena guardarla.
const PERSISTED_QUERY_KEY_PREFIXES = ['myList', 'recommendations', 'contentDetail']

function isPersistedQuery(query: Query): boolean {
  const [firstKey] = query.queryKey
  return typeof firstKey === 'string' && PERSISTED_QUERY_KEY_PREFIXES.includes(firstKey)
}

// Cambiarlo cuando la forma de una respuesta persistida cambie de forma incompatible.
const PERSISTED_CACHE_BUSTER = 'web-v1'
const ONE_DAY_MS = 24 * 60 * 60 * 1000

export const queryPersistOptions: Omit<PersistQueryClientOptions, 'queryClient'> = {
  persister: queryPersister,
  maxAge: ONE_DAY_MS,
  buster: PERSISTED_CACHE_BUSTER,
  dehydrateOptions: {
    shouldDehydrateQuery: (query) => defaultShouldDehydrateQuery(query) && isPersistedQuery(query),
  },
}
