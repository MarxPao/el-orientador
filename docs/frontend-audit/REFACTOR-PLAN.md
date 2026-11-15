# Plano de Refatoração de Frontend — El Orientador

> **Papel deste documento**: Plano executável derivado da auditoria independente na branch `frontend-audit` (commit `9825d7d`).
> **Legenda**: `[Verificado]` = constatado em código/execução na auditoria | `[Relatado]` = oriundo de docs do repositório | `[Hipótese]` = estimativa técnica sujeita à validação na execução.

---

## 1. Pré-trabalho Bloqueante (Antes de Qualquer Refatoração Maior)

Os itens abaixo violam gates bloqueantes (`FG1`, `FG2`, `FG3`, `FG8`) ou a confiabilidade do pipeline de build e devem ser resolvidos no **Lote 0**, em PR pequeno e isolado:

1. **`AUD-01` (`FG2`) — Remover `100% Autoral` sintético no editor** `[Verificado]`:
   - Remover `DEFAULT_PRISM` (`editor-view.tsx:118-127`) e o ramo `visible.length === 0` em `AuthorshipPrismBar` (`ui.tsx:354-360`).
   - Quando `GET /authorship` falhar ou estiver pendente (`authorship === null`), exibir estado explícito **"Registro de autoria indisponível"** com botão de recarregar — nunca `100% Autoral`, `0% IA` ou selo verde.
2. **`AUD-02` (`FG3`) — Blindar o Editor contra perda silenciosa** `[Verificado]`:
   - Salvar rascunho local por `(projectId, sectionId)` em `localStorage`/IndexedDB a cada `onUpdate` com timestamp.
   - Exibir `AlertBanner` persistente quando `PATCH /sections/{id}` falhar, manter botão "Reenviar rascunho", adicionar listener `beforeunload` com alterações pendentes, corrigir stale closure de `selectedSectionId` e remover a mutação de ref em render (`editor-view.tsx:160`).
3. **`AUD-03` (`FG8`) — Eliminar silenciamento de erros críticos** `[Verificado]`:
   - Remover os **19 `.catch(() => {}) / .catch(() => null)`** e o **`catch {}` vazio** em carregamentos iniciais de `/editor`, `/relatorio`, `/arvore`, `/mapa`, `/projetos`, `/referencias`, `/defesa` e `/orientador/painel`.
   - Separar estado `loading` de `empty` (ex.: `report-view.tsx:220` não pode exibir *"Nenhum relatório gerado"* antes da resposta da API).
4. **`AUD-04` (`FG1`) — Rótulos experimentais e linguagem cautelosa em `/mapa`** `[Verificado]`:
   - Adicionar selo explícito **"Experimental · requer verificação do pesquisador"** em normalização, relações sugeridas e detecção de lacunas (`docs/03-AI-PIPELINE.md:27-28`), remover tom factual em `core_thesis` sem evidência anexada e usar linguagem cautelosa nas lacunas (*"não encontrei nas buscas feitas"*).
5. **`AUD-10` — Destravar Quality Gate no CI** `[Verificado]`:
   - Corrigir os 17 erros + 1 warning de ESLint atuais e remover `continue-on-error: true` de `tsc --noEmit` e `eslint src/` em `.github/workflows/ci.yml:126,130`.

---

## 2. Classificação por Tela e Módulo Compartilhado

