# Relatório de Auditoria Independente de Frontend — El Orientador

**Veredicto Geral**: **REPROVADO PARA DISTRIBUIÇÃO (Desktop Beta ou Web)** no estado atual (`[Verificado]`).
O aplicativo falha em **4 dos 8 gates bloqueantes (`FG1`, `FG2`, `FG3`, `FG8`)**, falha em **`eslint` (18 problemas)** e na **exportação estática (`output: "export"`)**, apresenta **texto laranja com contraste insuficiente (`2.58:1` / `2.98:1`)**, quebra o cabeçalho em **zoom 200% (`720px`)** e concentra regras críticas em monólitos de até **2.221 linhas** sem testes automatizados.

> **Legenda obrigatória**:
> - `[Verificado]`: observado diretamente em código-fonte, comando executado ou captura de navegador nesta auditoria.
> - `[Relatado]`: oriundo de documentação ou histórico prévio do repositório, não reconfirmado em execução completa.
> - `[Hipótese]`: conclusão técnica ou estimativa que requer validação posterior na implementação.
>
> **Artefatos irmãos em `docs/frontend-audit/`**:
> - [SCREEN-INVENTORY.md](./SCREEN-INVENTORY.md) (Fase 1 e 3: rotas, módulos, dependências, código morto e estado por tela)
> - [BACKLOG.md](./BACKLOG.md) (Achados `AUD-01` a `AUD-17` priorizados P0–P3)
> - [REFACTOR-PLAN.md](./REFACTOR-PLAN.md) (Plano em lotes, arquitetura-alvo e decisões do PO)
> - [screenshots/](./screenshots/) (33 capturas nomeadas)

---

## 1. Fase 0 — Preflight e Ambiente `[Verificado]`

- **Repositório**: `C:\Users\rafae\.gemini\antigravity\scratch\el-orientador`
- **Branch de auditoria**: `frontend-audit` (criada sem modificar código-fonte, no commit `9825d7d`).
- **Divergência vs `audit-baseline` (`9081ef5`)**: branch local `audit-baseline` não existe localmente (`remotes/origin/audit-baseline` existe em `9081ef5`); `git rev-list --left-right --count origin/audit-baseline...HEAD` = `0\t1` (1 commit à frente em `9825d7d`). O diff `9081ef5..HEAD` alterou 11 arquivos, sendo 2 em `apps/web` (`orientador/painel/page.tsx` e `lib/api.ts`).
- **Estado de working tree durante/após auditoria**: apenas `docs/frontend-audit/` como untracked (verificado via `git status --short`).
- **`docs/audit/`**: **ausente** (`Test-Path docs/audit` = `False`).
- **Versões do ambiente**:
  - Node: `v26.13.1` | npm: `11.20.0` | Python: `3.15.2`
  - Next.js: `16.4.3` | React: `19.3.0` | React-DOM: `19.3.0`
- **Documentação lida**: `AGENTS.md`, `docs/04-UX-SPEC.md`, `docs/03-AI-PIPELINE.md`, `docs/01-ARCHITECTURE.md`, `docs/DECISIONS.md`, `docs/OPEN_QUESTIONS.md`.

---

## 2. Fase 2 — Saúde de Build, Qualidade, CI e Exportação Estática `[Verificado]`

| Verificação | Resultado | Detalhes / Evidência |
|---|---|---|
| Typecheck (`npx tsc --noEmit`) | **Passa (0 erros)** | Exit `0` (antes relatado sem rodar; agora `[Verificado]`). |
| Lint (`npx eslint src/`) | **FALHA (18 problemas: 17 erros, 1 warning)** | Idêntico ao baseline `9081ef5`:<br>• `advisor-share-view.tsx`: 8× `react/no-unescaped-entities`<br>• `editor-view.tsx`: 1× `react-hooks/refs` (`line 160`), 1× `react-hooks/set-state-in-effect` (`line 700`), 4× `react/no-unescaped-entities` (`lines 2059, 2088`)<br>• `comment-panel.tsx` (código morto): 2× `react-hooks/set-state-in-effect` (`lines 61, 196`)<br>• `orientador/painel/page.tsx`: 1× `react-hooks/set-state-in-effect` (`line 105`)<br>• `tree-view.tsx`: 1× `@typescript-eslint/no-unused-vars` (`NODE_STATUS_LABELS` na `line 19`). |
| Build padrão (`npx next build`) | **Passa (0 erros)** | `next.config.ts` usa `cacheComponents: true` e `partialPrefetching: true`. Emite 15 rotas (`7 ○ static`, `7 ◐ partial prerender`, `/_not-found`). `.next/static` = `1.694,3 KB`. |
| Testes de frontend | **Ausentes (`0`)** | Sem script `test` no `apps/web/package.json`; sem runner (Vitest/Jest/Playwright) configurado. |
| CI (`.github/workflows/ci.yml`) | **Mascara falhas** | `continue-on-error: true` em `tsc --noEmit` (`line 126`) e `eslint src/ --max-warnings 50` (`line 130`), além de `mypy \|\| true` e `codecov`. Mesmo com 17 erros de ESLint, o pipeline reporta verde. |
| Exportação estática (`output: "export"`) em worktree descartável | **FALHA** | **Teste A** (`output: "export"` mantendo `cacheComponents`/`partialPrefetching`): falhou com `Error: Page "/projetos/[id]/referencias" is missing "generateStaticParams()"`.<br>**Teste B** (`output: "export"` removendo `cacheComponents`/`partialPrefetching`): falhou com `Error: Page "/orientador/[token]" is missing "generateStaticParams()"`.<br>Todas as **7 rotas dinâmicas** (`[id]` e `[token]`) quebram o build estático sem `generateStaticParams` ou conversão para query string (`M` [Hipótese]). |

