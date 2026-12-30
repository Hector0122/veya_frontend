import { api } from './api'
import type { Content } from '../types/content'

/** Un libro de otra app (Vellum) que Veya no supo cuál es. */
export interface PorElegir {
  app: string
  ref: string
  titulo: string
  autor: string
  minutos: number
  candidatos: Content[]
}

export type Eleccion = { contentId: string } | { accion: 'nuevo' | 'ignorar' | 'soltar' }

export const enlacesService = {
  porElegir: () => api.get<PorElegir[]>('/enlaces').then((r) => r.data),
  elegir: (libro: { app: string; ref: string }, eleccion: Eleccion) =>
    api.post<{ contentId: string | null }>('/enlaces', { app: libro.app, ref: libro.ref, ...eleccion }).then((r) => r.data),
  /** Vital: anotar que terminaste esto hoy, o quitar lo que se anotó hoy. */
  anotarHoy: (contentId: string) => api.post(`/vital/${contentId}`).then(() => undefined),
  quitarDeHoy: (contentId: string) => api.delete(`/vital/${contentId}`).then(() => undefined),
}
