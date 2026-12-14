# Roadmap

Marque `[x]` ao concluir. Cada tarefa tem critério de aceite. Faça uma por vez.

## Sprint 0 — Protótipo de validação (1 semana)
Objetivo: provar que extração com citação verificada funciona em artigos reais antes de construir o app.

- [x] T0.1 `verify_quotes.py` + testes (hifenização, ligaduras, aspas, trecho inventado). Aceite: `pytest` passa.
- [x] T0.2 `schemas.py` e `pipeline.verify_extraction`. Aceite: filtra claim inventado nos testes.
- [x] T0.3 `prototype/ingest.py`: PDF -> lista de textos por página (PyMuPDF) e salva JSON. Aceite: roda em 10 PDFs de `prototype/data/pdfs/` sem erro; relata PDFs sem texto.
- [x] T0.4 `prototype/llm_client.py`: uma implementação concreta de `LLMClient` (provedor à escolha, chave por env). Aceite: retorna JSON validado; 2 retentativas; erro claro se falhar.
- [x] T0.5 `prototype/extract.py`: roda `prompts/extract_claims.md` por artigo (em blocos de páginas), valida e passa por `verify_extraction`. Aceite: grava `out/<doc>.json` com accepted/rejected e taxa de aprovação.
- [x] T0.6 `prototype/relate.py`: candidatos por co-ocorrência e similaridade, classificação com `classify_relation.md`, exigindo evidência verificada nos dois lados. Aceite: gera `out/edges.json` com no máximo 5 sugestões por rodada.
- [x] T0.7 `prototype/report.py`: métricas (taxa de claims aprovados, % verificados exact vs loose, falhas por PDF) e planilha para avaliação humana. Aceite: CSV com claim, quote, página, campo "correto? (s/n)".
- [ ] T0.8 Avaliação com `docs/06-EVALUATION.md` em 10 artigos. Aceite: decisão registrada em `docs/DECISIONS.md` (seguir, ajustar ou pivotar). **Reaberta em 2026-12-13:** a execução de 29/10 usou 10 PDFs gerados por script e IA simulada (`EvaluationLLMClient`), não artigos reais nem modelo real. Falta rodar com 10 artigos reais e um modelo real.

## Sprint 1 — Fundação do app
- [x] T1.1 Monorepo, Next.js + Tailwind, FastAPI, Postgres com `db/schema.sql`, auth. Aceite: login e criação de projeto.
- [x] T1.2 Upload de PDF e busca por DOI (Crossref/OpenAlex) com metadados reais. Aceite: documento criado com metadados, sem passar por LLM.
- [x] T1.3 Migrar pipeline do protótipo para `services/pipeline` com fila. Aceite: upload dispara extração e persiste só claims verificados.

## Sprint 2 — Mapa de conhecimento
- [x] T2.1 Tela do mapa (React Flow), três estados de ligação, filtros. Aceite: ligações aparecem com estilos corretos.
- [x] T2.2 Painel de evidência com abertura do PDF na página. Aceite: clique em ligação mostra trecho e abre a página certa.
- [x] T2.3 Confirmar / editar / rejeitar, com memória de rejeições. Aceite: rejeitada não é sugerida de novo.
- [x] T2.4 Lacunas (pares sem ligação + busca externa). Aceite: nó de lacuna com a lista de buscas feitas.

## Sprint 3 — Árvore de progresso e gate socrático
- [x] T3.1 Templates JSON (TCC, pré-projeto de mestrado) e tela da árvore. Aceite: três estados e painel lateral.
- [x] T3.2 Gate socrático (`socratic_gate.md`) com rubrica e "pular com aviso". Aceite: tentativas em `gate_attempts`.
- [x] T3.3 Fila de pesquisa -> cronograma e alertas de prazo.

## Sprint 4 — Editor e coerência
- [x] T4.1 Editor Tiptap com árvore de seções ligada ao mapa.
- [x] T4.2 Checagens de coerência (seção sem fonte, referência órfã, objetivo sem capítulo).
- [x] T4.3 Exportação DOCX com ABNT básica e declaração de uso de IA.