| Tela / Módulo | Linhas | Classificação | Destino no Beta Desktop | Justificativa Principal (`[Verificado]`) |
|---|---:|---|---|---|
| `app/page.tsx` | 13 | **MANTER** | Incluída | Redirecionamento simples; ajustar apenas destino query-string quando necessário. |
| `/entrar` (`entrar/page.tsx`) | 232 | **REFATORAR** | Opcional (condicional a `/capabilities`) | Funcional no fluxo; trocar `text-orange` (`line 86`), suportar modo desktop sem login ou API local em `127.0.0.1`, adicionar `data-testid`. |
| `/projetos` (`projetos/page.tsx`) | 296 | **REFATORAR** | Incluída | Remover falso `"Não iniciado"` (`line 72`) e `.catch(() => [])` em `advising-projects` (`line 87`); atualizar links para query-string. |
| `/projetos/novo` (`projetos/novo/page.tsx`) | 690 | **REFATORAR** | Incluída | Expor edição de `research_problem` (e pós-criação), remover 4 emojis (`lines 279,302,328,666`), eliminar `<main>` duplicado no `Suspense`, unificar dropzone de upload. |
| `/projetos/[id]/arvore` (`tree-view.tsx`, `gate-dialog.tsx`, `schedule-panel.tsx`) | 1090 | **REFATORAR** | Incluída | Remover atalho `"Concluir sem perguntas"` (`tree-view.tsx:495-518`), exigir justificativa no pulo pelo `GateDialog`, adotar lista vertical no mobile em vez de scroll horizontal (`line 333`), remover emoji `🔒`, corrigir silêncio em `schedule-panel.tsx:32` e alinhar cores de nós à spec. |
| `/projetos/[id]/mapa` (`map-view.tsx`) | 1393 | **REESCREVER** | Incluída | Monólito de 1393 linhas com duplicação da bancada de PDF (`editor-view`), violações de `FG1`/`FE1`, explosão espacial do layout circular (`300` nós = `28.800px` cortado em `scale(0.5)`), ocultação do grafo no mobile (`hidden md:block`) e visualizador PDF via `Blob` único. |
| `/projetos/[id]/referencias` (`referencias/page.tsx`) | 1168 | **REFATORAR** (com quebra em submódulos) | Incluída | Dividir em componentes menores (busca repositórios, CrossRef, ingestão PDF, tabela), remover emojis `📄`/`📝`, substituir `confirm()` nativo por modal acessível, corrigir overflow `+0.4px` em `390px` e botões `<44px`. |
| `/projetos/[id]/editor` (`editor-view.tsx`) | 2221 | **REESCREVER** | Incluída | Maior concentração de falhas críticas (`FG2`, `FG3`, `FG8`, 4 erros ESLint, `Validador de Autoria` no `aria-label:917`, `localStorage`/recuperação ausentes, 2221 linhas acoplando Tiptap + comentários + versões + Prisma + dissecação PDF). |
| `/projetos/[id]/defesa` (`defesa/page.tsx`) | 583 | **REFATORAR** | Incluída | Remover `text-orange` (`lines 223,512,521`), corrigir `role="button"` sem `Space` (`lines 212,242`), remover `.catch(() => {})` (`line 71`), preparar suporte à checagem de `/capabilities`. |
| `/projetos/[id]/relatorio` (`report-view.tsx`) | 511 | **REFATORAR** | Incluída | Corrigir falso estado vazio durante carregamento (`line 220`), remover `.catch(() => ({ nodes: [], edges: [] }))` (`line 103`), ocultar botão de share web quando em modo desktop (`NEXT_PUBLIC_DESKTOP`). |
| `/orientador/painel` (`orientador/painel/page.tsx`) | 566 | **REMOVER-ADIAR** (fora do beta desktop) | **Excluída do beta desktop** | Conforme escopo de produto, fica apenas no build web institucional. Quando mantida na web: corrigir `set-state-in-effect` (`line 105`), `bg-card` (`line 54`), 4 `text-orange`, emojis `⚠`/`💬`, links `<44px` e falso estado vazio em erro (`orientador_painel__erro__1440.png`). |
| `/orientador/[token]` (`advisor-share-view.tsx`) | 679 | **REMOVER-ADIAR** (fora do beta desktop) | **Excluída do beta desktop** | Exige rota dinâmica `[token]` incompatível com `output: "export"` do beta desktop e não possui revogação/`noindex`. Na web: remover `"Profa. Dra. Helena Costa"` (`lines 79-80`), adicionar `robots: noindex`, corrigir 8 erros ESLint e parágrafos clicáveis inacessíveis (`lines 521-540`). |
| `components/comment-panel.tsx` | 299 | **REMOVER** | Removido | Código morto (`0` importadores) com 2 erros de ESLint; unificar comentários em módulo compartilhado de `features/comments/`. |
| `components/wordmark.tsx` | 12 | **REMOVER** | Removido | Wrapper morto (`0` importadores). |
| `public/{file,globe,next,vercel,window}.svg` | — | **REMOVER** | Removido | 5 ativos residuais do template inicial Next.js sem uso em `src/`. |
| `components/app-header.tsx` | 233 | **REFATORAR** | Incluída | Quebra com sobreposição em `720px`/zoom 200% (`projetos__zoom200__720.png`); ajustar breakpoint (`lg:`) e alvos `>= 44px`. |
| `components/beta-feedback-dialog.tsx` | 321 | **REFATORAR** | Incluída | Trocar `font-serif` inexistente por `font-serif-academic` (`lines 94,107`), remover `text-orange` (`line 125`), aumentar botão fechar para `44px`. |
| `components/ui.tsx` | 399 | **REFATORAR** | Incluída | Corrigir `AuthorshipPrismBar` (`line 354`), centralizar tokens CSS em vez de hex soltos, unificar tabela `STATUS_LABELS`. |
| `lib/api.ts` | 1281 | **REFATORAR** (modularizar + OpenAPI) | Incluída | Quebrar por domínio (`api/client.ts`, `api/projects.ts`, `api/editor.ts`, `api/map.ts`, `api/types.generated.ts`), parametrizar URL/porta local desktop, integrar `/capabilities` e abort/timeout padrão. |

