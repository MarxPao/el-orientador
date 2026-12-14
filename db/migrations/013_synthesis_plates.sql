-- 013_synthesis_plates.sql: Pranchas de Síntese (Infográficos SVG/PNG vetoriais) — Onda 3
-- Regra IG1: toda prancha referencia explicitamente source_claim_ids verificados e gera
-- rodapé normativo (citation_footer) determinístico em ABNT ou APA.

CREATE TABLE IF NOT EXISTS synthesis_plates (
  id               uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id       uuid        NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  kind             text        NOT NULL CHECK (
    kind IN ('controversy_matrix', 'concept_timeline', 'method_pipeline', 'evidence_gap_map')
  ),
  title            text        NOT NULL,
  citation_style   text        NOT NULL DEFAULT 'abnt',
  spec             jsonb       NOT NULL DEFAULT '{}'::jsonb,
  source_claim_ids jsonb       NOT NULL DEFAULT '[]'::jsonb,
  citation_footer  text        NOT NULL,
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS synthesis_plates_project_idx ON synthesis_plates(project_id);
