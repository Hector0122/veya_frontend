-- Conexión con Vellum (lo que lees) y con Vital (tu día). Ver src/lecturas.ts y src/vital.ts.

-- Qué título de Veya es cada libro de otra app. ref = id en esa app (en Vellum, la huella del EPUB).
CREATE TABLE enlaces (
  app        TEXT NOT NULL,             -- vellum (después, vibes)
  ref        TEXT NOT NULL,
  titulo     TEXT NOT NULL,
  autor      TEXT NOT NULL DEFAULT '',
  estado     TEXT NOT NULL CHECK (estado IN ('ligado', 'por-elegir', 'ignorado')),
  content_id TEXT REFERENCES contents (id) ON DELETE SET NULL,
  PRIMARY KEY (app, ref)
);
CREATE INDEX idx_enlaces_content ON enlaces (content_id);

-- Lo leído por libro y día. `segundos` es el total de ese día, no lo que se suma: recibirlo dos veces no cambia nada.
CREATE TABLE avances (
  app       TEXT NOT NULL,
  ref       TEXT NOT NULL,
  fecha     TEXT NOT NULL,              -- YYYY-MM-DD, el día donde leíste
  segundos  INTEGER NOT NULL,
  fraccion  REAL NOT NULL,              -- 0 a 1
  capitulo  TEXT NOT NULL DEFAULT '',
  terminado INTEGER NOT NULL DEFAULT 0,
  leido     INTEGER NOT NULL,           -- ms: la posición más nueva es la que cuenta
  PRIMARY KEY (app, ref, fecha)
);

-- Un registro en Vital por título y día. Aquí va lo que marcaste en Veya (episodio, página, terminado)
-- y lo que Vital ya tiene; los minutos salen de `avances`.
CREATE TABLE vital_dias (
  content_id TEXT NOT NULL REFERENCES contents (id) ON DELETE CASCADE,
  fecha      TEXT NOT NULL,
  desde      TEXT,                      -- JSON [temporada, episodio] o [0, página] antes del primer cambio del día
  hasta      TEXT,
  terminado  INTEGER NOT NULL DEFAULT 0,
  enviado    TEXT,                      -- JSON {duracionMin, nota} que Vital tiene; NULL = nada
  pendiente  INTEGER NOT NULL DEFAULT 0, -- Vital no contestó: se reintenta
  suelto     INTEGER NOT NULL DEFAULT 0, -- lo editaste o borraste en Vital: ya no se toca
  PRIMARY KEY (content_id, fecha)
);
CREATE INDEX idx_vital_dias_pendiente ON vital_dias (pendiente) WHERE pendiente = 1;