---

## 3. Gates Bloqueantes (`FG1` a `FG8`)

| Gate | Definição | Veredito | Evidência Principal `[Verificado]` |
|---|---|---|---|
| **FG1** | A UI apresenta afirmação de IA sem trecho verificado como se fosse fato. | **FALHA** | `map-view.tsx:605-613,696-698,818-854` exibe `activeDocGuide.core_thesis` (*"Tese central extraída do texto"*), `reading_tip` e `"Diagnóstico do Orientador"` na Mesa A×B sem citação literal+página inline nem aviso `"experimental/não-factual"`. Lacunas em `365-381` usam `[Lacuna]` direto sem linguagem cautelosa (*"não encontrei nas buscas feitas"*). **0** rótulos `"experimental"` em normalização, relações sugeridas ou lacunas (`AUD-04`). *(Contraexemplo positivo: `referencias/page.tsx:357` rotula `doc.summary` como `"gerado por IA, não é evidência"`.)* |
| **FG2** | Falha de integridade/autoria exibida como valor favorável (ex.: 100% humano, 0 alertas). | **FALHA** | `editor-view.tsx:118-127` define `DEFAULT_PRISM` com `human_pct: 100, requires_disclosure: false`; `editor-view.tsx:224,318` usa `.catch(() => null)` em `/authorship`; `ui.tsx:354-360` renderiza barra oliva `"100% autoral"` quando `visible.length === 0`. Comprovado em [editor__erro__1440.png](./screenshots/editor__erro__1440.png): offline, o editor exibe `"PRISMA DE AUTORIA (0 PALAVRAS)"`, selo verde `"✓ Nenhum texto de IA ou colagem registrado"`, `"100% Autoral (0 pal.)"` e `"ISENTO · 0% IA NO TEXTO"` (`AUD-01`). |
| **FG3** | Perda silenciosa de texto do aluno no editor. | **FALHA** | `editor-view.tsx:280-302,345-368`: falha de `PATCH /sections/{id}` muda apenas `saveStatus = "unsaved"`, sem `AlertBanner`, fila de retry, backup `localStorage`/IndexedDB nem `beforeunload`. `onUpdate` fecha sobre `selectedSectionId` (stale closure) enquanto `line 160` muta ref durante render; `useEffect` (`360-368`) chama `setContent` quando `sections` atualiza sem checar foco (`AUD-02`). |
| **FG4** | Mecanismo de gamificação proibido presente. | **PASSA** *(com ressalva menor de emoji)* | `0` ocorrências de XP, medalhas, confete, streaks ou animações festivas em `apps/web/src` (apenas `StepDots` e contadores neutros). Ressalva de guia (`AGENTS.md:17`): **10 emojis** na UI (`⚠`, `💬`, `🔒`, `📄`, `📝`, `📚`, `✅`) em `painel/page.tsx`, `tree-view.tsx`, `referencias/page.tsx`, `projetos/novo/page.tsx`. |
| **FG5** | Ligação `suggested` ou `rejected` alimenta o texto ou o relatório como se fosse `confirmed`. | **PASSA** *(com ressalva FE1)* | `editor-view.tsx` tem `0` referências a `map.edges`; `services/pipeline/app/reports.py:62-63,100-119` separa `confirmed_relations` de `rejected_relations`; `map-view.tsx:37-65,302-308` distingue traços sólido/tracejado/pontilhado e status pill. Falta apenas o aviso `"experimental"` para `suggested` (tratado em `FE1`/`FG1`). |
| **FG6** | Segredo ou conteúdo do usuário vazando no cliente (console, URL, storage, analytics). | **PASSA com ressalvas (FE14)** | `0` chamadas `console.*` em `src/`; única `NEXT_PUBLIC_*` é `NEXT_PUBLIC_API_URL` (`lib/api.ts:1`); sem scripts de analytics; conteúdo acadêmico do usuário não vaza em console ou URL. Ressalvas: JWT armazenado em `localStorage` (`lib/api.ts:2,23-25`) acessível a XSS; `/orientador/[token]` coloca token na URL sem `<meta name="robots" content="noindex">` nem revogação na UI (`AUD-08`). |
| **FG7** | Fluxo central não completa pela UI. | **PASSA com bloqueios parciais** | Com `DEMO_SEED=0` e `InMemoryRepo`, o fluxo `/entrar` → `/projetos/novo` → `/arvore` → Gate Socrático (pulo com justificativa) → `/editor` (escrita + autosave) → export DOCX (`HTTP 200`) → `/relatorio` (exibindo etapa pulada e `ai_usage_log`) completou em navegador real. **Bloqueios/lacunas**: upload real e dissecação de PDF (`pymupdf 1.28.2` falhou com `ImportError: DLL load failed while importing _extra` no Python 3.15) e turnos reais de LLM (Gate e Banca sem API key) não executaram; UI não permite editar `research_problem`; atalho `"Concluir sem perguntas"` (`tree-view.tsx:495-518`) burla o Gate. |
| **FG8** | Tela sem estado de erro: a falha de API deixa a tela em branco, em loading infinito ou mostrando dado falso. | **FALHA** | **19 `.catch(() => {}) / null / {}`** + **`1` `catch {}`**. Com backend desligado:<br>• `/editor`: exibe `"Carregando..."`, `"Salvo"` e `"100% Autoral"` ([editor__erro__1440.png](./screenshots/editor__erro__1440.png))<br>• `/relatorio`: exibe falso estado vazio `"Nenhum relatório de progresso foi gerado ainda"` ([relatorio__erro__1440.png](./screenshots/relatorio__erro__1440.png))<br>• `/orientador/painel`: exibe falso vazio `"Nenhum orientando encontrado..."` ([orientador_painel__erro__1440.png](./screenshots/orientador_painel__erro__1440.png))<br>• `/arvore`: mantém `"0 Concluído(s)"` + texto de carregamento ([arvore__erro__1440.png](./screenshots/arvore__erro__1440.png))<br>• `/projetos`: `projetos/page.tsx:72` converte falha em `/tree` para `"Não iniciado"`. |

