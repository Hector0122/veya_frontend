import { formatAuthors, formatContentType, progressLabel, readingPercent } from './format';

describe('formatAuthors', () => {
  it('joins up to the max and summarizes the rest', () => {
    expect(formatAuthors({ authors: ['Blake Crouch'] })).toBe('Blake Crouch');
    expect(formatAuthors({ authors: ['A', 'B', 'C'] })).toBe('A, B y otros');
    expect(formatAuthors({ authors: ['A', 'B', 'C'] }, 3)).toBe('A, B, C');
  });

  it('returns null without usable authors', () => {
    expect(formatAuthors(null)).toBeNull();
    expect(formatAuthors({})).toBeNull();
    expect(formatAuthors({ authors: 'Blake Crouch' })).toBeNull();
    expect(formatAuthors({ authors: ['', 3] })).toBeNull();
  });
});

it('un libro dice dónde vas, con el capítulo de Vellum', () => {
  const libro = { content: { type: 'book' }, currentSeason: null, currentEpisode: null, currentPage: null, totalPages: null };
  const lectura = { fraccion: 0.184, capitulo: 'Capítulo 3' };
  expect(progressLabel(libro)).toBeNull();
  expect(progressLabel({ ...libro, lectura })).toBe('18% · Capítulo 3');
  expect(progressLabel({ ...libro, currentPage: 42, totalPages: 229, lectura })).toBe('Pág. 42 de 229 · Capítulo 3');
  expect(progressLabel({ ...libro, currentPage: 42, lectura: { ...lectura, capitulo: '' } })).toBe('Pág. 42');
  expect(readingPercent({ ...libro, lectura })).toBe(18);
  expect(readingPercent(libro)).toBeNull();
});

it('labels books', () => {
  expect(formatContentType('book')).toBe('Libro');
});
