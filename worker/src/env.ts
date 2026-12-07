export interface Env {
  DB: D1Database
  /** La PWA ya compilada (../web/dist). */
  ASSETS: Fetcher
  /** Llave personal: todo /api/* exige `Authorization: Bearer <SYNC_TOKEN>`. */
  SYNC_TOKEN?: string
  TMDB_API_KEY?: string
  GROQ_API_KEY?: string
  GEMINI_API_KEY?: string
  GROQ_MODEL?: string
  GEMINI_MODEL?: string
}