---

## 4. Análise por Critério (`FE1` a `FE14`)

### FE1 — Integridade da informação na UI → **FALHA** `[Verificado]`
- `map-view.tsx:605-613,696-698,818-854` exibe `core_thesis` (*"Tese central extraída do texto"*), `reading_tip` e `"Diagnóstico do Orientador"` sem citação literal com número de página nem badge provisório.
- Normalização de texto, sugestão de relações e detecção de lacunas têm **0** rótulos `"experimental"`, contrariando `docs/03-AI-PIPELINE.md:27-28`.
- `[Lacuna]` em `map-view.tsx:365-381,959` não utiliza linguagem cautelosa (*"não encontrei nas buscas feitas"*).
- Ponto positivo: `referencias/page.tsx:357` sinaliza `doc.summary` explicitamente como `"gerado por IA, não é evidência"`.

### FE2 — Honestidade de cópia e autoria → **FALHA** `[Verificado]`
- Quebra crítica por `DEFAULT_PRISM` + `.catch(() => null)` exibindo `"100% Autoral (0 pal.)"` e `"ISENTO · 0% IA NO TEXTO"` offline ([editor__erro__1440.png](./screenshots/editor__erro__1440.png)).
- Termo proibido em atributo acessível: `editor-view.tsx:917` usa `aria-label="Gradiente de autonomia da IA e Validador de Autoria"`. (`advisor-share-view.tsx` e UI visível de `editor-view.tsx` evitam "forense", porém o `aria-label` contradiz a cópia).
- Ponto positivo: `orientador/painel/page.tsx:468-482` exibe corretamente `"Indisponível"` quando métricas de autoria/banca faltam; texto colado de fora recebe registro via `POST /provenance/paste` e rotulagem visual na barra do Prisma (`ui.tsx:336-352`). Nenhuma cópia encontrada acusa o aluno.

### FE3 — Fluxo central → **RESSALVAS** `[Verificado]`
- Fluxo principal verificado no Chrome até `/relatorio` e download `.docx` (`HTTP 200`).
- **Desvios/Bloqueios**:
  1. `tree-view.tsx:495-518` inclui `"Concluir sem perguntas"`, que chama `PATCH /tree/nodes/{key}` (`done`) burlando totalmente o Gate Socrático.
  2. O botão `"Pular etapa (com justificativa)"` no painel lateral de `tree-view.tsx` dispara skip genérico sem abrir modal de justificativa (diferente do `GateDialog`, onde a justificativa funciona e chegou a `/relatorio` em [gate_socratico__pular__1440.png](./screenshots/gate_socratico__pular__1440.png) e [relatorio__padrao__1440.png](./screenshots/relatorio__padrao__1440.png)).
  3. Upload real de PDF e respostas LLM não executados (`pymupdf` DLL Python 3.15 + ausência de chave LLM).

### FE4 — Árvore, mapa e estrutura → **FALHA** `[Verificado]`
- **Arestas**: `map-view.tsx:37-65,302-308` aplica traço sólido (`confirmed`), tracejado (`suggested`) e pontilhado (`rejected`) conforme especificação.
- **Alteração de `research_problem` → `"revisar"`**: `0` telas permitem editar `research_problem` apesar de existir `PATCH /projects/{id}` (`routers/projects.py:39`), e `needs_review` no backend hoje só é disparado via Gate (`routers/tree.py:176`).
- **Mobile (`390px`)**: `tree-view.tsx:333` usa `<div className="flex overflow-x-auto">` (scroll horizontal, não lista vertical) ([arvore__padrao__390.png](./screenshots/arvore__padrao__390.png)); `map-view.tsx` oculta o canvas no mobile (`hidden md:block`, [mapa__vazio__390.png](./screenshots/mapa__vazio__390.png)).
- **Escala com 10 / 30 / 100 / 300 nós** (benchmark sintético em `ReactFlow` no worktree, build prod):
  - `10` nós (`9` arestas, raio `480px`): frame `43.9 ms`, navegação→ready `1.088,63 ms`
  - `30` nós (`29` arestas, raio `1.440px`): frame `56.2 ms`, nav `388,95 ms`
  - `100` nós (`99` arestas, raio `4.800px`): frame `89.7 ms`, nav `370,01 ms`
  - `300` nós (`299` arestas, raio `14.400px`): frame `270.2 ms`, nav `504,79 ms`
  - Como `map-view.tsx:324` calcula raio `nodes.length * 48`, com 300 nós o grafo atinge **28.800 px de diâmetro** e o `fitView` bate no `minZoom` padrão `0.5` (`scale(0.5)`), **cortando quase todo o grafo fora da tela**.

