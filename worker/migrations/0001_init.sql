-- Esquema de veya en D1 (SQLite), portado de las migraciones de Prisma.
-- Una sola persona: sin tabla users ni columnas user_id (lo que antes era
-- único por usuario ahora es único a secas). Fechas en texto ISO 8601, como
-- las devolvía la API Nest; arrays y JSON de Postgres en texto JSON.

CREATE TABLE contents (
  id             TEXT PRIMARY KEY,
  source         TEXT NOT NULL,              -- tmdb | anilist | openlibrary
  external_id    TEXT NOT NULL,
  type           TEXT NOT NULL,              -- movie | series | anime | book
  title          TEXT NOT NULL,
  original_title TEXT,
  poster_url     TEXT,
  backdrop_url   TEXT,
  overview       TEXT,
  genres         TEXT NOT NULL DEFAULT '[]', -- JSON string[]
  release_date   TEXT,
  metadata       TEXT,                       -- JSON
  cached_at      TEXT NOT NULL
);
-- Incluye `type`: en TMDB la película 1399 y la serie 1399 son cosas distintas.
CREATE UNIQUE INDEX contents_source_type_external_id_key ON contents (source, type, external_id);

CREATE TABLE user_contents (
  id              TEXT PRIMARY KEY,
  content_id      TEXT NOT NULL UNIQUE REFERENCES contents (id) ON DELETE CASCADE,
  status          TEXT NOT NULL,             -- pendiente | viendo | terminado | abandonado
  is_favorite     INTEGER NOT NULL DEFAULT 0,
  rating          INTEGER,
  current_season  INTEGER,
  current_episode INTEGER,
  current_page    INTEGER,
  total_pages     INTEGER,
  added_at        TEXT NOT NULL,
  updated_at      TEXT NOT NULL,
  finished_at     TEXT,
  notes           TEXT
);
CREATE INDEX idx_user_contents_status ON user_contents (status);
CREATE INDEX idx_user_contents_updated ON user_contents (updated_at DESC);

CREATE TABLE recommendation_log (
  id             TEXT PRIMARY KEY,
  content_id     TEXT NOT NULL UNIQUE REFERENCES contents (id) ON DELETE CASCADE,
  recommended_at TEXT NOT NULL
);
CREATE INDEX idx_recommendation_log_recommended ON recommendation_log (recommended_at);

CREATE TABLE book_suggestions (
  id         TEXT PRIMARY KEY,
  content_id TEXT NOT NULL UNIQUE REFERENCES contents (id) ON DELETE CASCADE,
  status     TEXT NOT NULL,                  -- suggested | saved | dismissed
  source     TEXT NOT NULL,                  -- ai | genre | trending
  synopsis   TEXT,
  reason     TEXT,
  based_on   TEXT NOT NULL DEFAULT '[]',     -- JSON string[]
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL
);
CREATE INDEX idx_book_suggestions_status ON book_suggestions (status);
