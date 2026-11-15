-- 011_concept_tree.sql: Árvore de conceitos (Sprint 9, Fase 1)
-- Tech tree per project: concepts the student must understand, their learning prerequisites,
-- the student's mastery of each one and search points for terms no source defines yet.
-- See docs/DECISIONS.md (2026-11-15) and docs/design/arvore-conceitos/mockup.html.

DO $$ BEGIN
  CREATE TYPE branch_kind AS ENUM ('theme', 'method');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  CREATE TYPE mastery_status AS ENUM ('understood', 'skipped');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  CREATE TYPE mastery_method AS ENUM ('self', 'gate', 'skip');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  CREATE TYPE search_point_origin AS ENUM ('ai_theme', 'ai_quote', 'user');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  CREATE TYPE search_point_status AS ENUM ('open', 'resolved', 'dismissed');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- Columns of the tree: 2 to 4 theme branches chosen by the student plus one fixed method branch.
CREATE TABLE IF NOT EXISTS tree_branches (
  id                 uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id         uuid        NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  kind               branch_kind NOT NULL,
  label              text        NOT NULL,
  central_concept_id uuid        REFERENCES concepts(id) ON DELETE SET NULL,
  position           int         NOT NULL DEFAULT 0,
  created_at         timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS tree_branches_project_idx ON tree_branches(project_id);
CREATE UNIQUE INDEX IF NOT EXISTS tree_branches_one_method ON tree_branches(project_id) WHERE kind = 'method';

-- "To understand concept_id you need requires_concept_id."
-- Only confirmed links lock a concept (AGENTS.md rule 2); rejected ones are kept so the AI never suggests them again.
-- An AI suggestion must point to the verified claim where the definition of concept_id uses the other term (rule 1).
CREATE TABLE IF NOT EXISTS concept_prerequisites (
  id                  uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id          uuid        NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  concept_id          uuid        NOT NULL REFERENCES concepts(id) ON DELETE CASCADE,
  requires_concept_id uuid        NOT NULL REFERENCES concepts(id) ON DELETE CASCADE,
  status              edge_status NOT NULL DEFAULT 'suggested',
  created_by          actor_type  NOT NULL DEFAULT 'ai',
  evidence_claim_id   uuid        REFERENCES claims(id) ON DELETE CASCADE,
  user_note           text,
  created_at          timestamptz NOT NULL DEFAULT now(),
  decided_at          timestamptz,
  CONSTRAINT concept_prerequisites_no_self CHECK (concept_id <> requires_concept_id),
  CONSTRAINT concept_prerequisites_ai_needs_evidence CHECK (created_by = 'user' OR evidence_claim_id IS NOT NULL),
  UNIQUE (project_id, concept_id, requires_concept_id)
);
CREATE INDEX IF NOT EXISTS concept_prerequisites_project_idx ON concept_prerequisites(project_id);

-- Only explicit marks are stored; locked / available / needs_review are derived in app/concept_tree.py.
CREATE TABLE IF NOT EXISTS concept_mastery (
  project_id uuid           NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  concept_id uuid           NOT NULL REFERENCES concepts(id) ON DELETE CASCADE,
  status     mastery_status NOT NULL,
  method     mastery_method NOT NULL,
  note       text,
  updated_at timestamptz    NOT NULL DEFAULT now(),
  PRIMARY KEY (project_id, concept_id),
  CONSTRAINT concept_mastery_skip_needs_note CHECK (status <> 'skipped' OR length(trim(coalesce(note, ''))) > 0)
);

-- A term to look for, not a concept: it becomes a node only when a source of the student defines it.
CREATE TABLE IF NOT EXISTS search_points (
  id                  uuid                PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id          uuid                NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  branch_id           uuid                REFERENCES tree_branches(id) ON DELETE SET NULL,
  term                text                NOT NULL,
  origin              search_point_origin NOT NULL,
  source_claim_id     uuid                REFERENCES claims(id) ON DELETE SET NULL,
  status              search_point_status NOT NULL DEFAULT 'open',
  resolved_concept_id uuid                REFERENCES concepts(id) ON DELETE SET NULL,
  created_at          timestamptz         NOT NULL DEFAULT now(),
  CONSTRAINT search_points_quote_origin_needs_claim CHECK (origin <> 'ai_quote' OR source_claim_id IS NOT NULL)
);
CREATE UNIQUE INDEX IF NOT EXISTS search_points_project_term ON search_points(project_id, lower(term));

-- Socratic gate attempts can target a concept (Fase 3) as well as a progress node.
ALTER TABLE gate_attempts ADD COLUMN IF NOT EXISTS concept_id uuid REFERENCES concepts(id) ON DELETE CASCADE;
ALTER TABLE gate_attempts ALTER COLUMN progress_node_id DROP NOT NULL;
DO $$ BEGIN
  ALTER TABLE gate_attempts ADD CONSTRAINT gate_attempts_one_target
    CHECK ((progress_node_id IS NULL) <> (concept_id IS NULL));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