### FE5 — Editor e perda de dados → **FALHA** `[Verificado]`
- Editor Tiptap (`@tiptap/react`) salva automaticamente (`editor__padrao__1440.png`) e exporta `.docx` (`HTTP 200`).
- **Falhas graves**: nenhuma persistência local (`localStorage`/IndexedDB), nenhum `AlertBanner` quando `PATCH` falha (só `"Não salvo"` discreto), sem `beforeunload`, risco de stale closure em `selectedSectionId` no `onUpdate`, ref mutado no render (`editor-view.tsx:160`), e `useEffect` (`360-368`) chamando `setContent` ao atualizar `sections` (arrisca perda de posição/edição em concorrência). Undo/redo depende do histórico em memória do Tiptap (perdido ao recarregar). Citação inline / inserção assistida depende de endpoints que retornam 503 sem chave LLM (`[Hipótese]` parcial para UI avançada).

### FE6 — Estados de UI (Matriz Tela × Estado) → **FALHA** `[Verificado]`

| Tela | Carregando | Vazio | Erro de API (Offline) | Parcial / Longos | Evidência (`[Verificado]`) |
|---|---|---|---|---|---|
| `/entrar` | Botão desabilita | N/A | Mostra erro ao submeter | N/A | [entrar__padrao__1440.png](./screenshots/entrar__padrao__1440.png) |
| `/projetos` | Texto de loading | Empty state OK | Banner, mas `/tree` falha → `"Não iniciado"` e `advising` usa `.catch(() => [])` | Testado populado | [projetos__erro__1440.png](./screenshots/projetos__erro__1440.png), `projetos/page.tsx:72,87` |
| `/projetos/novo` | Botão loading | N/A | Erro no submit | Upload parcial não testado | [projetos_novo__padrao__1440.png](./screenshots/projetos_novo__padrao__1440.png) |
| `/arvore` | `"Carregando..."` | Empty/fallback | **Trava em `"0 Concluído(s)"` + loading** ([arvore__erro__1440.png](./screenshots/arvore__erro__1440.png)); `schedule` engole erro | Testado com etapa pulada | `schedule-panel.tsx:32`, `tree-view.tsx` |
| `/mapa` | `"Carregando..."` | Empty state OK ([mapa__vazio__1440.png](./screenshots/mapa__vazio__1440.png)) | Mostra banner + loading ([mapa__erro__1440.png](./screenshots/mapa__erro__1440.png)); `text-analysis` usa `.catch(() => null)` | Grafo 10–300 nós em benchmark | `map-view.tsx:148` |
| `/referencias` | `"Carregando..."` | Empty state OK ([referencias__vazio__1440.png](./screenshots/referencias__vazio__1440.png)) | `3` blocos `catch {}` vazios (`lines 464,479,596`) | CrossRef externo não exercitado | `referencias/page.tsx` |
| `/editor` | `"Carregando..."` | Empty de seções | **Exibe `"Salvo"`, `"Carregando..."` e `"100% Autoral (0 pal.)"`** ([editor__erro__1440.png](./screenshots/editor__erro__1440.png)) | 5k / 15k palavras em benchmark | `editor-view.tsx:224,318,280-302` |
| `/defesa` | `"Carregando..."` | Empty sessões OK | `.catch(() => {})` no projeto (`line 71`) | Turno LLM não testado | [defesa__padrao__1440.png](./screenshots/defesa__padrao__1440.png) |
| `/relatorio` | **`!payload` renderiza falso vazio** | Empty state | **Exibe alerta + falso `"Nenhum relatório gerado ainda"`** ([relatorio__erro__1440.png](./screenshots/relatorio__erro__1440.png)) | Relatório populado testado | `report-view.tsx:103,220` |
| `/orientador/painel` | Loading text | Empty state | **Exibe alerta + falso `"Nenhum orientando encontrado..."`** ([orientador_painel__erro__1440.png](./screenshots/orientador_painel__erro__1440.png)) | Sem orientandos reais | `orientador/painel/page.tsx` |
| `/orientador/[token]` | Loading text | Comentários vazios | Erro explícito no código (estático) | Identidade hardcoded `"Helena Costa"` | `advisor-share-view.tsx:79-80` |

Contagem exata de silenciamento em `apps/web/src`: **19** `.catch(() => {}) / .catch(() => null) / .catch(() => [])` + **1** bloco `catch {}` vazio.

