# El Orientador — Proposta, Arquitetura, Estado Atual e Problemas Enfrentados

**Data de atualização:** 15/11/2026  
**Repositório:** `C:\Users\rafae\.gemini\antigravity\scratch\el-orientador` (branch `frontend-audit`)  
**Endereços locais ativos:** Frontend em `http://localhost:3000` (e `http://localhost:3105`) · API em `http://127.0.0.1:8000`

---

## 1. A Proposta do Produto

### 1.1 Problema e Tese Central
Estudantes de graduação e pós-graduação (TCC, seleção de mestrado/doutorado, dissertação, tese e trabalhos semestrais) enfrentam dois extremos:
1. **Desorientação estrutural e perda de regras:** editais, enunciados e planos de ensino trazem prazos, pesos, exigências formais e restrições ao uso de IA que o aluno perde ao ler sob pressão.
2. **Risco de integridade acadêmica com IA genérica:** ferramentas de chat escrevem capítulos inteiros sem lastro documental, inventam citações/DOIs e deixam o aluno sem domínio do próprio texto na banca.

**A proposta do El Orientador:**
> **A IA orienta pelo método socrático; ela não escreve o trabalho pelo aluno.** Cada afirmação exige evidência literal verificada por código (`trecho + página`), toda intervenção da IA fica registrada em um livro-razão auditável (`provenance_events` e `ai_usage_log`), e a autoria é tratada como **registro de proveniência** (transparência para o aluno e para a declaração exigida pela instituição), nunca como acusação ou "detector estatístico de IA".

---

### 1.2 As 12 Regras Inegociáveis (`AGENTS.md`)

| # | Regra | Como o sistema impõe |
|---|---|---|
| **1** | **Sem evidência não entra** | Toda afirmação extraída de artigo ou item de Contrato exige `quote` literal (`>= 20` caracteres) + `page` conferidos deterministicamente por `verify_quotes.py` (`exact` ou `loose`). Se a verificação falhar, o item é descartado. |
| **2** | **Três estados de ligação e de item** | Tudo que vem de IA nasce `suggested`. Só o aluno promove para `confirmed` ou descarta como `rejected`. Nada `suggested` ou `rejected` entra no texto ou no relatório como fato confirmado. |
| **3** | **Metadados reais** | Referências bibliográficas vêm de DOI (Crossref / OpenAlex / SciELO / BDTD / Semantic Scholar), extração do PDF ou entrada manual explícita (`metadata_source`). O modelo nunca inventa DOI, autor ou ano. |
| **4** | **Lacuna não é afirmação** | Quando o sistema não encontra ligação entre conceitos ou regra num edital, registra um `Gap` com as buscas realizadas e a formulação cautelosa (*"não encontrei nas buscas feitas"*), nunca *"a literatura não trata disso"*. |
| **5** | **Log de toda ação de IA** | Toda chamada ao LLM grava em `ai_usage_log` (projeto, etapa, operação, modelo, versão do prompt e timestamp), alimentando a declaração de uso de IA na exportação `.docx` / `.zip` LaTeX e no relatório. |
| **6** | **Não gerar capítulo ou trabalho inteiro** | O orientador faz uma pergunta socrática por vez (`Gate Socrático`). Mesmo no topo do Gradiente de Autonomia (`Zona 5`), gera no máximo **1 parágrafo por solicitação**, ancorado exclusivamente em citações já verificadas. |
| **7** | **Pular etapa é permitido, com registro** | O aluno pode pular o Gate Socrático informando justificativa, que fica visível no relatório do orientador (`status = 'skipped'`). |
| **8** | **UI sóbria e editorial** | Sem XP, medalhas, streaks, confete ou emojis na interface. Foco no texto acadêmico (`Source Serif 4`), interface limpa (`DM Sans`) e títulos editoriais (`Alfa Slab One`). |
| **9** | **Confirmação explícita de prazos e exigências** | Itens críticos do Contrato (`deadline`, `ai_rule` e exigências obrigatórias) exigem confirmação explícita com o valor visível, gravando `ConfirmationEvent` com `value_snapshot` e `user_input`. |
| **10** | **Regra de IA do documento governa o Gradiente** | Um item `ai_rule` confirmado trava o teto do Gradiente de Autonomia (**Variante A**, `GP4`). Se a extração errar, o aluno pode rejeitar o item mediante justificativa auditada em `ConfirmationEvent`. |
| **11** | **Sem previsão de nota ou aprovação** | A revisão por critério aponta quais trechos do aluno atendem ou não cada exigência do edital/professor, sem jamais prever nota ou chance de aprovação (`GP5`). |
| **12** | **Gates de Produto (`GP1`–`GP6`) e Frontend (`FG1`–`FG8`)** | Critérios bloqueantes verificáveis por código e testes automatizados antes de qualquer distribuição. |

