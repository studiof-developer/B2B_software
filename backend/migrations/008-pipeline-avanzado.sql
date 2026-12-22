-- Pipeline avanzado: tiempo en etapa, valor, etiquetas, cierre y resultado de llamadas.
ALTER TABLE companies
  ADD COLUMN IF NOT EXISTS stage_changed_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  ADD COLUMN IF NOT EXISTS closed_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS won_value NUMERIC(14, 2),
  ADD COLUMN IF NOT EXISTS estimated_value NUMERIC(14, 2) NOT NULL DEFAULT 0 CHECK (estimated_value >= 0),
  ADD COLUMN IF NOT EXISTS tags TEXT[] NOT NULL DEFAULT '{}';

ALTER TABLE activities
  ADD COLUMN IF NOT EXISTS outcome TEXT CHECK (outcome IN ('contesto', 'no_contesto', 'buzon', 'numero_equivocado'));

-- Cualquier cambio de etapa (desde el tablero, una cotización, una respuesta o un envío) queda fechado aquí, en un solo lugar.
CREATE OR REPLACE FUNCTION companies_stage_touch() RETURNS trigger AS $$
BEGIN
  IF NEW.stage IS DISTINCT FROM OLD.stage THEN
    NEW.stage_changed_at := now();
    NEW.closed_at := CASE WHEN NEW.stage IN ('cliente', 'descartado') THEN now() ELSE NULL END;
    IF NEW.stage <> 'cliente' THEN NEW.won_value := NULL; END IF;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_companies_stage_touch ON companies;
CREATE TRIGGER trg_companies_stage_touch BEFORE UPDATE OF stage ON companies FOR EACH ROW EXECUTE FUNCTION companies_stage_touch();

CREATE INDEX IF NOT EXISTS idx_companies_owner ON companies (owner_id) WHERE owner_id IS NOT NULL;