### FE7 — Design system e marca → **FALHA** `[Verificado]`
- **Divergência de identidade**: `globals.css` implementa o *Manual v2* (CTA roxo `#4B2A7B`, papel `#F6EEDC`, oliva `#5F6E2F`), divergindo da especificação de marca informada para a auditoria (Rojo tinta `#C0392B`, Naranja sol `#EE8A2E`, Papel `#FAF6EF`, Tinta `#26211C`, Oliva `#4F6B4A`, 1 botão vermelho por tela). Além disso, `--available` e `--gap` em `globals.css:28-29` apontam ambos para `--purple` em vez de laranja disponível e vermelho pontilhado (`docs/04-UX-SPEC.md`).
- **Laranja como texto (proibido e reprova WCAG AA)**: **10 ocorrências de `text-orange`** em `entrar/page.tsx:86`, `orientador/painel/page.tsx:31,259,434,473`, `defesa/page.tsx:223,512,521`, `referencias/page.tsx:87`, `beta-feedback-dialog.tsx:125`.
- **Tabela de Contraste WCAG Medido (`contrast.py`)**:

| Par de Cores (Texto sobre Fundo) | Razão WCAG | Critério AA Normal (`>=4.5:1`) / Grande (`>=3.0:1`) |
|---|---:|---|
| `#241E1A` (tinta) / `#F6EEDC` (papel atual) | **14.25:1** | PASSA |
| `#6F665D` (secundário) / `#F6EEDC` (papel atual) | **4.87:1** | PASSA (no limite) |
| `#4B2A7B` (roxo) / `#F6EEDC` (papel atual) | **9.49:1** | PASSA |
| `#F6EEDC` (papel) / `#5F6E2F` (oliva) | **4.84:1** | PASSA |
| `#B3261E` (erro atual) / `#FFFFFF` | **6.54:1** | PASSA |
| `#B3261E` (erro atual) / `#F6EEDC` | **5.66:1** | PASSA |
| `#241E1A` (tinta) / `#E8761E` (fundo laranja) | **5.52:1** | PASSA |
| **`#E8761E` (laranja atual) / `#F6EEDC` (papel)** | **2.58:1** | **FALHA** (mesmo para texto grande!) |
| **`#E8761E` (laranja atual) / `#FFFFFF` (superfície)** | **2.98:1** | **FALHA** |
| `#C0392B` (Rojo tinta proposto) / `#FAF6EF` | **5.05:1** | PASSA *(proposto)* |
| `#FFFFFF` / `#C0392B` (botão Rojo tinta) | **5.44:1** | PASSA *(proposto)* |
| `#EE8A2E` (Naranja sol proposto) / `#FAF6EF` | **2.35:1** | **FALHA se usado como texto** *(proposto)* |
| `#26211C` / `#EE8A2E` | **6.31:1** | PASSA *(proposto)* |

- **Demais violações de tokens e código**:
  - **46 literais hex** fora de `globals.css` (`tree-view.tsx`, `map-view.tsx`, `editor-view.tsx`, `ui.tsx`, `route-progress.tsx`).
  - **3 classes indefinidas** na UI: `bg-card` (`orientador/painel/page.tsx:54`), `font-serif` em vez de `font-serif-academic` (`beta-feedback-dialog.tsx:94,107`).
  - **10 emojis** violando `AGENTS.md:17` (`painel/page.tsx:434,474,477`, `tree-view.tsx:149`, `referencias/page.tsx:1117-1118`, `projetos/novo/page.tsx:279,302,328,666`).
  - Fontes (`Alfa Slab One`, `DM Sans`, `Source Serif 4`) carregam localmente via `next/font/local` em `layout.tsx`.
  - **Gamificação**: `0` elementos (`AGENTS.md` respeitado).

### FE8 — Acessibilidade → **FALHA** `[Verificado]`
- *Nota metodológica*: execução automatizada via `axe-core` CDN/injetado não foi possível devido a bloqueio de CSP/`eval`/script externo no runner Playwright Web Worker; todos os achados abaixo vêm de **inspeção manual de DOM/teclado no navegador + análise estática**:
  - **Zoom 200% (`720x450`)**: `app-header.tsx` sobrepõe o Wordmark, os botões de navegação desktop e o botão hamburger ao mesmo tempo ([projetos__zoom200__720.png](./screenshots/projetos__zoom200__720.png)), além de cortar texto lateralmente em telas menores.
  - **`prefers-reduced-motion`**: **0 ocorrências** em `globals.css` ou componentes (transições CSS e `animate-spin`/`animate-pulse` não reduzem movimento).
  - **Alvos de toque `< 44px`**: **18 botões/links** menores que 44px (`h-7`, `h-8`, `h-9`, `min-h-[34px]`, `h-[36px]`) em `advisor-share-view.tsx:450`, `referencias/page.tsx`, `beta-feedback-dialog.tsx:81`, `orientador/painel/page.tsx:494-512`, `editor-view.tsx`.
  - **Teclado e semântica**: `<div onClick>` sem `role`/`tabIndex` (`advisor-share-view.tsx:521-540`); `role="button"` tratando apenas `Enter` sem `Space` (`defesa/page.tsx:212,242`, `referencias/page.tsx:1033`); ações visíveis apenas no hover (`editor-view.tsx:1210`, `referencias/page.tsx:380`, `advisor-share-view.tsx:536`); **2 `<main>` aninhados** no `Suspense` de `projetos/novo`; 1 botão/controle sem nome acessível detectado na inspeção DOM de `projetos/novo`.
  - Navegação completa por teclado no canvas interno do React Flow e dentro do `<iframe blob>` do PDF depende dos controles padrão de terceiros e não possui atalhos de acessibilidade documentados na interface.