---

### 1.3 Motores de Uso: TCC, Proposta (Aquisição), Disciplinas (Retenção) e o Contrato
A estratégia de produto (consolidada em [DOCUMENTO-MESTRE.md](file:///C:/Users/rafae\.gemini\antigravity\scratch\el-orientador\docs\DOCUMENTO-MESTRE.md) e [PRD-CONTRATO.md](file:///C:/Users/rafae\.gemini\antigravity\scratch\el-orientador\docs\PRD-CONTRATO.md)) articula três frentes conectadas por uma **biblioteca única de referências e fichamentos**:

1. **O Conceito Central — O Contrato:**
   - Transforma qualquer documento externo de regras (**edital de pós, enunciado de trabalho, plano de ensino**) em itens estruturados (`section`, `limit`, `criterion`, `deadline`, `ai_rule`, `format`), cada um com `Evidence` (`quote` + `page` verificados por `verify_quotes.py`).
   - Fluxo único: **Contrato → Etapas → Texto do aluno → Revisão por critério → Declaração de IA → Exportação**.
2. **Feature A — Proposta (Motor de Aquisição):**
   - Voltado a candidatos de seleção de mestrado e doutorado (alta urgência e prazo fixo).
   - O edital PDF vira Contrato → gera cronograma reverso (modo sprint) → escrita por camadas → verificador de coerência (objetivo × método × cronograma) → leitura de parecerista por critério (sem prever nota) → ensaio de arguição oral → declaração de IA no modelo do edital (ex.: Portaria CNPq 2664/2026).
3. **Feature B — Disciplinas (Motor de Retenção Semanal):**
   - Trabalhos recorrentes do semestre (fichamento, resenha, resumo, relatório, seminário, artigo de disciplina) alimentam a mesma biblioteca verificada que depois sustenta a dissertação, tese ou TCC.

---

### 1.4 Gradiente de Autonomia (5 Zonas) e Prisma de Autoria
No editor ([authorship.py](file:///C:/Users/rafae\.gemini\antigravity\scratch\el-orientador\services\pipeline\app\authorship.py#L7-L13) e [editor-view.tsx](file:///C:/Users/rafae\.gemini\antigravity\scratch\el-orientador\apps\web\src\app\projetos\%5Bid%5D\editor\editor-view.tsx#L45-L106)), o uso de IA não é binário, mas regulado por uma escala contínua de `0%` a `100%`:

| Zona | Faixa | Modo Backend | O que faz | Limiar Ético / Declaração |
|---|---|---|---|---|
| **Zona 1** | `0–15%` | `socratic` | **Orientador Socrático Puro:** `0%` de geração ou edição de texto; apenas perguntas orientadoras e checagem de evidências. | Isento de declaração textual |
| **Zona 2** | `16–35%` | `polish` | **Revisão Ortográfica e Gramatical Estrita:** corrige apenas ortografia, pontuação e concordância, sem reescrever sintaxe. | Isento (padrão COPE / ICMJE) |
| **Zona 3** | `36–60%` | `polish` | **Lapidação de Estilo Acadêmico e Coesão:** melhora fluidez e norma culta mantendo os argumentos e a estrutura do autor. | Até `60%`: limiar de isenção COPE/SciELO |
| **Zona 4** | `61–80%` | `coauthor` | **Co-escrita Híbrida com Evidência:** expande o tópico frasal do aluno costurando 1 citação literal verificada (`quote` + `page`). | **Exige declaração obrigatória de IA** |
| **Zona 5** | `81–100%` | `draft` | **Redação Guiada por Evidências Verificadas:** sintetiza 1 parágrafo ancorado exclusivamente em citações verificadas do projeto. | **Exige declaração obrigatória de IA** |

O **Prisma de Autoria** ([provenance.py](file:///C:/Users/rafae\.gemini\antigravity\scratch\el-orientador\services\pipeline\app\provenance.py)) contabiliza palavra a palavra a origem do texto (`human`, `declared_own`, `quoted`, `polished`, `ai_revised`, `ai_drafted`, `pasted`) por interseção de n-gramas contra o livro-razão de eventos (`provenance_events`), exibindo a proporção real no Editor e no Relatório.

---

## 2. Arquitetura do Sistema

### 2.1 Visão Geral Ponta a Ponta

```mermaid
flowchart TB
  subgraph Client["Frontend Web / Desktop (Next.js 16 + React 19 + Tailwind 4)"]
    UI_Auth["/entrar (Login & Cadastro JWT + Cookie)"]
    UI_Home["/projetos (Dashboard + Calendário + Oportunidades + Chat IA/Web)"]
    UI_New["/projetos/novo (Assistente em 3 Etapas: Dados -> Refs/PDFs -> Dissecação)"]
    UI_Tree["/projetos/[id]/arvore (React Flow + Gate Socrático + Cronograma)"]
    UI_Map["/projetos/[id]/mapa (Grafo de Conceitos + Bancada PDF + Mesa A×B)"]
    UI_Refs["/projetos/[id]/referencias (Biblioteca + Busca SciELO/BDTD/Crossref)"]
    UI_Editor["/projetos/[id]/editor (Tiptap + Gradiente 0-100% + Prisma + Vagão de Trem)"]
    UI_Defense["/projetos/[id]/defesa (Simulador de Banca por Turnos + Rubrica)"]
    UI_Report["/projetos/[id]/relatorio (Proveniência + Log de IA + Export DOCX/LaTeX)"]
  end

  subgraph API["Backend API (FastAPI Modular — services/pipeline/app)"]
    Routers["Routers por Domínio: auth, projects, library, map, tree, sections, authorship, analysis, defense, export, advisor, cohort, assistant"]
    Verifier["Verificador Literal (verify_quotes.py: exact NFKC + loose alfanumérico)"]
    Provenance["Motor de Proveniência & Autoria (provenance.py + authorship.py)"]
    Exporters["Exportadores Acadêmicos (export_docx.py + export_latex.py ABNT)"]
    Worker["Fila Persistente de Jobs (PgJobQueue: parse -> index -> extract -> summarize)"]
  end

  subgraph Data["Persistência Local (data/)"]
    PG[("PostgreSQL Embutido (pixeltable-pgserver) + pgvector")]
    FS[("Storage Local de PDFs (data/storage/{project_id}/{doc_id}.pdf)")]
  end

  subgraph External["Serviços Externos (Opcionais / Com Fallback)"]
    LLM["LLM Provider (Gemini 2.0 Flash / Grok xAI via llm_gateway.py)"]
    BibAPIs["Bases Acadêmicas (Crossref, OpenAlex, Semantic Scholar, SciELO, BDTD)"]
  end

  Client -->|"/api/* rewrite ou HTTP direto"| Routers
  Routers --> Verifier
  Routers --> Provenance
  Routers --> Exporters
  Routers --> Worker
  Routers --> PG
  Routers --> FS
  Worker --> PG
  Worker --> FS
  Worker --> Verifier
  Routers -.->|"Com fallback determinístico"| LLM
  Routers -.->|"Metadados e busca"| BibAPIs
```

---

### 2.2 Stack Tecnológica e Módulos

#### Frontend (`apps/web/`)
- **Framework:** Next.js `16.4.3` (App Router, Turbopack), React `19.3.0`, TypeScript `5`, Tailwind CSS `4`.
- **Bibliotecas-chave:**
  - `@xyflow/react` (`12.10.2`): renderização interativa da Árvore de Progresso (`/arvore`) e do Mapa de Conhecimento (`/mapa`).
  - `@tiptap/react` + `@tiptap/starter-kit` (`3.22.3`): editor acadêmico rico com suporte a citações verificadas, rascunho local em `localStorage` e rastreamento de colagens (`onPaste` → `/provenance/paste`).
- **Principais telas e componentes (`apps/web/src/`):**
  - [entrar/page.tsx](file:///C:/Users/rafae/.gemini/antigravity/scratch/el-orientador/apps/web/src/app/entrar/page.tsx): autenticação (login/registro) com emissão simultânea de Bearer token e cookie `orientador_token`.
  - [projetos/page.tsx](file:///C:/Users/rafae/.gemini/antigravity/scratch/el-orientador/apps/web/src/app/projetos/page.tsx): painel de projetos com progresso da árvore, [home-calendar.tsx](file:///C:/Users/rafae/.gemini/antigravity/scratch/el-orientador/apps/web/src/components/home-calendar.tsx) (calendário mensal em 3 camadas: prazos de projetos, oportunidades salvas e compromissos fixados) e [home-opportunities.tsx](file:///C:/Users/rafae/.gemini/antigravity/scratch/el-orientador/apps/web/src/components/home-opportunities.tsx) (descoberta de editais por instituição).
  - [projetos/novo/page.tsx](file:///C:/Users/rafae/.gemini/antigravity/scratch/el-orientador/apps/web/src/app/projetos/novo/page.tsx): assistente em 3 etapas (1. Dados básicos → 2. Citações coladas e upload de múltiplos PDFs → 3. Upload, dissecação e indexação automática com retry).
  - [arvore/tree-view.tsx](file:///C:/Users/rafae/.gemini/antigravity/scratch/el-orientador/apps/web/src/app/projetos/%5Bid%5D/arvore/tree-view.tsx) e [gate-dialog.tsx](file:///C:/Users/rafae/.gemini/antigravity/scratch/el-orientador/apps/web/src/app/projetos/%5Bid%5D/arvore/gate-dialog.tsx): grafo de etapas do trabalho, cronograma reverso ([schedule-panel.tsx](file:///C:/Users/rafae/.gemini/antigravity/scratch/el-orientador/apps/web/src/app/projetos/%5Bid%5D/arvore/schedule-panel.tsx)) e diálogo socrático por turnos.
  - [mapa/map-view.tsx](file:///C:/Users/rafae/.gemini/antigravity/scratch/el-orientador/apps/web/src/app/projetos/%5Bid%5D/mapa/map-view.tsx): mapa de conceitos e ligações (`confirmed` sólida, `suggested` tracejada, `rejected` pontilhada), visualizador de PDF lado a lado com o trecho literal e **Mesa de Confronto Dialético A×B**.
  - [editor/editor-view.tsx](file:///C:/Users/rafae/.gemini/antigravity/scratch/el-orientador/apps/web/src/app/projetos/%5Bid%5D/editor/editor-view.tsx): editor por seções, controle deslizante do **Gradiente de Autonomia (`0–100%`)**, barra do **Prisma de Autoria**, detector de parágrafos **"vagão de trem"** (parágrafos que empilham citações sem voz analítica do aluno), histórico de versões e exportação `.docx` / `.zip` LaTeX.
  - [defesa/page.tsx](file:///C:/Users/rafae/.gemini/antigravity/scratch/el-orientador/apps/web/src/app/projetos/%5Bid%5D/defesa/page.tsx): simulador de banca examinadora com perfis de examinador (`estrito`, `metodologico`, `conceitual`) e avaliação por rubrica.
  - [relatorio/report-view.tsx](file:///C:/Users/rafae/.gemini/antigravity/scratch/el-orientador/apps/web/src/app/projetos/%5Bid%5D/relatorio/report-view.tsx): relatório consolidado de progresso, etapas puladas, relações confirmadas/rejeitadas, Prisma de Autoria e log completo de IA.
  - [global-ai-chat.tsx](file:///C:/Users/rafae/.gemini/antigravity/scratch/el-orientador/apps/web/src/components/global-ai-chat.tsx): widget flutuante de pesquisa rápida (IA + busca web em tempo real via DuckDuckGo/Wikipedia), separado das citações verificadas do projeto.

#### Backend (`services/pipeline/app/`)
- **Fábrica e Contexto:** [main.py](file:///C:/Users/rafae/.gemini/antigravity/scratch/el-orientador/services/pipeline/app/main.py) instancia `AppCtx` ([routers/_ctx.py](file:///C:/Users/rafae/.gemini/antigravity/scratch/el-orientador/services/pipeline/app/routers/_ctx.py)) injetando `Repo` (`PostgresRepo` ou `InMemoryRepo`), `storage_dir`, `PgJobQueue`, `LLMClient` encapsulado por `llm_gateway.py` e roteadores modulares em `services/pipeline/app/routers/`:
  - `auth.py`, `projects.py`, `library.py`, `map.py`, `tree.py`, `sections.py`, `authorship.py`, `analysis.py`, `repositories.py`, `defense.py`, `export.py`, `advisor.py`, `cohort.py`, `assistant.py`.
- **Pipeline de Documentos e Verificação Literal:**
  - [jobs.py](file:///C:/Users/rafae/.gemini/antigravity/scratch/el-orientador/services/pipeline/app/jobs.py) e [pgqueue.py](file:///C:/Users/rafae/.gemini/antigravity/scratch/el-orientador/services/pipeline/app/pgqueue.py): fila persistente no Postgres (`FOR UPDATE SKIP LOCKED` com lease e backoff exponencial) executando 4 estágios: `parse` (extração de páginas via `PyMuPDF`/`pypdf` + OCR opcional) → `index` (chunking + embeddings `pgvector`/BM25) → `extract` (extração de afirmações + verificação literal em `verify_quotes.py`) → `summarize`.
  - [verify_quotes.py](file:///C:/Users/rafae/.gemini/antigravity/scratch/el-orientador/services/pipeline/app/pipeline/verify_quotes.py): exige `MIN_QUOTE_CHARS = 20`; testa match `exact` (normalizando NFKC, aspas, hifenização de quebra de linha e espaços) e `loose` (apenas caracteres alfanuméricos com mapeamento reverso de offsets para o texto original da página).
- **Execução Local Sem Docker (`scripts/windows/stack_local.py`):**
  - Sobe um servidor PostgreSQL nativo embutido via `pixeltable-pgserver` em `data/pg`, habilita a extensão `vector` (`pgvector`), aplica `db/schema.sql` e todas as migrações `db/migrations/001..010`, gera `data/jwt_secret.txt` e inicia o Uvicorn em `http://127.0.0.1:8000`.

#### Banco de Dados (`db/schema.sql` + `db/migrations/`)
- **Tabelas centrais (`db/schema.sql`):** `users`, `projects`, `documents`, `document_pages`, `claims`, `concepts`, `concept_Claims`, `edges`, `edge_evidence`, `sections`, `gate_turns`, `ai_usage_log`.
- **Migrações (`db/migrations/`):**
  - `001_sprints_2_to_6.sql`: `gaps`, `section_versions`, `section_comments`, `project_advisors`, `advisor_reports`, `beta_feedback`.
  - `002_document_Chunks.sql`: `document_Chunks` com índice `tsvector` (`GIN`) e coluna `embedding vector(768)` para busca híbrida RRF (Reciprocal Rank Fusion).
  - `003_jobs_ocr.sql`: fila `jobs` e qualidade de parse/OCR por página.
  - `004_summaries.sql` a `008_error_events.sql`: resumos, citações ABNT/APA, `provenance_events` (ledger de autoria), sessões de banca (`banca_sessions`, `banca_turns`) e `error_events` (telemetria local de erros 500).
  - `009_tree_queue.sql` e `010_project_tree_state.sql`: fila de próximas etapas e persistência de estado dos nós da árvore por projeto.

---

## 3. O Que Foi Feito e o Que Está Sendo Feito

### 3.1 Entregas Já Concluídas e Verificadas

1. **Auditoria Independente Completa do Frontend (`docs/frontend-audit/`):**
   - Inspeção estática e dinâmica (em navegador real nas larguras `1440px`, `720px` zoom 200% e `390px` mobile, além de modo offline/erro e benchmarks sintéticos de 10 a 300 nós no React Flow e 5k a 15k palavras no Tiptap).
   - Entregáveis gerados:
     - [REPORT.md](file:///C:/Users/rafae/.gemini/antigravity/scratch/el-orientador/docs/frontend-audit/REPORT.md): avaliação completa dos critérios `FE1`–`FE14` e dos gates bloqueantes `FG1`–`FG8`.
     - [SCREEN-INVENTORY.md](file:///C:/Users/rafae/.gemini/antigravity/scratch/el-orientador/docs/frontend-audit/SCREEN-INVENTORY.md): inventário de todas as rotas, componentes, tamanhos, dependências e código morto.
     - [BACKLOG.md](file:///C:/Users/rafae/.gemini/antigravity/scratch/el-orientador/docs/frontend-audit/BACKLOG.md): 17 achados (`AUD-01` a `AUD-17`) priorizados de `P0` a `P3`.
     - [REFACTOR-PLAN.md](file:///C:/Users/rafae/.gemini/antigravity/scratch/el-orientador/docs/frontend-audit/REFACTOR-PLAN.md): plano de refatoração estruturado em 4 lotes (Lotes 0 a 4).
     - `docs/frontend-audit/screenshots/`: 33 capturas de tela nomeadas documentando cada estado.

2. **Reconciliação da Especificação do Produto e Governança (`docs/` e `AGENTS.md`):**
   - [PRD-CONTRATO.md](file:///C:/Users/rafae/.gemini/antigravity/scratch/el-orientador/docs/PRD-CONTRATO.md): especificação reconciliada do módulo de Contrato com o verificador real (`verify_quotes.py`), as 5 zonas reais do Gradiente de Autonomia e os gates `GP1`–`GP6`.
   - [DOCUMENTO-MESTRE.md](file:///C:/Users/rafae/.gemini/antigravity/scratch/el-orientador/docs/DOCUMENTO-MESTRE.md): alinhamento entre o estado real do código (`9825d7d`) e as novas features (**Contrato**, **Proposta** e **Disciplinas**).
   - [AGENTS.md](file:///C:/Users/rafae/.gemini/antigravity/scratch/el-orientador/AGENTS.md) e [AGENTS-RECONCILIADO.md](file:///C:/Users/rafae/.gemini/antigravity/scratch/el-orientador/docs/AGENTS-RECONCILIADO.md): inclusão das regras 9 a 12, postura do agente, gates `GP1`–`GP6` e comandos reais verificados.

3. **Execução dos Lotes 0 e 1 de Correções no Frontend e CI (`apps/web/` e `.github/workflows/ci.yml`):**
   - **CI ([ci.yml](file:///C:/Users/rafae/.gemini/antigravity/scratch/el-orientador/.github/workflows/ci.yml#L124-L130))**: removido `continue-on-error: true` de `tsc --noEmit` e `eslint src/ --max-warnings 0`.
   - **Integridade do Prisma de Autoria ([editor-view.tsx](file:///C:/Users/rafae/.gemini/antigravity/scratch/el-orientador/apps/web/src/app/projetos/%5Bid%5D/editor/editor-view.tsx), [ui.tsx](file:///C:/Users/rafae/.gemini/antigravity/scratch/el-orientador/apps/web/src/components/ui.tsx))**: removido `DEFAULT_PRISM` que mentia `"100% Autoral"` quando a API estava offline (`FG2`); agora exibe estado honesto `"Registro de autoria indisponível"` com botão de retry.
   - **Proteção contra perda de texto no Editor (`FG3`, [editor-view.tsx](file:///C:/Users/rafae/.gemini/antigravity/scratch/el-orientador/apps/web/src/app/projetos/%5Bid%5D/editor/editor-view.tsx))**: adicionado backup automático em `localStorage` (`orientador_draft_${id}_${sid}`), restauração automática com aviso visual, `AlertBanner` acionável quando o salvamento falha, listener `beforeunload` e correção de stale closure (`selectedSectionIdRef` / `loadedSectionIdRef`).
   - **Honestidade epistemológica e escala no Mapa (`FG1` / `FE4`, [map-view.tsx](file:///C:/Users/rafae/.gemini/antigravity/scratch/el-orientador/apps/web/src/app/projetos/%5Bid%5D/mapa/map-view.tsx))**: adicionados selos `"Experimental · requer verificação"` em `core_thesis`, na Mesa de Confronto A×B e na seção de lacunas (*"Lacunas nas buscas feitas · Experimental"*); corrigida a fórmula de raio do grafo (`Math.sqrt(list.length) * 145`, teto `2200px`) e `minZoom={0.08}` para suportar até 300 nós sem corte.
   - **Estados de carregamento/erro e privacidade ([report-view.tsx](file:///C:/Users/rafae/.gemini/antigravity/scratch/el-orientador/apps/web/src/app/projetos/%5Bid%5D/relatorio/report-view.tsx), [advisor-share-view.tsx](file:///C:/Users/rafae/.gemini/antigravity/scratch/el-orientador/apps/web/src/app/orientador/%5Btoken%5D/advisor-share-view.tsx), [orientador/[token]/page.tsx](file:///C:/Users/rafae/.gemini/antigravity/scratch/el-orientador/apps/web/src/app/orientador/%5Btoken%5D/page.tsx))**: separado estado `loading` para não exibir falso vazio em `/relatorio`; removida identidade fictícia hardcoded `"Profa. Dra. Helena Costa"`; adicionado `robots: { index: false, follow: false }` e suporte a teclado (`Enter`/`Space`) nos parágrafos comentáveis.
   - **Design System, Header responsivo e limpeza de código morto**: eliminado código morto (`comment-panel.tsx`, `wordmark.tsx`, SVGs não usados de `public/`), corrigida colisão do `AppHeader` em zoom 200% (`720px`) e adicionados `GlobalAiChat`, `HomeCalendar` e `HomeOpportunities`.

4. **Correções Críticas de Backend e Persistência (`services/pipeline/app/`):**
   - Corrigido `PostgresRepo.update_document` ([repo.py](file:///C:/Users/rafae/.gemini/antigravity/scratch/el-orientador/services/pipeline/app/repo.py#L957-L960)), adicionado fallback `pypdf` para Python 3.15 ([jobs.py](file:///C:/Users/rafae/.gemini/antigravity/scratch/el-orientador/services/pipeline/app/jobs.py#L115-L128), [pdfmeta.py](file:///C:/Users/rafae/.gemini/antigravity/scratch/el-orientador/services/pipeline/app/pdfmeta.py#L42-L67)), limpador de marcadores em `parse_citation` ([bibliography.py](file:///C:/Users/rafae/.gemini/antigravity/scratch/el-orientador/services/pipeline/app/bibliography.py#L271-L279)) e persistência tripla de autenticação ([api.ts](file:///C:/Users/rafae/.gemini/antigravity/scratch/el-orientador/apps/web/src/lib/api.ts#L23-L94)).

---

## 4. Problemas Enfrentados, Causas Raízes e Soluções

### 4.1 Bugs Críticos Enfrentados Durante o Uso Real (Resolvidos)

| # | Problema Observado | Causa Raiz Exata | Solução Aplicada | Status |
|---|---|---|---|---|
| **1** | **`500 Internal Server Error` no upload de PDF** (`POST /projects/{id}/documents/upload`) | `upload_pdf` em [library.py:137](file:///C:/Users/rafae/.gemini/antigravity/scratch/el-orientador/services/pipeline/app/routers/library.py#L137) chamava `ctx.repo.update_document(doc["id"], storage_path=key)`, mas `PostgresRepo.update_document` em [repo.py:957](file:///C:/Users/rafae/.gemini/antigravity/scratch/el-orientador/services/pipeline/app/repo.py#L957) não incluía `"storage_path"` no conjunto `allowed`, lançando `ValueError: Campos não permitidos: {'storage_path'}`. (Os testes automatizados usavam `InMemoryRepo`, que não tinha essa restrição). | Adicionado `"storage_path"` ao conjunto `allowed` em `PostgresRepo.update_document` ([repo.py:957](file:///C:/Users/rafae/.gemini/antigravity/scratch/el-orientador/services/pipeline/app/repo.py#L957)). | **Resolvido e verificado** |
| **2** | **Falha na extração de páginas e metadados de PDF no Windows / Python 3.15** | `pymupdf 1.28.2` falhava ao importar a extensão C (`ImportError: DLL load failed while importing _extra`) no Python `3.15.2` durante `parse_pdf_detailed` e `extract_metadata`. | Implementado fallback automático para `pypdf.PdfReader` em [jobs.py](file:///C:/Users/rafae/.gemini/antigravity/scratch/el-orientador/services/pipeline/app/jobs.py#L115-L128), [pdfmeta.py](file:///C:/Users/rafae/.gemini/antigravity/scratch/el-orientador/services/pipeline/app/pdfmeta.py#L42-L67), [demo.py](file:///C:/Users/rafae/.gemini/antigravity/scratch/el-orientador/services/pipeline/app/demo.py#L35-L61) e [prototype/ingest.py](file:///C:/Users/rafae/.gemini/antigravity/scratch/el-orientador/prototype/ingest.py#L35-L46). | **Resolvido e verificado** (9 páginas e 15 citações extraídas do PDF real) |
| **3** | **`401 Unauthorized` na Etapa 3 de `/projetos/novo`** após criar projeto na Etapa 1 | 1) O token ficava apenas em `localStorage` (isolado por porta entre `:3000` e `:3105`).<br>2) `api.ts` chamava `clearToken()` automaticamente ao receber `401` em qualquer rota secundária (como `/assistant/chat`), limpando o `localStorage` de abas abertas.<br>3) A Etapa 3 mostrava erroneamente ícone verde `"Processamento concluído!"` mesmo quando `0 de 3` referências tinham sucesso, e não tinha botão de retry. | 1) Persistência tripla em [api.ts](file:///C:/Users/rafae/.gemini/antigravity/scratch/el-orientador/apps/web/src/lib/api.ts#L23-L94) (`localStorage` + `sessionStorage` + cookie `orientador_token` com `credentials: "include"` e `X-Auth-Cookie: 1`).<br>2) Removido `clearToken()` automático dentro de `api()` / `uploadDocumentPdf()`.<br>3) Adicionado `authTokenRef`, título de erro real e botão **"Tentar novamente"** na Etapa 3 de [novo/page.tsx](file:///C:/Users/rafae/.gemini/antigravity/scratch/el-orientador/apps/web/src/app/projetos/novo/page.tsx#L624-L740). | **Resolvido e verificado** (as 3 referências do projeto `605afac3...` foram importadas e dissecadas) |
| **4** | **Citações coladas com marcador de lista (`• LOVELL, Julia...`) interpretadas incorretamente** | A regex `_SURNAME_COMMA` em [bibliography.py:241](file:///C:/Users/rafae/.gemini/antigravity/scratch/el-orientador/services/pipeline/app/bibliography.py#L241) exige que a string comece com letra maiúscula (`^[A-ZÀ-Ý]`). Com `• ` no início, o autor não era reconhecido e virava título. | Remoção de marcadores iniciais (`•`, `·`, `-`, `*`, `1.`) tanto em `parse_citation` ([bibliography.py:277](file:///C:/Users/rafae/.gemini/antigravity/scratch/el-orientador/services/pipeline/app/bibliography.py#L277)) quanto em `addTextRefs` ([novo/page.tsx:193](file:///C:/Users/rafae/.gemini/antigravity/scratch/el-orientador/apps/web/src/app/projetos/novo/page.tsx#L193)). | **Resolvido e verificado** |

---

### 4.2 Problemas Arquiteturais e de Produto Identificados na Auditoria (Em Tratamento / Próximos Lotes)

1. **Monólitos de Frontend (Lote 3 do `REFACTOR-PLAN.md`):**
   - `editor-view.tsx` (~2.250 linhas), `map-view.tsx` (~1.400 linhas), `lib/api.ts` (~1.320 linhas) e `referencias/page.tsx` (~1.160 linhas) concentram chamadas de rede, estado complexo e múltiplos subcomponentes no mesmo arquivo, dificultando manutenção e testes unitários.
2. **Exportação Estática Desktop (`output: "export"`, `FE11`):**
   - As 7 rotas dinâmicas baseadas em path params (`/projetos/[id]/*` e `/orientador/[token]`) e as flags `cacheComponents: true` / `partialPrefetching: true` em `next.config.ts` são incompatíveis com `output: "export"` do Next.js sem migrar o roteamento para query string (`/projetos/arvore?id=...`) ou empacotar um servidor local junto ao binário desktop.
3. **Atalho `"Concluir sem perguntas"` na Árvore (`AUD-06`):**
   - Em `tree-view.tsx`, ainda existe um botão secundário que permite marcar uma etapa como `done` diretamente sem passar pelo diálogo do Gate Socrático nem exigir a justificativa de pulo (`skipped`).
4. **Edição do Problema de Pesquisa (`research_problem`, `AUD-07`):**
   - O backend suporta `PATCH /projects/{id}` com `research_problem`, mas o frontend ainda não expõe um campo para o aluno editar o problema de pesquisa após criar o projeto e disparar a marcação de etapas dependentes como `needs_review`.
5. **Implementação do Motor de Contrato no Backend e Frontend (`PRD-CONTRATO.md`):**
   - O modelo de dados (`SourceDocument`, `Contract`, `ContractItem`, `Evidence`, `Gap`, `ConfirmationEvent`) e os 5 componentes visuais compartilhados estão especificados e reconciliados em [PRD-CONTRATO.md](file:///C:/Users/rafae/.gemini/antigravity/scratch/el-orientador/docs/PRD-CONTRATO.md), aguardando o teste manual com edital real (§11 do PRD) para iniciar a implementação das migrações SQL e rotas FastAPI.
6. **Ausência de Suíte E2E Automatizada no Frontend (`FE13`):**
   - Enquanto o backend possui suíte `pytest`, o pacote `apps/web` ainda não possui testes Playwright/Vitest automatizados no CI (os 10 cenários E2E prioritários já estão desenhados em `REPORT.md`, §4 `FE13`).

---

## 5. Resumo do Estado Atual dos Projetos no Banco Local

| Projeto | ID | Usuário | Documentos / Referências | Trechos Verificados (`claims`) |
|---|---|---|---|---:|
| **O dragão em transe- A guerra do ópio e suas marcas na China** | `605afac3-ef51-44d1-a7df-6bf941d4e9c8` | `marxpao@gmail.com` | 1. `submissao-3174-arquivo-10007` (PDF, `extracted`)<br>2. *The Opium War: Drugs, Dreams and the Making of China* — Julia Lovell (2011)<br>3. *Sobre a China* — Henry Kissinger (2011) | **15** |
| **Guerra do ópio uma perspectiva materialista dialetica** | `dcc7f1c5-176e-486b-b544-3c02c98e2db5` | `demo@exemplo.com` | 1. `submissao-3174-arquivo-10007` (PDF, `extracted`) | **15** |

---

## 6. Índice de Documentos de Referência no Repositório

- [AGENTS.md](file:///C:/Users/rafae/.gemini/antigravity/scratch/el-orientador/AGENTS.md) — Regras inegociáveis do produto, postura do agente, gates `GP1`–`GP6` e comandos verificados.
- [docs/DOCUMENTO-MESTRE.md](file:///C:/Users/rafae/.gemini/antigravity/scratch/el-orientador/docs/DOCUMENTO-MESTRE.md) — Visão estratégica reconciliada (TCC, Proposta, Disciplinas e Contrato).
- [docs/PRD-CONTRATO.md](file:///C:/Users/rafae/.gemini/antigravity/scratch/el-orientador/docs/PRD-CONTRATO.md) — Especificação técnica e funcional do módulo Contrato.
- [docs/frontend-audit/REPORT.md](file:///C:/Users/rafae/.gemini/antigravity/scratch/el-orientador/docs/frontend-audit/REPORT.md) — Relatório completo da auditoria de frontend (`FE1`–`FE14` e `FG1`–`FG8`).
- [docs/frontend-audit/BACKLOG.md](file:///C:/Users/rafae/.gemini/antigravity/scratch/el-orientador/docs/frontend-audit/BACKLOG.md) — Backlog priorizado (`AUD-01` a `AUD-17`).
- [docs/frontend-audit/REFACTOR-PLAN.md](file:///C:/Users/rafae/.gemini/antigravity/scratch/el-orientador/docs/frontend-audit/REFACTOR-PLAN.md) — Plano de refatoração em lotes (Lotes 0 a 4).
- [docs/frontend-audit/SCREEN-INVENTORY.md](file:///C:/Users/rafae/.gemini/antigravity/scratch/el-orientador/docs/frontend-audit/SCREEN-INVENTORY.md) — Inventário de rotas, componentes, dependências e estado por tela.
