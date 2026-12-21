-- Importadores desde datos de aduana: lotes cargados, filas crudas y empresas agrupadas.
CREATE TABLE IF NOT EXISTS import_batches (
  id SERIAL PRIMARY KEY,
  kind TEXT NOT NULL CHECK (kind IN ('aduana', 'contactos')),
  source TEXT NOT NULL,
  filename TEXT NOT NULL,
  file_hash TEXT NOT NULL,
  rows_total INTEGER NOT NULL,
  rows_ok INTEGER NOT NULL,
  warnings JSONB NOT NULL DEFAULT '[]',
  user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
-- El mismo archivo no se carga dos veces (duplicaría volumen y envíos).
CREATE UNIQUE INDEX IF NOT EXISTS uq_import_batches_hash ON import_batches (kind, file_hash);

CREATE TABLE IF NOT EXISTS companies (
  id SERIAL PRIMARY KEY,
  name TEXT NOT NULL,
  name_norm TEXT NOT NULL,
  country TEXT NOT NULL,
  domain TEXT,
  website TEXT,
  hs_codes TEXT[] NOT NULL DEFAULT '{}',
  total_units NUMERIC NOT NULL DEFAULT 0,
  total_value_usd NUMERIC NOT NULL DEFAULT 0,
  unit_value NUMERIC,
  shipments INTEGER NOT NULL DEFAULT 0,
  last_shipment DATE,
  suppliers JSONB NOT NULL DEFAULT '[]',
  score INTEGER NOT NULL DEFAULT 0,
  reasons JSONB NOT NULL DEFAULT '[]',
  passes_filter BOOLEAN NOT NULL DEFAULT false,
  stage TEXT NOT NULL DEFAULT 'nuevo' CHECK (stage IN ('nuevo', 'calificado', 'contactado', 'respondio', 'cotizando', 'pedido_prueba', 'cliente', 'descartado')),
  discard_reason TEXT,
  owner_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (country, name_norm)
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_companies_domain ON companies (country, domain) WHERE domain IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_companies_score ON companies (score DESC);

CREATE TABLE IF NOT EXISTS customs_records (
  id BIGSERIAL PRIMARY KEY,
  batch_id INTEGER NOT NULL REFERENCES import_batches(id) ON DELETE CASCADE,
  company_id INTEGER NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  row_number INTEGER NOT NULL,
  hs_code TEXT,
  origin TEXT,
  supplier TEXT,
  units NUMERIC NOT NULL DEFAULT 0,
  value_usd NUMERIC,
  period DATE
);
CREATE INDEX IF NOT EXISTS idx_customs_records_company ON customs_records (company_id);
CREATE INDEX IF NOT EXISTS idx_customs_records_batch ON customs_records (batch_id);