### FE9 — Responsividade → **RESSALVAS / FALHA PARCIAL** `[Verificado]`
- **Testado em `1440px`, `390px` e `720px` (zoom 200%)**:
  - Em `720px`, `AppHeader` colide elementos ([projetos__zoom200__720.png](./screenshots/projetos__zoom200__720.png)).
  - Em `390px`, `/referencias` apresentou **`+0.4px` de rolagem horizontal**, `tree-view` obriga scroll horizontal (`overflow-x-auto`) e `map-view` esconde totalmente o canvas do mapa (`hidden md:block`, [mapa__vazio__390.png](./screenshots/mapa__vazio__390.png)).
  - *(Nota transparente de evidência)*: as capturas `arvore__erro__1440.png` e `mapa__erro__1440.png` foram salvas em `797×684 px` devido à largura do painel webview naquela sessão; `projetos__erro`, `editor__erro`, `relatorio__erro`, `orientador_painel__erro` estão em `1024×640 px` (renderizados do viewport `1440×900`). Breakpoints intermediários `768px` e `1024px` não tiveram capturas sistemáticas além do observado indiretamente em `720px`/`797px` (**lacuna registrada**).

### FE10 — Arquitetura do frontend → **FALHA** `[Verificado]`
- Monólitos concentrando dados, rede, estado de UI e subcomponentes: `editor-view.tsx` (**2.221 linhas**), `map-view.tsx` (**1.393**), `lib/api.ts` (**1.281**), `referencias/page.tsx` (**1.168**).
- Duplicação da bancada de PDF (`map-view` vs `editor-view`), comentários (`comment-panel.tsx` morto vs `editor-view` vs `advisor-share-view`) e upload/dissecação em 3 telas.
- Código morto comprovado: `comment-panel.tsx` (299 linhas), `wordmark.tsx` (12 linhas), 5 SVGs em `public/`.
- **Contratos manuais vs backend**: `lib/api.ts` escreve todas as interfaces manualmente (ex.: `AdvisorReport.payload.project` tipado como `Record<string, unknown>`, divergindo dos schemas FastAPI em `services/pipeline/app/`); `GET /capabilities` (`routers/auth.py:62-88`) e `Capabilities` (`lib/api.ts:896`) têm **0 chamadores** no frontend; `docs/OPEN_QUESTIONS.md:7` cita `httpOnly` cookies enquanto `lib/api.ts:45-52` usa exclusivamente `Bearer` em `localStorage` sem `credentials: "include"`.

### FE11 — Compatibilidade com desktop estático → **FALHA** `[Verificado]`
- `output: "export"` quebra nas 7 rotas dinâmicas (`[id]` e `[token]`), além de `next.config.ts` habilitar `cacheComponents: true` e `partialPrefetching: true`.
- `lib/api.ts:1` usa fallback fixo `"http://localhost:8000"` sem suporte a porta dinâmica ou `127.0.0.1` + token local desktop; `lib/api.ts:111` usa `window.open("", "_blank")` para impressão/relatório; `localStorage` armazena JWT diretamente.
- Rotas `/orientador/painel` e `/orientador/[token]` permanecem acopladas ao mesmo App Router sem exclusão condicional do build desktop.

### FE12 — Desempenho → **RESSALVAS (Medido)** `[Verificado]`
- **Bundles (`next build` prod, `.next/static = 1.694,3 KB`)**:
  - Maior rota: `/projetos/[id]/editor` = **`497,1 KB JS` + `49,5 KB CSS`**
  - `/projetos/[id]/mapa` = **`260,7 KB JS` + `64,5 KB CSS`**
  - `/projetos/[id]/arvore` = **`252,5 KB JS` + `64,5 KB CSS`**
- **Benchmark sintético `ReactFlow` (`MapView` em Chrome headless, build prod)**:
  - `10` nós: `43.9 ms` (`1088.63 ms` total nav→ready)
  - `30` nós: `56.2 ms` (`388.95 ms`)
  - `100` nós: `89.7 ms` (`370.01 ms`)
  - `300` nós: **`270.2 ms`** (`504.79 ms`) + corte visual severo pelo raio `14.400px` em `scale(0.5)`.
- **Benchmark sintético `Tiptap` (`StarterKit`, `Editor` em Chrome headless)**:
  - `5.016` palavras (`114` parágrafos): `37.0 ms` (`197.02 ms` total nav→ready)
  - `15.004` palavras (`341` parágrafos): **`40.3 ms`** (`176.81 ms`) — desempenho bom no Tiptap puro, sem degradação severa observada até 15k palavras isolado.
- **PDF 200+ páginas**: não medido em execução devido à falha de DLL do `pymupdf` no Python 3.15; estaticamente `[Verificado]` que `map-view.tsx` e `editor-view.tsx` baixam o PDF inteiro via `res.blob()` em memória para `<iframe src={blobUrl}>` (`[Hipótese]` de pico de RAM e travamento em obras longas).