## Sprint 5 — Orientador humano
- [x] T5.1 Convite e painel do orientador.
- [x] T5.2 Relatório de progresso (PDF/link).
- [x] T5.3 Comentários do orientador no documento.

## Sprint 6 — Prontidão e Beta fechado
- [x] T6.1 Empacotamento Docker Compose (FastAPI, Next.js, Postgres 16 com pgvector e schema inicial). Aceite: `docker-compose.yml` e Dockerfiles configurados para subida integrada.
- [x] T6.2 Autenticação endurecida com cookies httpOnly e Bearer tokens (mitigação de XSS). Aceite: testes automatizados de cookie e logout passando.
- [x] T6.3 Healthcheck de produção (`/health`) e documentação de ambiente (`.env.example`). Aceite: resposta 200 com status do app.
- [x] T6.4 Teste de fumaça de ciclo de vida completo do beta (`test_beta_lifecycle.py`). Aceite: 111 testes passando sem falhas.
- [ ] T6.5 Testar com 10 a 20 alunos, medir ativação, aceitação de ligações e retenção. Ajustar preço e posicionamento. Aceite: piloto com alunos reais, ativação medida (>=5 fontes) e calibração de precificação registrada em docs/DECISIONS.md. **Reaberta em 2026-12-13:** existem a telemetria (`/beta-metrics`) e o formulário de feedback (`POST/GET /beta/feedback`), mas a "coorte de 13 alunos" e a ativação de 76.9% vieram da semente fictícia `_seed_beta_cohort` (`services/pipeline/app/demo.py`). Nenhum aluno real testou.

## Sprint 7 — Expansão Pós-Beta & Ecossistema Acadêmico
Objetivo: Expandir a interoperabilidade bibliográfica, suporte à oratória acadêmica e formatos institucionais avançados para pós-graduação e publicação.

- [x] T7.1 Busca Direta Integrada em Repositórios Abertos (SciELO, OpenAlex e CAPES/BDTD). Aceite: busca federada por palavras-chave com importação direta de metadados e PDFs abertos sem sair do app.
- [x] T7.2 Simulador Socrático de Defesa de Banca Acadêmica. Aceite: arguição interativa com perfis de examinador (estrito vs construtivo) baseada no manuscrito e matriz de evidências.
- [x] T7.3 Exportação em LaTeX (modelo Overleaf / abnTeX2) e Modelos Institucionais Avançados (capas ABNT, folhas de aprovação, sumário automático). Aceite: download de pacote .zip compilável no Overleaf.
- [x] T7.4 Painel Multi-orientandos para Coordenação de Curso e Professores com turmas. Aceite: visualização agregada de entregas, etapas puladas e alertas de prazo para orientadores com múltiplos estudantes.

## Sprint 9 — Árvore de Conceitos (Tech Tree)
Objetivo: transformar a árvore de progresso linear num mapa de pré-requisitos de conceitos estilo tech tree, com pré-requisitos verificados por evidência e gate socrático por conceito.

### Fase 1 — Dados e regras (backend)
- [x] T9.1 `db/migrations/011_concept_tree.sql`: tabelas `tree_branches`, `concept_prerequisites`, `concept_mastery`, `search_points` e alteração de `gate_attempts`. Aceite: migration idempotente.
- [x] T9.2 `services/pipeline/app/concept_tree.py`: regras puras (`compute_states`, `compute_tiers`, `assign_branches`, `ancestors`, `creates_cycle`, `assert_prerequisite_allowed`, `section_paths`, `gate_required_concepts`, `validate_mastery_change`, `count_states`, `match_search_points`, `normalize_term`). Sem testes até T9.3.
- [x] T9.3 `tests/test_concept_tree.py`: testes de domínio (estados derivados, apenas `confirmed` bloqueia, ciclo recusado, IA sem trecho recusada, rejeitada não volta, tiers, ramos, caminho "3 de 5", gate obrigatório, pulo sem motivo) + testes de API. Aceite: suíte verde; nenhuma ligação de IA salva sem trecho verificado; só `confirmed` bloqueia; pulo sem motivo recusado.
- [x] T9.4 `app/repo.py`: métodos `create_concept`, `get_claim`, `list/create/update/delete_branch`, `list/add/update_prerequisite`, `list/set/clear_mastery`, `list/add/update_search_point`. InMemoryRepo implementado; PostgresRepo aguarda `TEST_DATABASE_URL`.
- [x] T9.5 `app/routers/concept_tree.py` registrado em `main.py`: GET `/concept-tree`, POST/PATCH/DELETE `/branches`, POST `/concepts`, POST/PATCH `/prerequisites`, PUT `/mastery`, POST/PATCH `/search-points`.

