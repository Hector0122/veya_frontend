# veya — Worker

API de veya en un Cloudflare Worker con D1. Mismo contrato que el backend Nest
(`/catalog/*`, `/tracking`), ahora bajo `/api`, sin usuarios ni login: todo
`/api/*` exige la llave personal `Authorization: Bearer <SYNC_TOKEN>`.
Este mismo Worker sirve la PWA (`../web/dist`, assets estáticos), como viñeta.

```sh
pnpm install
pnpm test            # vitest: D1 falso sobre node:sqlite con las migraciones reales
pnpm typecheck
pnpm migrate:local   # D1 local para wrangler dev
cp .dev.vars.example .dev.vars   # y pon una SYNC_TOKEN cualquiera
pnpm build:web       # compila ../web (wrangler exige que ../web/dist exista)
pnpm dev             # http://localhost:8787 (PWA) y /api/...
pnpm deploy          # compila ../web y despliega
```

| Carpeta | Qué hay |
|---|---|
| `src/index.ts` | rutas, llave personal y errores con la forma de Nest |
| `src/db.ts` | filas de D1 ↔ JSON (misma forma que Prisma, sin `userId`) y caché de `contents` |
| `src/catalog`, `src/tracking`, `src/recommendations` | servicios portados de Nest, SQL directo |
| `src/lecturas.ts` | lo que lees en Vellum y escuchas en Vibes: qué libro es, tu posición y el tiempo por día (entrypoint `Avances`) |
| `src/vital.ts` | lo que lees y ves aparece en Vital: un registro por título y día (binding `VITAL`) |
| `src/tmdb`, `src/anilist`, `src/openlibrary`, `src/ai` | clientes con `fetch` (antes axios); nunca lanzan |
| `migrations/` | esquema D1 (`wrangler d1 migrations apply`) |
| `scripts/pg-to-d1.ts` | `pg_dump` de Railway → SQL para `wrangler d1 execute --file` |

## Vellum y Vibes → Veya → Vital

Todo va por service bindings entre Workers de la misma cuenta, sin internet ni llaves nuevas.

- **Vellum** llama `Avances.dejar('vellum', avances)`: por libro y día, el total leído, el capítulo y el
  porcentaje. Si el título y el autor son los de un libro de tu lista (y solo uno), queda ligado; si no,
  espera en `GET /api/enlaces` y lo eliges en Inicio o en Mi lista. Al elegirlo recibe todo lo ya leído.
- Un manga llega como serie (`ref` = `manga-berserk`) y el tomo en el que vas como capítulo. Al preguntar cuál es, se
  propone la ficha de AniList; terminar un tomo no termina la serie.
- **Vibes** llama lo mismo con `'vibes'` por cada audiolibro. Si es un libro que ya lees en Vellum, es el
  mismo título: los minutos del día se suman, la nota dice "Leí y escuché" y tu página no retrocede.
- **Los podcasts** de Vibes también llegan, por programa y día, y solo pasan a Vital (actividad Podcast). No
  salen en tu lista ni preguntan nada.
- **Vital** tiene un registro por título y día (`ref` = contenido + fecha). Los minutos de Vellum, la página
  o el episodio que guardas aquí y "terminado" van al mismo, así que nada cuenta dos veces. Si lo editas
  o lo borras en Vital, Veya ya no lo toca. Si Vital no contesta, espera en `vital_dias` y se reintenta.
- Agregar algo ya terminado también se anota hoy. Si es de hace años, el aviso trae "No fue hoy" para quitarlo.
- Para sumar otra app, agrégala en `APPS` de `src/lecturas.ts`: las tablas ya llevan `app`.

Orden para desplegar: `vital-cloud`, luego `veya` (con su migración `0002`), luego `vellum` (con sus `0003` y `0004`)
y `vibes-cloud` (en el repo vibes).

Secretos (`wrangler secret put`): `SYNC_TOKEN`, `TMDB_API_KEY`, `GROQ_API_KEY`, `GEMINI_API_KEY`.
Los pasos para crear la D1, migrar los datos y desplegar están en la descripción del PR que agregó esta carpeta.