### FE13 — Qualidade e testabilidade → **FALHA** `[Verificado]`
- **0 testes** de frontend e **0 atributos `data-testid`**.
- **10 cenários E2E mínimos (Playwright) recomendados para blindar a refatoração**:
  1. Cadastro/login e criação de projeto via `/projetos/novo` com `research_problem`.
  2. Árvore: abertura de etapa bloqueada e recusa de conclusão direta sem Gate.
  3. Gate Socrático: conclusão por turno válido E pulo com justificativa chegando ao `/relatorio`.
  4. Edição de `research_problem` marcando etapas dependentes como `needs_review` (`Revisar`).
  5. Upload de PDF, estado de processamento e exibição de erro honesto se extrator falhar.
  6. Mapa de Conhecimento: distinguir visualmente arestas `confirmed`/`suggested`/`rejected` e selos `Experimental`.
  7. Editor Tiptap offline: queda simulada da API durante digitação exibe `AlertBanner`, preserva texto no `localStorage`/IndexedDB após reload e reenvia ao restaurar API.
  8. Prisma de Autoria offline (`FG2`): queda/500 em `/authorship` exibe `"Indisponível"` e jamais `"100% Autoral"`.
  9. Exportação DOCX e registro em `ai_usage_log` visíveis no `/relatorio`.
  10. Smoke de exportação estática (`output: "export"` servido de `out/`) + responsividade/header em `390px` e `720px`.

### FE14 — Segurança e privacidade no cliente → **RESSALVAS** `[Verificado]`
- `0` ocorrências de `console.*` ou ferramentas de analytics em `apps/web/src`.
- Única variável pública: `NEXT_PUBLIC_API_URL` (`lib/api.ts:1`); nenhum segredo embutido no bundle cliente.
- **Ressalvas**:
  1. Token JWT em `window.localStorage` (`lib/api.ts:2,23-25`).
  2. `/orientador/[token]` (`advisor-share-view.tsx:79-80`) **hardcoda identidade fictícia `"Profa. Dra. Helena Costa"` e `"helena.costa@ufjf.br"`**, não tem botão/fluxo de revogação do token nem `<meta name="robots" content="noindex">` (`0` hits).
  3. `npm audit`: **7 vulnerabilidades moderadas** em `minimatch` (exclusivamente em `devDependencies` via ESLint; `0` em runtime).
  4. Links externos `target="_blank"` encontrados em `map-view.tsx:1174`, `referencias/page.tsx:117,187,273,335` e `report-view.tsx:184` possuem `rel="noreferrer"`.

---

## 5. Transparência Obrigatória

### Relatos não confirmados
1. **"257 testes passando, 55 pulados" (backend)**: permanece `[Relatado]` — não foi escopo nem foi executado nesta auditoria de frontend.
2. **Verificação automática de ~95% de citações do pipeline (`docs/03-AI-PIPELINE.md`)**: `[Relatado]` — não pôde ser testada em execução porque `pymupdf 1.28.2` falhou na importação no Python 3.15 e não havia chave de LLM configurada.
3. **Autenticação por `httpOnly` cookie citada em `docs/OPEN_QUESTIONS.md:7`**: `[Relatado]` — contrariado no código atual do frontend, que usa `localStorage` + header `Authorization: Bearer` (`lib/api.ts:45-52`).
4. **Pasta `docs/audit/`**: citada no preflight do escopo, mas **ausente** no repositório (`[Verificado]`).
5. *Nota de promoção*: `"tsc sem erros"` deixou de ser relato e passou a `[Verificado]` (`exit 0`).

### O que não foi executado e por quê
1. **Banco PostgreSQL real / migrations**: Docker e Postgres não estavam disponíveis no ambiente; a API subiu com `InMemoryRepo` e `DEMO_SEED=0` para o percurso de navegador.
2. **Upload real, OCR, PDF de 200+ páginas e dissecação completa**: `pymupdf 1.28.2` falhou no Python `3.15.2` com `ImportError: DLL load failed while importing _extra`.
3. **Respostas reais de LLM (Gate Socrático com turning real, Simulador de Banca, Mesa A×B populada, AI-assist com `llm_used=true`)**: nenhuma chave de provedor LLM configurada no ambiente de auditoria.
4. **Varredura automática via `axe-core`**: bloqueada pela política CSP / sandbox do executor Playwright Web Worker (`addScriptTag` / injeção de script externo não permitida); substituída por auditoria manual de DOM, foco, teclado e zoom no navegador + análise estática.
5. **Capturas exaustivas em `768px`, `1024px` e modal/link `/orientador/[token]` em `390px`**: priorizados `1440px`, `390px` (fluxo + erro) e `720px` (zoom 200%).

### Lista de comandos rodados com resultado

| Comando (resumido) | Resultado | Observação |
|---|---|---|
| `git rev-list --left-right --count origin/audit-baseline...HEAD` | `Exit 0` (`0\t1`) | Branch `frontend-audit` em `9825d7d`. |
| `node -v; npm -v; python --version` | `Exit 0` | `v26.13.1`, `11.20.0`, `3.15.2`. |
| `npx tsc --noEmit` | `Exit 0` | 0 erros. |
| `npx eslint src/` | `Exit 1` | 18 problemas (17 erros, 1 warning), igual ao `9081ef5`. |
| `npm audit --json` | `Exit 1` | 7 moderadas em devDependencies (`minimatch`), 0 em prod. |
| `npx next build` (padrão) | `Exit 0` | 15 entradas de rota; `.next/static = 1.694,3 KB`. |
| `npx next build` c/ `output: "export"` (worktree, Testes A e B) | `Exit 1` | Quebrou por ausência de `generateStaticParams()` em `[id]` e `[token]`. |
| Script Python de inventário (`scan_static.py`) + contraste (`contrast.py`) | `Exit 0` | Contagens exatas de linhas, hex, `text-orange`, `.catch`, emojis, contrastes WCAG. |
| Backend Uvicorn (`InMemoryRepo`, `DEMO_SEED=0`) + Next dev (`localhost:3000`) + Browser Subagent | `Exit 0` | Percorreu fluxo central e capturou estados offline + zoom 200% (`33` PNGs). |
| Benchmark sintético Chrome CDP (`next start` em worktree temporário) | `Exit 0` | Mediu React Flow 10/30/100/300 nós e Tiptap 5k/15k palavras; worktree removido ao final. |
| `git status --short` | `Exit 0` | Apenas `?? docs/frontend-audit/` (código-fonte intocado). |

