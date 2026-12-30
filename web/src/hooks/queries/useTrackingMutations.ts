import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Toast } from '../../toast';
import { enlacesService } from '../../services/enlaces.service';
import { trackingService } from '../../services/tracking.service';
import type { CreateTrackingInput, UpdateTrackingInput, UserContent } from '../../types/tracking';

const enVital = (tarea: Promise<void>, text1: string) =>
  tarea.then(
    () => Toast.show({ type: 'success', text1 }),
    () => Toast.show({ type: 'error', text1: 'No se pudo cambiar en Vital' }),
  );

/** Lo que hiciste hoy va a Vital; aquí se avisa y se puede corregir de un toque. */
function avisarVital({ vital, contentId }: UserContent) {
  if (vital === 'anotado') {
    Toast.show({
      text1: 'Anotado en tu día en Vital',
      accion: { label: 'No fue hoy', onClick: () => enVital(enlacesService.quitarDeHoy(contentId), 'Quitado de tu día en Vital') },
    });
  }
  if (vital === 'preguntar') {
    Toast.show({
      text1: 'Guardado en tu lista',
      accion: { label: 'Fue hoy, anótalo en Vital', onClick: () => enVital(enlacesService.anotarHoy(contentId), 'Anotado en tu día en Vital') },
    });
  }
}

/** Agregar/actualizar/quitar contenido de "Mi lista", con invalidación de queries. */
export function useTrackingMutations() {
  const queryClient = useQueryClient();

  const invalidateLists = () => {
    // Incluye los libros (queryKeys.books vive bajo 'myList').
    queryClient.invalidateQueries({ queryKey: ['myList'] });
  };

  const addToList = useMutation({
    mutationFn: (input: CreateTrackingInput) => trackingService.create(input),
    onSuccess: (row) => {
      invalidateLists();
      if (row.vital) avisarVital(row);
      else Toast.show({ type: 'success', text1: 'Guardado en tu lista' });
    },
    onError: () => {
      Toast.show({ type: 'error', text1: 'No se pudo guardar' });
    },
  });

  const updateTracking = useMutation({
    mutationFn: ({ id, input }: { id: string; input: UpdateTrackingInput }) =>
      trackingService.update(id, input),
    onSuccess: (row) => {
      invalidateLists();
      avisarVital(row);
    },
    onError: () => {
      Toast.show({ type: 'error', text1: 'No se pudo actualizar' });
    },
  });

  const removeFromList = useMutation({
    mutationFn: (id: string) => trackingService.remove(id),
    onSuccess: () => {
      invalidateLists();
      Toast.show({ type: 'success', text1: 'Quitado de tu lista' });
    },
    onError: () => {
      Toast.show({ type: 'error', text1: 'No se pudo quitar' });
    },
  });

  return { addToList, updateTracking, removeFromList };
}