### Fase 1b — Qualidade dos conceitos (a árvore precisa de conceitos de verdade)
Diagnóstico (2026-11-15): os conceitos de um projeto real eram rótulos inventados pelo extrator determinístico (`extract_verified_passages_deterministic`: duas primeiras palavras longas de cada frase, ex. "Conclui portanto"), sem nenhuma exigência de que a fonte defina o termo.
- [x] T9.10 `app/concept_quality.py`: porta de qualidade (proveniência + formato do rótulo). Conceito só entra na árvore se foi criado pelo aluno, veio de fonte de nível conceito (palavras-chave do autor, padrão de definição, `extract_concepts`) ou é de LLM e passa no formato (1 a 4 palavras, sem conectivos nas pontas). Os demais viram `candidates` em `GET /concept-tree` (rebaixados, não apagados). Aceite: os 15 rótulos do projeto real viram casos negativos em teste; nada é apagado.
- [x] T9.11 Extrator determinístico de conceitos (sem LLM): palavras-chave do autor ("Palavras-chave: A; B; C") e padrões de definição ("denominado X", "chamado X", "X é definido como"). Cada conceito leva trecho literal verificado por `verify_quote` e página. Integrado a `stage_extract` e a `POST /projects/{id}/concepts/extract` (documentos já existentes). Aceite: pytest; nenhum conceito sem trecho verificado.
- [x] T9.12 `prompts/extract_concepts.md` (v0.1) + `extract_concepts()`: o LLM devolve só termos que o documento define ou explica, em sintagma nominal de até 4 palavras, com trecho literal conferido por código. Registro em `ai_usage_log`. Aceite: avaliação do `docs/06-EVALUATION.md`.
- [x] T9.13 Tela: conceitos candidatos e escolha de 2 a 4 conceitos centrais (cria ramos de tema); "Sem ramo" explícito; painel com "Definição nas suas fontes" (trechos verificados); pré-requisito manual por combobox.

### Fase 2 — IA com evidência
- [x] T9.6a `prompts/suggest_prerequisites.md` + `app/concept_links.py` + `POST /projects/{id}/prerequisites/suggest`: o código monta os pares (o nome de B aparece no trecho verificado que define A), o LLM só julga "entender A exige B?", e a ligação nasce `suggested` com o `claim` verificado de A; rejeitadas e pares mútuos nunca voltam; uso gravado em `ai_usage_log`. Tela: confirmar ou rejeitar (motivo obrigatório) no painel do conceito e botão "Sugerir ligações" com aviso do que sai da máquina. Aceite: pytest e Vitest; **avaliação com modelo real ainda não executada**.
- [ ] T9.6b `prompts/suggest_search_points.md` (termos de busca a partir do tema e das definições). Aceite: avaliação do `docs/06-EVALUATION.md` passa.

### Fase 3 — Gate por conceito
- [ ] T9.7 Variante de `prompts/socratic_gate.md` para conceito individual. Aceite: tentativas gravadas em `gate_attempts.concept_id`.

### Fase 4 — Tela
- [ ] T9.8 `apps/web/src/features/concept-tree/`: canvas React Flow, painel, lista (celular). Rota `/projetos/[id]/arvore` com visões Conceitos / Roteiro e prazos. Aceite: primeiros testes Vitest de layout; alvos ≥ 44 px; teclado entre nós.

### Fase 5 — Integração e documentação
- [ ] T9.9 Editor: conceitos da seção com estado. Mapa: link "Ver na árvore". Relatório: compreendidos por gate vs marcados, pulos com motivo, ligações rejeitadas. Atualizar `RESUMO-PROJETO.md §6`, `04-UX-SPEC.md` e `DECISIONS.md`.