---

## 6. Fecho Obrigatório

### (a) As 5 coisas mais perigosas encontradas `[Verificado]`
1. **Mentira de integridade acadêmica no offline/erro (`FG2`, `AUD-01`)**: se a API `/authorship` falhar ou estiver carregando, o editor exibe `"100% Autoral"`, `"✓ Nenhum texto de IA ou colagem registrado"` e `"0% IA NO TEXTO"` ([editor__erro__1440.png](./screenshots/editor__erro__1440.png)).
2. **Perda silenciosa de dissertação/TCC no editor (`FG3`, `AUD-02`)**: queda da API durante escrita gera apenas status discreto `"Não salvo"`, sem rascunho local (`localStorage`/IndexedDB), sem banner de erro, sem `beforeunload` e com stale closure/efeito de `setContent` (`editor-view.tsx:160,280-368`).
3. **Afirmações de IA e diagnósticos sem evidência nem rótulo experimental no Mapa (`FG1`, `AUD-04`)**: `core_thesis` e `"Diagnóstico do Orientador"` são apresentados com peso factual sem citação+página inline, e módulos experimentais não têm aviso visual (`map-view.tsx:605-854`).
4. **Telas exibindo dados falsos ou estados vazios enganosos na falha da API (`FG8`, `AUD-03`)**: `20` silenciamentos de erro transformam quedas de rede em `"Nenhum relatório gerado"` ([relatorio__erro__1440.png](./screenshots/relatorio__erro__1440.png)), `"Nenhum orientando"` ([orientador_painel__erro__1440.png](./screenshots/orientador_painel__erro__1440.png)) ou `"Não iniciado"`.
5. **Burla do Gate Socrático + identidade hardcoded no link do orientador (`AUD-06`, `AUD-08`)**: botão `"Concluir sem perguntas"` permite pular a arguição sem justificativa (`tree-view.tsx:495-518`), enquanto `/orientador/[token]` inicia pré-preenchido como `"Profa. Dra. Helena Costa"` e não tem proteção `noindex` ou revogação.

### (b) As 5 telas que mais precisam de refatoração e por quê `[Verificado]`
1. **`/projetos/[id]/editor` (`editor-view.tsx`, 2.221 linhas)**: concentra violações simultâneas de `FG2`, `FG3`, `FG8`, `Validador de Autoria` no `aria-label`, 4 erros de ESLint e maior bundle da aplicação (`497,1 KB`).
2. **`/projetos/[id]/mapa` (`map-view.tsx`, 1.393 linhas)**: viola `FG1` (`AUD-04`), duplica bancada de PDF, some no mobile (`hidden md:block`), explode para `28.800px` com 300 nós cortando a visualização e usa `<iframe blob>` para PDFs inteiros.
3. **`/projetos/[id]/arvore` (`tree-view.tsx`, 589 linhas + modais)**: permite burlar o Gate (`"Concluir sem perguntas"`), usa scroll horizontal no mobile, traz cores inconsistentes nos tokens `--available`/`--gap`, não oferece edição de `research_problem` e engole erro no painel de cronograma.
4. **`/projetos/[id]/referencias` (`referencias/page.tsx`, 1.168 linhas)**: segundo maior componente de página, usa `catch {}` vazios, `confirm()` nativo, botões `<44px`, emojis, `text-orange` e overflow horizontal em `390px`.
5. **`/orientador/[token]` (`advisor-share-view.tsx`, 679 linhas) / `/orientador/painel` (`566 linhas`)**: incompatível com `output: "export"` desktop (precisa ser isolado), acumula 9 erros de ESLint, `bg-card` indefinido, `4` `text-orange`, identidade hardcoded `"Helena Costa"`, divs clicáveis inacessíveis e falta de `noindex`.

### (c) O que esta auditoria não substitui
Esta auditoria estática e exploratória **não substitui**:
1. **Teste completo com backend PostgreSQL real, PyMuPDF funcional (Python 3.12/3.13) e provedor LLM ativo** — para validar ingestão OCR de PDFs reais com 200+ páginas, precisão das citações extraídas, streaming/latência de turno no Gate Socrático e no Simulador de Banca.
2. **Auditoria automatizada integral com `axe-core` e testes manuais com leitor de tela real (NVDA/VoiceOver)** sobre árvore React Flow e visualizador de PDF.
3. **Suite E2E contínua em CI** cobrindo regressões após a refatoração e testes de instalação/sandbox no empacotador desktop final (Electron/Tauri/WebView em `127.0.0.1`).
