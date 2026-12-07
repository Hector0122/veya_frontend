import { useQuery } from '@tanstack/react-query';
import { catalogService } from '../../services/catalog.service';
import { queryKeys } from './queryKeys';

export function useRecommendations() {
  return useQuery({
    queryKey: queryKeys.recommendations(),
    queryFn: () => catalogService.recommendations(),
  });
}