---

## 3. Arquitetura-Alvo de Frontend `[Hipótese]`

```
apps/web/src/
├── app/                         # Apenas cascas finas de roteamento App Router
│   ├── entrar/page.tsx
│   ├── projetos/page.tsx
│   ├── projetos/novo/page.tsx
│   ├── projeto/                 # Rotas estáticas por query string (?id=...) para output: "export"
│   │   ├── arvore/page.tsx
│   │   ├── mapa/page.tsx
│   │   ├── referencias/page.tsx
│   │   ├── editor/page.tsx
│   │   ├── defesa/page.tsx
│   │   └── relatorio/page.tsx
│   └── (web-only)/orientador/... # Isolado por build flag quando desktop=false
├── features/
│   ├── auth/                    # Sessão web vs desktop local + /capabilities provider
│   ├── projects/                # Lista, criação, edição de research_problem
│   ├── tree/                    # ReactFlow árvore + lista mobile + GateDialog + cronograma
│   ├── map/                     # Grafo escalável + Mesa A×B + Lacunas + rótulos Experimentais
│   ├── pdf-workbench/           # Componente único de upload, status OCR e visualizador de PDF com página
│   ├── references/              # Busca local, CrossRef, repositórios e exportação BibTeX
│   ├── editor/                  # Tiptap isolado + rascunho offline (IndexedDB/localStorage) + Prisma + IA
│   ├── comments/                # Comentários ancorados compartilhados
│   ├── defense/                 # Simulador de banca
│   └── report/                  # Relatório formal + histórico de IA
├── shared/
│   ├── api/                     # client.ts (127.0.0.1 / env / retry / timeout) + openapi.d.ts gerado
│   ├── state/async-state.ts     # Tipo discriminado AsyncState<T> (loading | ready | empty | error)
│   ├── design-system/           # tokens.css únicos (sem hex espalhados) + ui.tsx acessível
│   └── a11y/                    # Hooks de foco, prefers-reduced-motion e atalhos
└── e2e/                         # Playwright (8–12 fluxos críticos) + Vitest unitário
```

