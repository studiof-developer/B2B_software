-- Lectura de respuestas (IMAP) y su clasificación.
ALTER TABLE mailboxes
  ADD COLUMN IF NOT EXISTS imap_host TEXT,
  ADD COLUMN IF NOT EXISTS imap_port INTEGER NOT NULL DEFAULT 993,
  ADD COLUMN IF NOT EXISTS imap_secure BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS imap_user TEXT,                 -- si es null se usa smtp_user; la contraseña es la misma
  ADD COLUMN IF NOT EXISTS imap_last_uid BIGINT NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS imap_uidvalidity BIGINT,
  ADD COLUMN IF NOT EXISTS imap_read_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS imap_error TEXT;

-- Solo se guardan mensajes de personas que ya están en la base (el resto del buzón no se toca).
CREATE TABLE IF NOT EXISTS replies (
  id BIGSERIAL PRIMARY KEY,
  mailbox_id INTEGER REFERENCES mailboxes(id) ON DELETE SET NULL,
  contact_id INTEGER REFERENCES contacts(id) ON DELETE CASCADE,
  enrollment_id INTEGER REFERENCES enrollments(id) ON DELETE SET NULL,
  message_id TEXT NOT NULL UNIQUE,
  kind TEXT NOT NULL CHECK (kind IN ('respuesta', 'auto', 'rebote')),
  category TEXT NOT NULL CHECK (category IN ('interesado', 'pregunta', 'no_interesado', 'baja', 'derivado', 'otro', 'auto', 'rebote')),
  category_source TEXT NOT NULL CHECK (category_source IN ('regla', 'ia', 'persona')),
  summary TEXT,
  subject TEXT,
  body TEXT,
  status TEXT NOT NULL DEFAULT 'nueva' CHECK (status IN ('nueva', 'revisada')),
  received_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_replies_status ON replies (status, received_at DESC);
