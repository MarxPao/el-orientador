# Handoff — Árvore de conceitos (Sprint 9)

Data: 2026-11-15 · Branch: `frontend-audit` · Nada desta feature foi commitado ainda.

## Contexto
A "árvore de progresso" atual (`services/pipeline/app/templates/tcc.json`) é um roteiro fixo de etapas, igual para todo aluno. A ideia original do dono do produto é uma **tech tree de conceitos no estilo Shogun 2**: tema → conceitos → conceitos necessários para entendê-los → seções que exigem esses conceitos.

Mockup aprovado: [`docs/design/arvore-conceitos/mockup.html`](design/arvore-conceitos/mockup.html) (desktop 1440 px e celular 390 px, dados ilustrativos).

## Decisões aprovadas pelo dono do produto
1. O roadmap atual não é apagado: vira a visão **"Roteiro e prazos"**. O item de menu passa a ser **"Árvore"**, com as visões "Conceitos" e "Roteiro e prazos".
2. Ligação de pré-requisito sugerida pela IA só entra com trecho verificado (`verify_quotes`) em que a definição de A usa B. Sem trecho, só o aluno cria. Toda sugestão nasce `suggested`; só `confirmed` bloqueia nós; rejeitadas ficam guardadas e não voltam.
3. Termo usado numa definição que nenhuma fonte define vira **ponto de busca** (nó pontilhado roxo), não conceito.
4. Gate socrático só é obrigatório nos conceitos que uma seção exige diretamente; os demais o aluno marca com um clique (registrado). Pular exige justificativa.
5. Projeto sem fontes mostra pontos de busca sugeridos a partir do tema.
6. Nós da última faixa ("O que escrever") são as **seções do editor**, sincronizadas.
7. Ramos: 2 a 4 ramos de tema (conceitos centrais escolhidos pelo aluno) + 1 ramo **Método** fixo.

## Desenho (resumo)
- Fundamentos no alto, conceito central embaixo de cada ramo, seções no pé. O avanço vai de cima para baixo; lendo de baixo para cima, vê-se o que falta para escrever cada seção.
- Estados: compreendido (borda oliva + ✓), disponível (preenchimento laranja), bloqueado (tracejado), ponto de busca (roxo pontilhado, itálico), ligação sugerida (linha roxa tracejada), revisar, pulado.
- Clicar num nó destaca o caminho em roxo (o que exige e o que libera); painel lateral com trechos verificados, "Requer", "Necessário para", "Marcar como compreendido" e "Explicar com minhas palavras".
- Celular: lista por seção, conceitos em ordem de dependência, cartão "Próximo para compreender".
- Máximo de ~30 nós visíveis: ramos recolhíveis.

## Roadmap

