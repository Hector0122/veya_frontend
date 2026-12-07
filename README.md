# Veya 🎬

PWA para buscar películas, series, anime y libros en un solo lugar, guardar tu lista y llevar tu progreso.

**https://veya.hectorparamo.workers.dev** — ábrela en el celular y "Agregar a pantalla de inicio" para instalarla. La primera vez pide la llave personal (`SYNC_TOKEN` del Worker).

<table align="center">
  <tr>
    <td align="center">
      <img src=".github/screenshots/home.png" width="220" alt="Home con recomendaciones y contenido agregado recientemente" /><br/>
      <sub><b>Home</b></sub>
    </td>
    <td align="center">
      <img src=".github/screenshots/mi-lista.png" width="220" alt="Mi lista filtrada por estado de progreso" /><br/>
      <sub><b>Mi lista</b></sub>
    </td>
    <td align="center">
      <img src=".github/screenshots/perfil.png" width="220" alt="Perfil con estadísticas de contenido guardado, viendo, terminado y favoritos" /><br/>
      <sub><b>Perfil</b></sub>
    </td>
  </tr>
</table>

## Por qué existe

Películas y series por un lado, anime por otro — la mayoría de catálogos solo cubren uno de los dos. Veya junta ambos mundos en una sola búsqueda y una sola lista: guardas lo que quieres ver, marcas tu progreso por temporada/episodio, y recibes recomendaciones basadas en lo que de verdad te gustó, no en lo que está de moda.

## Features

- 🔍 Búsqueda unificada de películas, series, anime y libros
- 📌 Guarda contenido con estado (viendo, completado, pendiente), favoritos y calificación
- 📺 "Continuar viendo" con progreso de temporada y episodio
- 🎯 Recomendaciones basadas en tus propios géneros, favoritos y calificaciones (libros con IA)
- 🔥 Contenido en tendencia
- 📴 Funciona sin internet con lo que ya viste (caché de la lista y de los pósters)

## Cómo está hecho

| Carpeta | Qué hay |
|---|---|
| `web/` | la PWA: React DOM + Vite + React Query, `vite-plugin-pwa` |
| `worker/` | Cloudflare Worker con D1: la API bajo `/api/*` y los archivos de `web/dist` (detalles en [`worker/README.md`](worker/README.md)) |

Un solo Worker sirve todo: sin usuarios ni login, `/api/*` exige `Authorization: Bearer <SYNC_TOKEN>`.

## En local

Requiere Node 26 y pnpm 12.

```sh
cd worker
pnpm install
cp .dev.vars.example .dev.vars   # SYNC_TOKEN cualquiera; TMDB_API_KEY para buscar películas/series
pnpm migrate:local               # D1 local (.wrangler/)
pnpm build:web                   # compila ../web (wrangler necesita ../web/dist)
pnpm dev                         # http://localhost:8787
```

Para trabajar en la PWA con recarga en vivo, deja `pnpm dev` corriendo en `worker/` y en otra terminal:

```sh
cd web
pnpm install
pnpm dev                         # Vite; /api va al Worker local (o a VEYA_API)
```

Checks (los mismos que corre CI en cada PR):

```sh
cd web && pnpm lint && pnpm test && pnpm build
cd worker && pnpm typecheck && pnpm test
```

## Desplegar

Desde `worker/`, con `wrangler login` hecho:

```sh
pnpm migrate:remote   # solo si hay migraciones nuevas en worker/migrations
pnpm deploy           # compila web/ y despliega el Worker
```

Secretos con `wrangler secret put <NOMBRE>`: `SYNC_TOKEN`, `TMDB_API_KEY`, `GROQ_API_KEY`, `GEMINI_API_KEY`.

## Licencia

MIT
