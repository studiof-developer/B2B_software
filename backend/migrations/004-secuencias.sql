-- Secuencias de correos (pasos por idioma) y primera línea personalizada por contacto.
CREATE TABLE IF NOT EXISTS sequences (
  id SERIAL PRIMARY KEY,
  name TEXT NOT NULL UNIQUE,
  created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Los días entre pasos salen de la configuración (sequence.daysBetweenSteps), no de aquí.
CREATE TABLE IF NOT EXISTS sequence_steps (
  id SERIAL PRIMARY KEY,
  sequence_id INTEGER NOT NULL REFERENCES sequences(id) ON DELETE CASCADE,
  step INTEGER NOT NULL CHECK (step BETWEEN 1 AND 10),
  language TEXT NOT NULL CHECK (language IN ('en', 'es', 'pt')),
  subject TEXT NOT NULL,
  body TEXT NOT NULL,
  UNIQUE (sequence_id, step, language)
);

-- Una primera línea por contacto. Solo las aprobadas por una persona pueden salir en un envío.
CREATE TABLE IF NOT EXISTS first_lines (
  contact_id INTEGER PRIMARY KEY REFERENCES contacts(id) ON DELETE CASCADE,
  text TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'borrador' CHECK (status IN ('borrador', 'aprobada')),
  model TEXT,            -- null si la escribió una persona
  updated_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