### Fase 1 — Dados e regras (backend) · EM ANDAMENTO
- [x] `db/migrations/011_concept_tree.sql`: `tree_branches`, `concept_prerequisites` (CHECK: IA exige `evidence_claim_id`; sem auto-ligação), `concept_mastery` (CHECK: pulo exige nota), `search_points`, `gate_attempts.concept_id` + CHECK de alvo único. **Não testada em Postgres real.**
- [x] `services/pipeline/app/concept_tree.py`: regras puras — `compute_states`, `compute_tiers`, `assign_branches`, `ancestors`, `creates_cycle`, `assert_prerequisite_allowed`, `section_paths`, `gate_required_concepts`, `validate_mastery_change`, `count_states`, `match_search_points`, `normalize_term`. **Sem testes ainda.**
- [ ] `tests/test_concept_tree.py`: testes das regras puras (estados derivados, só `confirmed` bloqueia, ciclo recusado, IA sem trecho recusada, rejeitada não volta, tiers, ramos, caminho "3 de 5", gate obrigatório, pulo sem motivo).
- [ ] `app/repo.py` (Protocol + `InMemoryRepo` + `PostgresRepo`): `create_concept` (created_by user, dedupe por rótulo), `get_claim`, `list/create/update/delete_branch`, `list/add/update_prerequisite`, `list/set/clear_mastery`, `list/add/update_search_point`. `list_concepts` passa a devolver `created_by`. `list_sections` já devolve `concept_ids`.
- [ ] `app/routers/concept_tree.py` registrado em `main.py`:
  - `GET /projects/{id}/concept-tree` (`accessible_project`; garante ramo Método de forma idempotente, como `GET /tree` faz) → `branches`, `concepts` (state, tier, branch_id, requires_gate, mastery_method), `prerequisites` (sem rejeitadas), `search_points` abertos, `sections` (caminho e contagem), `counts`.
  - `POST .../concepts` (resolve pontos de busca com o mesmo termo), `POST/PATCH/DELETE .../branches` (máx. 4 de tema; Método não se apaga), `POST .../prerequisites` (aluno → `confirmed`; 409 em ciclo), `PATCH .../prerequisites/{pid}` (confirmar/rejeitar com nota), `PUT .../concepts/{cid}/mastery` (`understood|skipped|none`; 409 se bloqueado ou se exige gate), `POST/PATCH .../search-points`.
  - Escritas com `owned_project`; erros de regra viram 409/422 com a mensagem em português.
- [ ] Testes de API no padrão de `tests/test_contract.py` + suíte completa (`python -m pytest services/pipeline/tests/`, hoje 340 passando).
- [ ] `docs/DECISIONS.md` (decisões acima), `docs/02-DATA-MODEL.md` e Sprint 9 em `docs/05-ROADMAP.md`.

Aceite: suíte verde; nenhuma ligação de IA salva sem trecho verificado; só `confirmed` bloqueia; pulo sem motivo recusado.

### Fase 2 — IA com evidência
- `prompts/suggest_search_points.md` (tema → termos; salvos como `search_points` origin `ai_theme`; `ai_usage_log`).
- `prompts/suggest_prerequisites.md`: a partir dos claims verificados de A, aponta conceitos/termos usados na definição, com trecho e página; conferido por `verify_quotes`; termo sem conceito → ponto de busca `ai_quote`.
- Na ingestão de fonte nova, `match_search_points` resolve pontos de busca automaticamente.
- Rodar avaliação de `docs/06-EVALUATION.md`.

### Fase 3 — Gate por conceito
- Variante de `prompts/socratic_gate.md`: o aluno explica o conceito com suas palavras, comparando com os trechos. Grava em `gate_attempts.concept_id`; aprovação grava mastery `method='gate'`.

### Fase 4 — Tela
- `apps/web/src/features/concept-tree/`: `layout.ts` (camadas determinísticas, testado com Vitest — primeiros testes do frontend), canvas React Flow com arestas ortogonais, painel, lista (celular e "Ver como lista").
- `/projetos/[id]/arvore` com visões `Conceitos` / `Roteiro e prazos`; renomear nav para "Árvore".
- `AsyncState` sem vazio falso (AUD-03), teclado entre nós, pré-requisito por combobox, ramos recolhíveis, alvos ≥ 44 px. Ler `apps/web/AGENTS.md` (Next 16 com breaking changes).

### Fase 5 — Integração e documentação
- Editor: conceitos da seção com estado. Mapa: link "Ver na árvore". Relatório: compreendidos por gate vs marcados, pulos com motivo, ligações rejeitadas.
- Atualizar `RESUMO-PROJETO.md §6`, `04-UX-SPEC.md` (tela 3), `DECISIONS.md`, `ROADMAP`.

## Observações
- Seguir `AGENTS.md`: mostrar plano antes de código grande, testes antes de declarar pronto, UI em pt-BR, código em inglês.
- `PostgresRepo` não é exercido pelos testes locais (só com `TEST_DATABASE_URL`).
- Usar as skills de design (`impeccable` etc.) na Fase 4; o `DESIGN.md` da raiz é a autoridade visual.