**Regras arquiteturais da nova base**:
1. **Nenhum componente > 250 linhas**: lógica de rede e persistência local extraída para hooks (`useProjectEditor`, `useDraftPersistence`, `useCapabilities`).
2. **Contratos gerados**: `openapi-typescript` a partir do schema FastAPI em `services/pipeline`, zerando divergências manuais como `Record<string, unknown>` em `AdvisorReport` ou status implícitos de árvore.
3. **Sem estado implícito**: toda tela consome `AsyncState<T>`; componentes puros nunca inferem `empty` quando `data === null`.
4. **Roteamento dual-safe**: migrar URLs internas `/projetos/[id]/<subtela>` para `/projeto/<subtela>?id=<id>` dentro de `<Suspense>`, compatível nativamente com `output: "export"` e desktop sem servidor Node.

---

## 4. Ordem de Execução em Lotes

| Lote | Escopo & Tarefas | Dependências | Critério de Aceite Verificável | Tam. `[Hipótese]` | Riscos |
|---|---|---|---|---|---|
| **Lote 0: Bloqueantes P0 & CI** | `AUD-01`, `AUD-02`, `AUD-03`, `AUD-04`, `AUD-10` (corrigir `DEFAULT_PRISM`, rascunho local + banner no editor, limpar 20 catches silenciosos, selo `Experimental` em `/mapa`, zerar 18 problemas ESLint e ligar gates no CI) | Nenhuma (requer apenas alinhamento de copy para rótulos `Experimental`) | 1. `npm run lint -- --max-warnings 0` e `tsc --noEmit` passam.<br>2. API desligada em `/editor`, `/relatorio`, `/arvore`, `/mapa`, `/projetos` exibe `AlertBanner` e **"Indisponível"** no Prisma (0 falsos `"100%"` / `"Salvo"`).<br>3. Digitação offline persiste após reload. | **M** | Baixo. Alterações cirúrgicas podem tocar trechos que serão modulados no Lote 4/5, mas mitigam risco imediato de perda de dados e mentira na UI. |
| **Lote 1: Fundação (API, Design System, Header & A11y base)** | `AUD-11`, `AUD-13`, `AUD-14` parcial, `AUD-15` limpeza: remover código morto (`comment-panel`, `wordmark`, SVGs), gerar tipos OpenAPI, consumir `/capabilities`, centralizar tokens CSS (após decisão de paleta do PO), eliminar `text-orange` e emojis, corrigir `AppHeader` a `720px`/zoom 200%, `prefers-reduced-motion`, alvos `>=44px` | Decisões PO #1 (paleta) e #2 (`--available`/`--gap`) | 1. Busca estática retorna `0` `text-orange`, `0` emojis em JSX, `0` hex fora de `tokens.css`, `0` `<button>`/`<a>` interativos `<44px` nos controles principais.<br>2. Header a `720px` e `390px` sem sobreposição ou overflow.<br>3. Banner exibido quando `/capabilities` indica `llm: false`. | **M** | Médio. Mudança visual global exige conferência de contraste WCAG em todos os pares antes de avançar. |
| **Lote 2: Compatibilidade Estática Desktop (`output: "export"`)** | `AUD-05`, `AUD-08` exclusão desktop: remover `cacheComponents`/`partialPrefetching`, migrar 5 subrotas de `[id]` para `/projeto/<tela>?id=...` com `useSearchParams`, isolar `/orientador/*` para build web-only, configurar `API_URL` para `127.0.0.1` + handshake de porta/token | Lote 1 (`shared/api`), Decisões PO #3 (shell/auth local) e #4 (build desktop vs web) | `NEXT_PUBLIC_DESKTOP=1 npx next build` com `output: "export"` gera pasta `out/` com exit code `0`, zero erros de `generateStaticParams`, e navegação entre telas funciona servindo `out/` estaticamente contra API local em `127.0.0.1`. | **M** | Médio. Quebra de links antigos `/projetos/[id]/...` (se houver histórico salvo/bookmarks, criar redirecionamento apenas na versão web se necessário). |
| **Lote 3: Árvore, Gate Socrático & `research_problem`** | `AUD-06`, `AUD-07`, `AUD-14` (`tree-view` mobile): remover `"Concluir sem perguntas"`, forçar justificativa no `GateDialog` para pulo, criar edição de `research_problem` com recálculo/estado `needs_review` (coordenado com backend), trocar scroll horizontal mobile por lista vertical navegável por teclado | Lote 1 e Lote 2; endpoint/regra de backend para invalidar nós ao mudar `research_problem` | 1. Nenhuma etapa com gate muda para `done`/`skipped` sem `GateDialog`.<br>2. Editar `research_problem` marca nós impactados como `Revisar` na árvore.<br>3. `390px` exibe lista vertical sem overflow horizontal; navegação por teclado opera árvore e cronograma. | **M** | Baixo-Médio. Exige pequena coordenação com contrato do backend (`PATCH /projects/{id}`). |
| **Lote 4: Bancada de PDF, Mapa de Conhecimento & Referências** | `AUD-12`, `AUD-15` (`map-view` 1393 linhas + `referencias` 1168 linhas): unificar `features/pdf-workbench`, paginar/otimizar PDF longo, substituir raio circular explosivo do Mapa por layout compacto (dagre/agrupado) + `minZoom={0.05}` + visão acessível mobile (`390px`), quebrar `referencias` e substituir `confirm()` nativo | Lote 1 e Lote 2; Decisão PO #6 (PDF grande) | 1. Benchmark sintético com `100` e `300` nós no `MapView` cabe em viewport no `fitView` com frame `<= 50 ms` (ou modo agrupado/lista virtualizada).<br>2. `referencias` em `390px` com `overflowX === 0`.<br>3. Nenhuma tela/arquivo `> 300` linhas em `map/` ou `references/`. | **G** | Alto. Requer escolha de algoritmo de layout de grafo (dagre/elk/agrupamento) e solução de renderização PDF para 200+ páginas no desktop. |
| **Lote 5: Reescrita Modular do Editor & Relatório** | `AUD-09`, `AUD-15` (`editor-view` 2221 linhas): decompor em `features/editor/*` (Tiptap, Autosave/Offline queue com IndexedDB, Gradiente IA, Prisma de Autoria, Comentários, Versões, Export DOCX/LaTeX), corrigir `aria-label` (`"Validador de Autoria"`), consolidar `/relatorio` com estados reais e ocultar compartilhamento no desktop | Lote 0, Lote 1, Lote 2 e módulo compartilhado `pdf-workbench` do Lote 4 | 1. Zero arquivos `> 250` linhas em `features/editor/`.<br>2. Documento sintético de 15.000 palavras mantém digitação responsiva e undo/redo íntegro.<br>3. `export DOCX/LaTeX` e recuperação offline validados.<br>4. Zero ocorrências de `"validador"`/`"forense"`. | **G** | Alto. Editor concentra Tiptap, estado concorrente e integridade de texto do aluno; exige cobertura Playwright dedicada no mesmo PR. |
| **Lote 6: Web-Only Orientador + Suíte E2E Mínima (FE13)** | `AUD-08`, `AUD-16`: corrigir `/orientador/painel` e `/orientador/[token]` (remover `"Helena Costa"`, adicionar `noindex` + revogação se backend suportar, corrigir a11y de cliques em parágrafos); implantar Vitest + Playwright com os **10 cenários críticos** e `data-testid` estáveis | Lotes 3, 4 e 5 | 1. Todos os 10 cenários E2E verdes contra build estático + API de teste (`InMemoryRepo` ou Postgres descartável).<br>2. Build web passa `npm run lint`, `tsc --noEmit` e auditoria `axe-core` sem erros críticos/sérios. | **M** | Médio. Fluxo de PDF real nos testes depende de correção do ambiente Python/PyMuPDF (Python 3.12/3.13 ou wheel compatível para 3.15 no backend). |

