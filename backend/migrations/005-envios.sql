-- Buzones de envío, inscripción de contactos en secuencias y registro de correos enviados.
CREATE TABLE IF NOT EXISTS mailboxes (
  id SERIAL PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,
  display_name TEXT NOT NULL,
  smtp_host TEXT NOT NULL,
  smtp_port INTEGER NOT NULL CHECK (smtp_port BETWEEN 1 AND 65535),
  smtp_secure BOOLEAN NOT NULL DEFAULT true,
  smtp_user TEXT NOT NULL,
  smtp_pass_enc TEXT NOT NULL,           -- AES-256-GCM; nunca sale por la API
  daily_limit INTEGER CHECK (daily_limit > 0),  -- tope manual, además del calentamiento
  active BOOLEAN NOT NULL DEFAULT false, -- nace apagado
  warmup_started_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  fail_count INTEGER NOT NULL DEFAULT 0,
  last_error TEXT,
  created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS enrollments (
  id SERIAL PRIMARY KEY,
  contact_id INTEGER NOT NULL REFERENCES contacts(id) ON DELETE CASCADE,
  sequence_id INTEGER NOT NULL REFERENCES sequences(id) ON DELETE CASCADE,
  mailbox_id INTEGER REFERENCES mailboxes(id) ON DELETE SET NULL, -- queda fijo tras el primer envío: toda la secuencia sale del mismo buzón
  status TEXT NOT NULL DEFAULT 'activa' CHECK (status IN ('activa', 'pausada', 'completada', 'detenida', 'bloqueada')),
  current_step INTEGER NOT NULL DEFAULT 0, -- último paso enviado
  next_send_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  started_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_error TEXT,
  created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  UNIQUE (contact_id, sequence_id)
);
CREATE INDEX IF NOT EXISTS idx_enrollments_due ON enrollments (next_send_at) WHERE status = 'activa';

CREATE TABLE IF NOT EXISTS emails (
  id BIGSERIAL PRIMARY KEY,
  enrollment_id INTEGER REFERENCES enrollments(id) ON DELETE SET NULL,
  contact_id INTEGER REFERENCES contacts(id) ON DELETE SET NULL,
  mailbox_id INTEGER REFERENCES mailboxes(id) ON DELETE SET NULL,
  step INTEGER NOT NULL,
  subject TEXT NOT NULL,
  body TEXT NOT NULL,
  message_id TEXT,
  status TEXT NOT NULL CHECK (status IN ('enviado', 'fallido')),
  error TEXT,
  unsub_token TEXT UNIQUE,
  sent_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_emails_mailbox_day ON emails (mailbox_id, sent_at);
