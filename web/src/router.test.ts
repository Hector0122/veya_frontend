import { href, parse, type Ruta } from './router'

const rutas: Ruta[] = [{ p: 'inicio' }, { p: 'buscar' }, { p: 'buscar', libros: true }, { p: 'lista' }, { p: 'perfil' }, { p: 'detalle', id: 'aaaaaaaa-0000-4000-8000-000000000001' }]

it('href y parse son inversos', () => {
  for (const r of rutas) {
    const url = new URL(href(r), 'https://veya.test')
    expect(parse(url.pathname, url.search)).toEqual(r)
  }
})

it('una ruta desconocida va a Inicio', () => {
  expect(parse('/nada')).toEqual({ p: 'inicio' })
})
