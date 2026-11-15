# Inventário de Frontend — El Orientador (`apps/web`)

> **Escopo**: Auditoria independente (Fase 1 e Fase 3) na branch `frontend-audit` (commit `9825d7d`).
> **Legenda**: `[Verificado]` = observado diretamente em código, comando ou navegador | `[Relatado]` = oriundo de docs/commits | `[Hipótese]` = a validar.

---

## 1. Rotas em `apps/web/src/app/` `[Verificado]`

O frontend possui **12 arquivos `page.tsx`** (`5` estáticos sem parâmetros dinâmicos e `7` dinâmicos via `[id]` ou `[token]`), além de [layout.tsx](file:///C:/Users/rafae/.gemini/antigravity/scratch/el-orientador/apps/web/src/app/layout.tsx), [globals.css](file:///C:/Users/rafae/.gemini/antigravity/scratch/el-orientador/apps/web/src/app/globals.css) e 4 arquivos `.woff2` em `fonts/`. No `next build` com `cacheComponents: true` e `partialPrefetching: true`, o Next.js 16.4.3 emitiu 15 entradas de rota (`7` `○` estáticas + `7` `◐` partial prerender dinâmicas + `/_not-found`).

| Rota | Arquivo | Params Dinâmicos | Server vs Client Component | Linhas (`page.tsx` + view) |
|---|---|---|---|---|
| `/` | [page.tsx](file:///C:/Users/rafae/.gemini/antigravity/scratch/el-orientador/apps/web/src/app/page.tsx) | Não | Client (`"use client"`) | 13 |
| `/entrar` | [entrar/page.tsx](file:///C:/Users/rafae/.gemini/antigravity/scratch/el-orientador/apps/web/src/app/entrar/page.tsx) | Não | Client (`"use client"`) | 232 |
| `/projetos` | [projetos/page.tsx](file:///C:/Users/rafae/.gemini/antigravity/scratch/el-orientador/apps/web/src/app/projetos/page.tsx) | Não | Client (`"use client"`) | 296 |
| `/projetos/novo` | [projetos/novo/page.tsx](file:///C:/Users/rafae/.gemini/antigravity/scratch/el-orientador/apps/web/src/app/projetos/novo/page.tsx) | Não | Client (`"use client"`) | 690 |
| `/projetos/[id]/arvore` | [arvore/page.tsx](file:///C:/Users/rafae/.gemini/antigravity/scratch/el-orientador/apps/web/src/app/projetos/[id]/arvore/page.tsx) + [tree-view.tsx](file:///C:/Users/rafae/.gemini/antigravity/scratch/el-orientador/apps/web/src/app/projetos/[id]/arvore/tree-view.tsx) | `[id]` (`await params`) | Server wrapper (`Suspense`) → Client | 15 + 589 |
| `/projetos/[id]/mapa` | [mapa/page.tsx](file:///C:/Users/rafae/.gemini/antigravity/scratch/el-orientador/apps/web/src/app/projetos/[id]/mapa/page.tsx) + [map-view.tsx](file:///C:/Users/rafae/.gemini/antigravity/scratch/el-orientador/apps/web/src/app/projetos/[id]/mapa/map-view.tsx) | `[id]` (`await params`) | Server wrapper (`Suspense`) → Client | 15 + 1393 |
| `/projetos/[id]/referencias` | [referencias/page.tsx](file:///C:/Users/rafae/.gemini/antigravity/scratch/el-orientador/apps/web/src/app/projetos/[id]/referencias/page.tsx) | `[id]` (`useParams`) | Client (`"use client"`, `Suspense` interno) | 1168 |
| `/projetos/[id]/editor` | [editor/page.tsx](file:///C:/Users/rafae/.gemini/antigravity/scratch/el-orientador/apps/web/src/app/projetos/[id]/editor/page.tsx) + [editor-view.tsx](file:///C:/Users/rafae/.gemini/antigravity/scratch/el-orientador/apps/web/src/app/projetos/[id]/editor/editor-view.tsx) | `[id]` (`await params`) | Server wrapper (`Suspense`) → Client | 15 + 2221 |
| `/projetos/[id]/defesa` | [defesa/page.tsx](file:///C:/Users/rafae/.gemini/antigravity/scratch/el-orientador/apps/web/src/app/projetos/[id]/defesa/page.tsx) | `[id]` (`useParams`) | Client (`"use client"`, `Suspense` interno) | 583 |
| `/projetos/[id]/relatorio` | [relatorio/page.tsx](file:///C:/Users/rafae/.gemini/antigravity/scratch/el-orientador/apps/web/src/app/projetos/[id]/relatorio/page.tsx) + [report-view.tsx](file:///C:/Users/rafae/.gemini/antigravity/scratch/el-orientador/apps/web/src/app/projetos/[id]/relatorio/report-view.tsx) | `[id]` (`await params`) | Server wrapper (`Suspense`) → Client | 15 + 511 |
| `/orientador/painel` | [orientador/painel/page.tsx](file:///C:/Users/rafae/.gemini/antigravity/scratch/el-orientador/apps/web/src/app/orientador/painel/page.tsx) | Não | Client (`"use client"`) | 566 |
| `/orientador/[token]` | [orientador/[token]/page.tsx](file:///C:/Users/rafae/.gemini/antigravity/scratch/el-orientador/apps/web/src/app/orientador/[token]/page.tsx) + [advisor-share-view.tsx](file:///C:/Users/rafae/.gemini/antigravity/scratch/el-orientador/apps/web/src/app/orientador/[token]/advisor-share-view.tsx) | `[token]` (`await params`) | Server wrapper (`Suspense`) → Client | 15 + 679 |

> **Observação de compatibilidade estática (FE11)**: 5 rotas dinâmicas usam `async function ...({ params }: { params: Promise<...> })` e outras 2 usam `useParams()` sem `generateStaticParams()`. Em teste no worktree descartável, `output: "export"` falhou em ambos os casos (ver `REPORT.md`).

---

## 2. Componentes, Módulos e Grafo de Importações `[Verificado]`

### Arquivos totais em `apps/web/src` (29 arquivos)

| Arquivo | Linhas | Tipo | Importado por |
|---|---:|---|---|
| [editor-view.tsx](file:///C:/Users/rafae/.gemini/antigravity/scratch/el-orientador/apps/web/src/app/projetos/[id]/editor/editor-view.tsx) | **2221** | Client view | `editor/page.tsx` |
| [map-view.tsx](file:///C:/Users/rafae/.gemini/antigravity/scratch/el-orientador/apps/web/src/app/projetos/[id]/mapa/map-view.tsx) | **1393** | Client view | `mapa/page.tsx` |
| [lib/api.ts](file:///C:/Users/rafae/.gemini/antigravity/scratch/el-orientador/apps/web/src/lib/api.ts) | **1281** | Cliente HTTP + tipos | Todas as telas protegidas e modais |
| [referencias/page.tsx](file:///C:/Users/rafae/.gemini/antigravity/scratch/el-orientador/apps/web/src/app/projetos/[id]/referencias/page.tsx) | **1168** | Client page | Rota `/projetos/[id]/referencias` |
| [projetos/novo/page.tsx](file:///C:/Users/rafae/.gemini/antigravity/scratch/el-orientador/apps/web/src/app/projetos/novo/page.tsx) | **690** | Client page | Rota `/projetos/novo` |
| [advisor-share-view.tsx](file:///C:/Users/rafae/.gemini/antigravity/scratch/el-orientador/apps/web/src/app/orientador/[token]/advisor-share-view.tsx) | **679** | Client view | `orientador/[token]/page.tsx` |
| [tree-view.tsx](file:///C:/Users/rafae/.gemini/antigravity/scratch/el-orientador/apps/web/src/app/projetos/[id]/arvore/tree-view.tsx) | **589** | Client view | `arvore/page.tsx` |
| [defesa/page.tsx](file:///C:/Users/rafae/.gemini/antigravity/scratch/el-orientador/apps/web/src/app/projetos/[id]/defesa/page.tsx) | **583** | Client page | Rota `/projetos/[id]/defesa` |
| [orientador/painel/page.tsx](file:///C:/Users/rafae/.gemini/antigravity/scratch/el-orientador/apps/web/src/app/orientador/painel/page.tsx) | **566** | Client page | Rota `/orientador/painel` |
| [report-view.tsx](file:///C:/Users/rafae/.gemini/antigravity/scratch/el-orientador/apps/web/src/app/projetos/[id]/relatorio/report-view.tsx) | **511** | Client view | `relatorio/page.tsx` |
| [components/ui.tsx](file:///C:/Users/rafae/.gemini/antigravity/scratch/el-orientador/apps/web/src/components/ui.tsx) | **399** | Shared UI | Todas as páginas/views, `app-header`, `beta-feedback-dialog`, `route-progress`, `logo` |
| [beta-feedback-dialog.tsx](file:///C:/Users/rafae/.gemini/antigravity/scratch/el-orientador/apps/web/src/components/beta-feedback-dialog.tsx) | **321** | Client modal | `components/app-header.tsx` |
| [gate-dialog.tsx](file:///C:/Users/rafae/.gemini/antigravity/scratch/el-orientador/apps/web/src/app/projetos/[id]/arvore/gate-dialog.tsx) | **309** | Client modal | `tree-view.tsx` |
| [comment-panel.tsx](file:///C:/Users/rafae/.gemini/antigravity/scratch/el-orientador/apps/web/src/components/comment-panel.tsx) | 299 | Client **(MORTO)** | **Nenhum importador (`[]`)** |
| [projetos/page.tsx](file:///C:/Users/rafae/.gemini/antigravity/scratch/el-orientador/apps/web/src/app/projetos/page.tsx) | 296 | Client page | Rota `/projetos` |
| [app-header.tsx](file:///C:/Users/rafae/.gemini/antigravity/scratch/el-orientador/apps/web/src/components/app-header.tsx) | 233 | Client header | 9 páginas/views autenticadas |
| [entrar/page.tsx](file:///C:/Users/rafae/.gemini/antigravity/scratch/el-orientador/apps/web/src/app/entrar/page.tsx) | 232 | Client page | Rota `/entrar` |
| [schedule-panel.tsx](file:///C:/Users/rafae/.gemini/antigravity/scratch/el-orientador/apps/web/src/app/projetos/[id]/arvore/schedule-panel.tsx) | 192 | Client panel | `tree-view.tsx` |
| [logo.tsx](file:///C:/Users/rafae/.gemini/antigravity/scratch/el-orientador/apps/web/src/components/logo.tsx) | 107 | Shared SVG | `entrar`, `advisor-share-view`, `defesa`, `editor-view`, `app-header`, `wordmark` |
| [route-progress.tsx](file:///C:/Users/rafae/.gemini/antigravity/scratch/el-orientador/apps/web/src/components/route-progress.tsx) | 99 | Client bar | `app/layout.tsx` |
| [globals.css](file:///C:/Users/rafae/.gemini/antigravity/scratch/el-orientador/apps/web/src/app/globals.css) | 84 | CSS / Tailwind v4 | `app/layout.tsx` |
| [layout.tsx](file:///C:/Users/rafae/.gemini/antigravity/scratch/el-orientador/apps/web/src/app/layout.tsx) | 45 | Root Layout | Next.js App Root |
| [wordmark.tsx](file:///C:/Users/rafae/.gemini/antigravity/scratch/el-orientador/apps/web/src/components/wordmark.tsx) | 12 | Wrapper legado | Importado em comentário/reexport ou morto; apenas referencia `logo.tsx` (ninguém importa `wordmark`) |
| `page.tsx` wrappers (6 arquivos) | 13–15 | Wrappers | Next.js |

### Monolitos (> 300 linhas), Duplicações e Código Morto `[Verificado]`
- **13 arquivos acima de 300 linhas** (destaque para `editor-view.tsx` com 2221 linhas, `map-view.tsx` com 1393, `api.ts` com 1281 e `referencias/page.tsx` com 1168).
- **Duplicações identificadas**:
  - `AdvisorBubble`, `StudentCard` e `parseAnchoredComment` / lista de comentários existem tanto em `comment-panel.tsx` quanto reimplementados inline em `editor-view.tsx:2037-2116` e `advisor-share-view.tsx:585-671`.
  - Fluxo de upload/dissecação de PDF duplicado entre `projetos/novo/page.tsx:278-300`, `referencias/page.tsx:605-618` e `map-view.tsx:226-258`.
  - Bancada de leitura/dissecação do PDF (`textAnalysis.document_guides`) duplicada em layout entre `map-view.tsx:528-862` e `editor-view.tsx:1574-1690`.
  - Mapeamentos de labels/badges de status de nós (`NODE_STATUS_LABEL` em `advisor-share-view.tsx:67`, `NODE_STATUS_LABELS` em `lib/api.ts:209`, `STATUS_LABELS` em `components/ui.tsx:211`).
- **Código morto / não referenciado**:
  - [comment-panel.tsx](file:///C:/Users/rafae/.gemini/antigravity/scratch/el-orientador/apps/web/src/components/comment-panel.tsx) (299 linhas; 0 importadores; contém ainda 2 erros de ESLint!).
  - [wordmark.tsx](file:///C:/Users/rafae/.gemini/antigravity/scratch/el-orientador/apps/web/src/components/wordmark.tsx) (12 linhas; 0 importadores).
  - `Capabilities` / `NODE_STATUS_LABELS` não utilizado: `Capabilities` definido em `lib/api.ts:896` com 0 chamadas no app; `NODE_STATUS_LABELS` importado mas não usado em `tree-view.tsx:19` (warning ESLint).
  - 5 SVGs de template do Next.js não utilizados em `apps/web/public/`: `file.svg`, `globe.svg`, `next.svg`, `vercel.svg`, `window.svg` (`used=False`).

---

## 3. Dependências (`apps/web/package.json`) e Auditoria de Segurança `[Verificado]`

| Pacote | Versão (`package.json`) | Tipo | Uso real em `src/` |
|---|---|---|---|
| `next` | `16.4.3` | dep | App Router, `next/font/local`, `next/navigation`, `next/link` |
| `react` / `react-dom` | `19.3.0` | dep | Core UI |
| `@xyflow/react` | `^12.12.0` | dep | `tree-view.tsx` e `map-view.tsx` |
| `@tiptap/react` | `^3.32.1` | dep | `editor-view.tsx` |
| `@tiptap/starter-kit` | `^3.32.1` | dep | `editor-view.tsx` |
| `@tiptap/pm` | `^3.32.1` | dep | Sem import direto em `src/` (peer/subdependência ProseMirror do Tiptap) |
| `tailwindcss` + `@tailwindcss/turbopack` | `^4` | devDep | Estilização em `globals.css` |
| `eslint` + `eslint-config-next` | `^9` / `16.4.3` | devDep | Lint (`npm run lint`) |
| `typescript` + `@types/*` | `^5` / `^20`/`^19` | devDep | `tsc --noEmit` |

- **`npm audit`** (saída resumida): **7 vulnerabilidades de severidade moderada** (`minimatch 7.0.0 - 11.0.0` ReDoS, todas transitivas via `eslint` / `@typescript-eslint/*` em `devDependencies`; 0 vulnerabilidades em dependências de runtime).

---

## 4. Onde Moram os Pilares Transversais `[Verificado]`

- **Tokens de design**: Centralizados em `@theme` dentro de [globals.css](file:///C:/Users/rafae/.gemini/antigravity/scratch/el-orientador/apps/web/src/app/globals.css) (84 linhas, seguindo Manual v2 — divergente da proposta do prompt de auditoria), porém há **46 literais hexadecimais espalhados fora de `globals.css`** (`tree-view.tsx`, `map-view.tsx`, `editor-view.tsx`, `components/ui.tsx`, `components/route-progress.tsx`).
- **Fontes**: Carregadas localmente via `next/font/local` em [layout.tsx](file:///C:/Users/rafae/.gemini/antigravity/scratch/el-orientador/apps/web/src/app/layout.tsx) apontando para `src/app/fonts/*.woff2` (`AlfaSlabOne-400.woff2`, `DMSans-var.woff2`, `SourceSerif4-var.woff2`, `SourceSerif4-var-italic.woff2`).
- **Estado global**: **Não há** store global (`Context`, `Zustand` etc.). Cada página rebusca projeto/árvore/documentos no mount via `useEffect`, e o token JWT fica isolado em `window.localStorage` (`TOKEN_KEY = "orientador_token"` em `lib/api.ts:2,23-25`).
- **Data fetching e cliente de API**: Centralizado parcialmente em [lib/api.ts](file:///C:/Users/rafae/.gemini/antigravity/scratch/el-orientador/apps/web/src/lib/api.ts) (`api<T>()`, helpers de download/upload, `searchCrossRef`/`fetchByDoi` diretos ao domínio `api.crossref.org`). Não há cache, retry ou deduplicação (tudo feito em `useEffect` locais).
- **Tipos compartilhados com o backend**: **Todos escritos à mão** em [lib/api.ts](file:///C:/Users/rafae/.gemini/antigravity/scratch/el-orientador/apps/web/src/lib/api.ts); **não** há geração automática a partir de OpenAPI/Pydantic (`services/pipeline/app/main_models.py` e routers).

---

## 5. Matriz de Telas e Recursos (Fases 1 e 3)

| Tela / Recurso | Rota | Componentes Principais | Endpoints Chamados | Estado | Evidência (Código / Execução / Screenshots) |
|---|---|---|---|---|---|
| Redirecionamento inicial | `/` | `Home` (`app/page.tsx`) | Nenhum (lê `localStorage`) | Funcional `[Verificado]` | `app/page.tsx:1-13` |
| Login e Cadastro | `/entrar` | `EntrarPage`, `Logo`, `Button`, `AlertBanner` | `POST /auth/login`, `POST /auth/register` | Funcional `[Verificado]` | Navegação e cadastro testados (`audit.tester@...`); `entrar__padrao__1440.png`, `entrar__padrao__390.png`, `entrar__cadastro__1440.png`, `entrar__zoom200__720.png` |
| Lista de Projetos | `/projetos` | `ProjetosPage`, `AppHeader`, `Button` | `GET /projects`, `GET /advising-projects`, `GET /projects/{id}/tree` | **Parcial** `[Verificado]` | Silencia falhas de `advising-projects` (`projetos/page.tsx:87`) e máscara falha de `tree` como `"Não iniciado"` (`projetos/page.tsx:72`); header quebra a 720px (`projetos__zoom200__720.png`). `projetos__vazio__1440.png`, `projetos__populado__1440.png`, `projetos__erro__1440.png` |
| Novo Projeto (Wizard 3 etapas) | `/projetos/novo` | `NovoProjetoPage`, `AppHeader`, `StepDots`, `RefDropZone` | `POST /projects`, `POST /documents/upload`, `POST /documents/{id}/dissect`, `POST /documents/import-citation` | **Parcial** `[Verificado]` | Cria projeto e avança para árvore; porém **não expõe campo `research_problem`**, usa emojis `📄`/`📚`/`✅` (`lines 279,302,328,666`). `projetos_novo__padrao__1440.png`, `projetos_novo__zoom200__720.png` |
| Árvore de Progresso + Cronograma | `/projetos/[id]/arvore` | `TreeView`, `ReactFlow`, `GateDialog`, `SchedulePanel` | `GET /tree`, `PATCH /tree/nodes/{key}`, `POST /gate`, `GET /schedule` | **Parcial** `[Verificado]` | Renderiza React Flow e permite pular via Gate (`gate_socratico__pular__1440.png`); porém **botão "Concluir sem perguntas" burla o Gate**, mobile usa scroll horizontal em vez de lista vertical (`tree-view.tsx:333`), usa emoji `🔒` (`line 149`), `schedule-panel.tsx:32` engole erro. `arvore__padrao__1440.png`, `arvore__padrao__390.png`, `arvore__erro__1440.png` |
| Gate Socrático | `/projetos/[id]/arvore` (modal) | `GateDialog` | `POST /projects/{id}/tree/nodes/{key}/gate` | Funcional (c/ aviso) `[Verificado]` | Pulo exigiu justificativa, salvou motivo e propagou para `/relatorio`. `gate_socratico__padrao__1440.png`, `gate_socratico__pular__1440.png` |
| Mapa de Conhecimento & Bancada PDF | `/projetos/[id]/mapa` | `MapView`, `ReactFlow`, `GapPanel`, `EvidencePanel` | `GET /map`, `GET /text-analysis`, `POST /map/suggest`, `POST /gaps/detect`, `PATCH /edges/{id}`, `PATCH /gaps/{id}`, `GET /documents/{id}/file`, `POST /documents/upload`, `POST /dissect` | **Parcial** `[Verificado]` | Estado vazio/erro observados (`mapa__vazio__1440.png`, `mapa__erro__1440.png`); fluxo populado com PDF/arestas **não verificado em execução** por falha da DLL do `pymupdf` no Python 3.15; grafo `hidden md:block` some no mobile; `text-analysis` usa `.catch(() => null)`; falta rótulo experimental (FE1); layout circular explode zoom com >=100 nós (FE12). |
| Referências Bibliográficas | `/projetos/[id]/referencias` | `ReferenciasPage`, `RepoResultCard`, `SearchResultCard`, `DocumentRow` | `GET /documents`, `POST /documents/doi`, `POST /documents/import-citation`, `POST /documents/upload`, `GET /search`, `POST /library/reindex`, `GET /consistency`, `GET /repositories/search`, `POST /import-repository`, `GET /export/bibliography`, `GET /export/latex`, + CrossRef externo | **Parcial** `[Verificado]` | Estado vazio e layout observados (`referencias__vazio__1440.png`, `referencias__vazio__390.png`); overflow `+0.4px` em 390px; botões `<44px`; `confirm()` nativo; `catch` vazio (`lines 464,479,596`); emojis `📄`/`📝`; ingestão de PDF não executada (`pymupdf`). |
| Editor do Manuscrito (Tiptap + Gradiente + Prisma) | `/projetos/[id]/editor` | `EditorView`, `EditorContent`, `AuthorshipPrismBar` | `GET/POST/PATCH /sections`, `POST /ai-assist`, `GET /authorship`, `GET /coherence`, `GET/POST/PATCH /comments`, `GET/POST /versions`, `GET /export/docx`, `GET /export/latex`, `POST /provenance/paste`, `GET /text-analysis`, `POST /text-analysis/compare` | **Quebrada (critérios P0)** `[Verificado]` | Edição, autosave e download DOCX HTTP 200 testados (`editor__padrao__1440.png`, `editor__padrao__390.png`); porém **viola FG2** (`DEFAULT_PRISM` mostra `"100% Autoral"` quando `/authorship` falha ou antes de carregar em `editor__erro__1440.png`), **viola FG3** (sem fallback local/`beforeunload` se API cair; stale closure de `selectedSectionId` no `onUpdate`), `Validador de Autoria` no `aria-label:917`, 4 erros de ESLint. |
| Simulador de Banca | `/projetos/[id]/defesa` | `DefesaPage`, `RubricBadge` | `GET/POST /banca/sessions`, `GET /banca/sessions/{id}`, `POST /turn`, `POST /conclude` | **Parcial** `[Verificado]` | Tela inicial testada (`defesa__padrao__1440.png`, `defesa__padrao__390.png`); sessão LLM ativa não executada sem chave LLM; viola marca com `text-orange` (`lines 223,512,521`), `role="button"` só responde a `Enter` (`lines 212,242`), `.catch(() => {})` no load do projeto (`line 71`). |
| Relatório Formal do Orientador | `/projetos/[id]/relatorio` | `ReportView`, `AuthorshipPrismBar`, `StatusBadge` | `GET /projects/{id}`, `GET/POST /reports`, `GET /map`, `POST /share-link` | **Parcial** `[Verificado]` | Geração de relatório exibiu etapa pulada + `ai_usage_log` + Prisma (`relatorio__padrao__1440.png`, `relatorio__padrao__390.png`); durante loading/erro exibe falso estado vazio ("Nenhum relatório..." em `relatorio__erro__1440.png`); `map` usa `.catch(() => ({ nodes: [], edges: [] }))`. |
| Painel Multi-orientandos (Coordenador) | `/orientador/painel` | `OrientadorPainelPage`, `RiskBadge` | `GET /advisor/cohort-summary`, `GET /advisor/cohort-export`, `POST /advisor/link-advisee` | **Parcial (fora do beta desktop)** `[Verificado]` | Estado vazio/erro observados (`orientador_painel__vazio__1440.png`, `orientador_painel__vazio__390.png`, `orientador_painel__erro__1440.png`); erro de ESLint `set-state-in-effect:105`; `bg-card` indefinido (`line 54`); 4 usos de `text-orange`; emojis `⚠` e `💬`; links `<44px` (`min-h-[34px]`). |
| Link Compartilhado do Orientador | `/orientador/[token]` | `AdvisorSharePage` + `AdvisorShareView` | `GET /shared/{token}`, `POST /shared/{token}/comments`, `POST /shared/{token}/tree/{key}/feedback` | **Parcial (fora do beta desktop)** `[Verificado]` | Auditado estaticamente (token não gerado em navegador com fluxo de orientador externo): **hardcoda `"Profa. Dra. Helena Costa"` / `"helena.costa@ufjf.br"`** (`lines 79-80`); parágrafo clicável inacessível por teclado (`lines 521-540`); sem metadados `noindex`/`robots`; heurística frágil para identificar autor (`line 595`); 8 erros de ESLint. |
| Diálogo de Feedback Beta | Modal no `AppHeader` | `BetaFeedbackDialog` | `POST /beta/feedback` | **Parcial** `[Verificado]` | Auditado estaticamente: usa `font-serif` inexistente em vez de `font-serif-academic` (`lines 94,107`), `text-orange` (`line 125`), botão fechar `h-9 w-9` (`<44px`, `line 81`). |
