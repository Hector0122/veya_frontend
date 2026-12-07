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
| `src/tmdb`, `src/anilist`, `src/openlibrary`, `src/ai` | clientes con `fetch` (antes axios); nunca lanzan |
| `migrations/` | esquema D1 (`wrangler d1 migrations apply`) |
| `scripts/pg-to-d1.ts` | `pg_dump` de Railway → SQL para `wrangler d1 execute --file` |

Secretos (`wrangler secret put`): `SYNC_TOKEN`, `TMDB_API_KEY`, `GROQ_API_KEY`, `GEMINI_API_KEY`.
Los pasos para crear la D1, migrar los datos y desplegar están en la descripción del PR que agregó esta carpeta.