---

## 5. Decisões que Exigem o Dono do Produto (PO) Antes de Iniciar

| # | Tópico | Opções / Conflito Observado `[Verificado]` | Impacto na Refatoração |
|---|---|---|---|
| **D1** | **Identidade visual oficial: Manual v2 (`#4B2A7B` roxo) vs Proposta do Prompt (`#C0392B` Rojo tinta / `#EE8A2E` Naranja sol / `#FAF6EF` Papel)** | `globals.css` implementa Manual v2 (roxo `#4B2A7B`, papel `#F6EEDC`, oliva `#5F6E2F`); o briefing da auditoria descreve Rojo tinta `#C0392B` + Naranja sol `#EE8A2E` + proporção `70/18/7/4/1` + 1 botão vermelho por tela. | Define `tokens.css` do Lote 1 e todos os contrastes WCAG (em ambos os casos, laranja jamais pode ser texto: `2.58:1` vs `2.35:1`). |
| **D2** | **Cores de status da Árvore (`--available` e `--gap`)** | `globals.css:28-29` atribui `--purple` (`#4B2A7B`) a ambos `--available` e `--gap`, contrariando `docs/04-UX-SPEC.md` e o contexto da marca (`disponível = laranja`, `lacuna = vermelho pontilhado`). | Sem esta definição, usuário não distingue visualmente etapa disponível de lacuna apenas pela cor/borda. |
| **D3** | **Arquitetura Desktop e Autenticação Local (`127.0.0.1`)** | `lib/api.ts` usa `localStorage` + `http://localhost:8000`; `docs/OPEN_QUESTIONS.md:7` cita `httpOnly` cookies; `output: "export"` desktop rodará em shell local (Tauri/Electron/PyWebView?) com porta dinâmica? | Define se o desktop terá login real ou token efêmero injetado pelo processo pai em `127.0.0.1`, além do armazenamento seguro (não deixar JWT cru em `localStorage` se houver alternativa). |
| **D4** | **Empacotamento de `/orientador/*` fora do Beta Desktop** | `/orientador/[token]` e `/orientador/painel` convivem no mesmo `apps/web/src/app`. Sem build condicional (`NEXT_PUBLIC_DESKTOP`), `[token]` quebra `output: "export"`. | Decidir entre mover `/orientador/*` para app web separado ou excluir via script/config no pipeline de build desktop. |
| **D5** | **Regra ao editar `research_problem` (`AUD-07`)** | Hoje nenhuma tela permite editar `research_problem`; `PATCH /projects/{id}` existe no backend, mas não marca nós como `needs_review`. | Definir com backend: mudar o problema deve invalidar automaticamente todas as etapas `done`/`skipped` ou apenas nós dependentes específicos? |
| **D6** | **Visualizador de PDF para obras de 200+ páginas (`AUD-12`)** | `map-view.tsx` e `editor-view.tsx` baixam o PDF inteiro via `res.blob()` e abrem em `<iframe blob:>`, sem controle fino de navegação para um trecho/página específica vindo de citação do mapa ou editor. | Decidir se o visualizador continuará nativo do WebView/browser (`#page=N` via URL autenticada/streaming sem carregar Blob todo) ou se adotará `pdfjs-dist` no Lote 4 (impacto direto no bundle). |

---

## 6. Critério de Pronto da Refatoração

A refatoração será considerada apta para reauditoria apenas quando:
1. Todos os **8 gates (`FG1`–`FG8`)** passarem `[Verificado]` em execução real (incluindo API offline e queda durante escrita no editor).
2. `NEXT_PUBLIC_DESKTOP=1 next build` com `output: "export"` gerar bundle estático completo sem erros.
3. `tsc --noEmit`, `eslint --max-warnings 0`, Vitest e os **8–12 cenários Playwright** rodarem sem `continue-on-error: true` no CI.
4. Varredura `axe-core` + inspeção em `390px`, `720px` (zoom 200%) e `1440px` não apresentar violações críticas/sérias ou quebra de header.
