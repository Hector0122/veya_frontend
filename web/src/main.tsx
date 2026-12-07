import { QueryClient } from '@tanstack/react-query'
import { PersistQueryClientProvider } from '@tanstack/react-query-persist-client'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { App } from './App'
import './index.css'
import { queryPersistOptions } from './services/queryPersister'
import { aplicarTema } from './tema'
import { Toaster } from './toast'

aplicarTema()
// pide al navegador que no borre la caché guardada cuando falte espacio
navigator.storage?.persist?.().catch(() => {})

const queryClient = new QueryClient({ defaultOptions: { queries: { retry: 1, staleTime: 30_000 } } })

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <PersistQueryClientProvider client={queryClient} persistOptions={queryPersistOptions}>
      <App />
      <Toaster />
    </PersistQueryClientProvider>
  </StrictMode>,
)
