-- 010_contract.sql: Motor de Contrato (Sprint 8)
-- Tables: source_documents, contracts, contract_items, evidences, gaps, confirmation_events
-- See docs/PRD-CONTRATO.md for the data model and GP gate definitions.

DO $$ BEGIN
  CREATE TYPE source_kind AS ENUM ('edital', 'enunciado', 'plano_ensino');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  CREATE TYPE origin_kind AS ENUM ('upload', 'paste', 'url');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  CREATE TYPE contract_item_kind AS ENUM ('section', 'limit', 'criterion', 'deadline', 'ai_rule', 'format', 'other');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  CREATE TYPE item_state AS ENUM ('suggested', 'confirmed', 'rejected');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  CREATE TYPE evidence_match AS ENUM ('exact', 'loose');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- SourceDocument: the original PDF or pasted text from which the Contract was extracted.
-- Fields origin_url, file_hash, version, supersedes_id are stored now for Phase 2 monitoring;
-- automatic re-extraction is out of beta scope (see PRD §9).
CREATE TABLE IF NOT EXISTS source_documents (
  id              uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id      uuid        NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  kind            source_kind NOT NULL,
  title           text        NOT NULL,
  origin          origin_kind NOT NULL,
  origin_url      text,
  file_hash       text,
  fetched_at      timestamptz,
  page_count      int,
  has_text_layer  boolean     NOT NULL DEFAULT true,
  storage_path    text,
  version         int         NOT NULL DEFAULT 1,
  supersedes_id   uuid        REFERENCES source_documents(id),
  created_at      timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS source_documents_project_idx ON source_documents(project_id);

-- Contract: links a project to one SourceDocument version.
CREATE TABLE IF NOT EXISTS contracts (
  id                 uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id         uuid        NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  source_document_id uuid        NOT NULL REFERENCES source_documents(id) ON DELETE CASCADE,
  created_at         timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS contracts_project_idx ON contracts(project_id);

-- Evidence: a verified literal quote from a SourceDocument page.
-- GP1: ContractItems may only reference an Evidence with verified = true.
-- CONSTRAINT enforces the MIN_QUOTE_CHARS = 20 from verify_quotes.py.
CREATE TABLE IF NOT EXISTS evidences (
  id                 uuid           PRIMARY KEY DEFAULT gen_random_uuid(),
  source_document_id uuid           NOT NULL REFERENCES source_documents(id) ON DELETE CASCADE,
  page               int            NOT NULL,
  quote              text           NOT NULL,
  verified           boolean        NOT NULL DEFAULT false,
  verified_at        timestamptz,
  verifier_version   text,
  match_kind         evidence_match NOT NULL DEFAULT 'exact',
  created_at         timestamptz    NOT NULL DEFAULT now(),
  CONSTRAINT evidences_quote_min_length CHECK (char_length(quote) >= 20)
);
CREATE INDEX IF NOT EXISTS evidences_source_doc_idx ON evidences(source_document_id);

-- ContractItem: a single extracted requirement, deadline, ai_rule, etc.
-- GP1: application layer must only create items with evidence_id referencing verified Evidence.
-- key is stable across re-extractions to allow version comparison (Phase 2).
CREATE TABLE IF NOT EXISTS contract_items (
  id                    uuid               PRIMARY KEY DEFAULT gen_random_uuid(),
  contract_id           uuid               NOT NULL REFERENCES contracts(id) ON DELETE CASCADE,
  kind                  contract_item_kind NOT NULL,
  key                   text               NOT NULL,
  label                 text               NOT NULL,
  value                 jsonb,
  weight                numeric,
  state                 item_state         NOT NULL DEFAULT 'suggested',
  evidence_id           uuid               NOT NULL REFERENCES evidences(id),
  diverges_from_item_id uuid               REFERENCES contract_items(id),
  created_at            timestamptz        NOT NULL DEFAULT now(),
  UNIQUE (contract_id, key)
);
CREATE INDEX IF NOT EXISTS contract_items_contract_idx ON contract_items(contract_id);
CREATE INDEX IF NOT EXISTS contract_items_evidence_idx ON contract_items(evidence_id);

-- ContractGap: expected item that extraction could not find with verified evidence.
-- Named contract_gaps to avoid collision with the knowledge-map gaps table.
-- "não encontrei" is a Gap, never an item state.
CREATE TABLE IF NOT EXISTS contract_gaps (
  id                  uuid               PRIMARY KEY DEFAULT gen_random_uuid(),
  contract_id         uuid               NOT NULL REFERENCES contracts(id) ON DELETE CASCADE,
  expected_kind       contract_item_kind,
  note                text               NOT NULL,
  resolved_by_item_id uuid               REFERENCES contract_items(id),
  created_at          timestamptz        NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS contract_gaps_contract_idx ON contract_gaps(contract_id);

-- ConfirmationEvent: immutable audit log of every state transition on a ContractItem.
-- GP2: value_snapshot stores the item's value at transition time.
-- GP4: ai_rule rejections must include justification in user_input.
CREATE TABLE IF NOT EXISTS confirmation_events (
  id             uuid       PRIMARY KEY DEFAULT gen_random_uuid(),
  item_id        uuid       NOT NULL REFERENCES contract_items(id) ON DELETE CASCADE,
  from_state     item_state NOT NULL,
  to_state       item_state NOT NULL,
  value_snapshot jsonb,
  user_input     text,
  at             timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS confirmation_events_item_idx ON confirmation_events(item_id);
