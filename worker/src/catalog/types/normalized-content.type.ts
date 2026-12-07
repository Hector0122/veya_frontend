import {
  ContentSource,
  ContentType,
} from '../../common/constants/content.constants';

/** Forma unificada de un contenido, sin importar si viene de TMDB o AniList. */
export interface NormalizedContent {
  source: ContentSource;
  externalId: string;
  type: ContentType;
  title: string;
  originalTitle: string | null;
  posterUrl: string | null;
  backdropUrl: string | null;
  overview: string | null;
  genres: string[];
  releaseDate: Date | null;
  metadata: Record<string, unknown>;
}
