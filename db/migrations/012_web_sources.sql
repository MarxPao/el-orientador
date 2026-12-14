-- 012_web_sources.sql: Índice estrutural de livros e fontes web (Scanner no Chrome)
-- PRIVACIDADE / DIREITOS AUTORAIS (AGENTS.md regra 6):
-- Grava APENAS metadados, sumário (book_map), índice/hashes de páginas (page_index)
-- e status de licença (ai_blocked). O texto das páginas nunca é gravado em disco ou banco;
-- fica somente no cache LRU em RAM por até 30 minutos.

CREATE TABLE IF NOT EXISTS web_sources (
  id              uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id      uuid        NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  document_id     uuid        REFERENCES documents(id) ON DELETE SET NULL,
  reader_url      text        NOT NULL,
  platform        text        NOT NULL DEFAULT 'generic-html',
  title           text        NOT NULL,
  authors         jsonb       NOT NULL DEFAULT '[]'::jsonb,
  year            int,
  doi             text,
  page_count      int,
  book_map        jsonb       NOT NULL DEFAULT '{"parts":[]}'::jsonb,
  page_index      jsonb       NOT NULL DEFAULT '[]'::jsonb,
  ai_blocked      boolean     NOT NULL DEFAULT false,
  license_excerpt text,
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS web_sources_project_idx ON web_sources(project_id);
CREATE UNIQUE INDEX IF NOT EXISTS web_sources_project_url_uniq ON web_sources(project_id, reader_url);
