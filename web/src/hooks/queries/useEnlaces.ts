import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { enlacesService, type Eleccion } from '../../services/enlaces.service'
import { Toast } from '../../toast'
import { queryKeys } from './queryKeys'

/** Libros de Vellum o Vibes que esperan que elijas cuál son. */
export function usePorElegir() {
  return useQuery({ queryKey: queryKeys.enlaces(), queryFn: enlacesService.porElegir })
}

export function useElegir() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: ({ libro, eleccion }: { libro: { app: string; ref: string }; eleccion: Eleccion }) => enlacesService.elegir(libro, eleccion),
    onSuccess: ({ contentId }) => {
      queryClient.invalidateQueries({ queryKey: queryKeys.enlaces() })
      queryClient.invalidateQueries({ queryKey: ['myList'] })
      if (contentId) Toast.show({ type: 'success', text1: 'Listo, tu lectura ya está en ese libro' })
    },
    onError: () => Toast.show({ type: 'error', text1: 'No se pudo guardar' }),
  })
}
