-- Contactos de compradores y lista de bajas.
CREATE TABLE IF NOT EXISTS contacts (
  id SERIAL PRIMARY KEY,
  company_id INTEGER REFERENCES companies(id) ON DELETE SET NULL,
  email TEXT NOT NULL UNIQUE,
  first_name TEXT,
  name TEXT,
  title TEXT,
  linkedin TEXT,
  language TEXT NOT NULL DEFAULT 'en' CHECK (language IN ('en', 'es', 'pt')),
  country TEXT,
  is_purchasing BOOLEAN NOT NULL DEFAULT false,
  personal_allowed BOOLEAN NOT NULL DEFAULT false,
  -- revisado = formato y dominio correctos (la dirección en sí solo se confirma al enviar)
  email_status TEXT NOT NULL DEFAULT 'revisado' CHECK (email_status IN ('revisado', 'rebotado', 'baja', 'invalido')),
  source TEXT NOT NULL,
  legal_basis TEXT NOT NULL CHECK (legal_basis IN ('interes_legitimo', 'consentimiento', 'contrato', 'otra')),
  batch_id INTEGER REFERENCES import_batches(id) ON DELETE SET NULL,
  created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_contacts_company ON contacts (company_id);

-- Una baja puede ser de una dirección o de un dominio completo (exactamente uno de los dos).
CREATE TABLE IF NOT EXISTS suppressions (
  id SERIAL PRIMARY KEY,
  email TEXT,
  domain TEXT,
  reason TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK ((email IS NULL) <> (domain IS NULL))
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_suppressions_email ON suppressions (email) WHERE email IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS uq_suppressions_domain ON suppressions (domain) WHERE domain IS NOT NULL;
