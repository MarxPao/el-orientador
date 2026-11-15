# El Orientador — Design System (Manual v2 + Craft Floor)

## 1. Direção Visual e Mundo do Produto
- **Metáfora:** Caderno de pesquisa anotado / mesa de orientação acadêmica. Sóbrio, tátil, calmo e rigoroso.
- **Modo predominante:** **Operate** (workbench de estudo, árvore, mapa e escrita) e **Read** (manuscrito, fichas de evidência e relatório).
- **Anti-padrões banidos:**
  - Sem gamificação (XP, medalhas, confete, streaks, emojis na UI).
  - Sem *card-in-card* nem KPIs decorativos sem ação.
  - Sem kickers/eyebrows acima de `<h1>`.
  - Sem laranja (`#E8761E`) usado como cor de texto (contraste `2.58:1` reprova WCAG; laranja é exclusivo de preenchimento/marca-texto com tinta `#241E1A` por cima, `5.52:1`).
  - Sem afirmar integridade positiva (`"100% Autoral"`) quando dados de autoria/API estiverem ausentes ou falharem.

## 2. Tokens de Cor (sobre Papel `#F6EEDC`)
- `--paper`: `#F6EEDC` — Fundo da mesa de trabalho.
- `--surface-muted`: `#FAF4E6` — Painéis de apoio, colunas laterais recuadas, cartões secundários.
- `--surface`: `#FFFFFF` — Folha de escrita ativa, modais, cartões focais elevados.
- `--surface-input`: `#FBF7EE` — Campos de entrada (rebaixados em repouso, iluminam para `--surface` no foco).
- `--ink`: `#241E1A` — Texto principal e texto sobre laranja (`14.25:1` sobre papel, `5.52:1` sobre laranja).
- `--locked`: `#6F665D` — Texto secundário e estado bloqueado (`4.87:1` sobre papel).
- `--purple`: `#4B2A7B` — Voz do orientador, botão principal (máximo 1 por tela), foco (`9.49:1` sobre papel).
- `--done`: `#5F6E2F` — Estado concluído e ligação confirmada (`4.84:1`).
- `--orange`: `#E8761E` — Preenchimento de etapa disponível, marca-texto de trecho/evidência, faixa do logotipo.
- `--brand-red`: `#B3261E` — Exclusivo da marca (logotipo, filete, carimbo `ATENÇÃO`).
- `--skipped-bg`: `#EDE7F3` — Fundo para etapas puladas com justificativa (texto `--purple`).
- `--border-subtle`: `rgba(36, 30, 26, 0.10)` / `--border`: `#D9CDB4`.

## 3. Escala Tipográfica
- **`Alfa Slab One` (`--font-display`):** Estritamente peso `400` para o logotipo `EL ORIENTADOR`, carimbos curtos e chamadas curtas de entrada (`/entrar`). Nunca usar negrito nem em títulos longos de seção/painel.
- **`Source Serif 4` (`--font-serif` / `.font-editorial`):** Títulos editoriais (`h1`, `h2` de seções e projetos, `font-weight: 600–700`, `letter-spacing: -0.02em`), citações literais e manuscrito (`18px`, `line-height: 1.65`, medida `65ch–72ch`).
- **`DM Sans` (`--font-sans`):** Controles, navegação, tabelas, rótulos e metadados (`>= 15px` corpo base; `13px` rótulos). Números em contadores, prazos, métricas e porcentagens usam `tabular-nums`.

## 4. Elevação, Superfícies de Navegador e Movimento
- **Elevação sutil:** Papel (`--paper`) → Painel recuado (`--surface-muted` + borda `1px rgba(36,30,26,0.08)`) → Folha/Modal (`--surface` + `--shadow-sheet`).
- **Browser surfaces:** `::selection` em `--orange` com texto `--ink`; scrollbars finas no tom do papel; `:focus-visible` com `2px solid var(--purple)` e `outline-offset: 2px`.
- **Movimento:** `150ms cubic-bezier(0.23, 1, 0.32, 1)` (`--ease-out`) em propriedades específicas (`transform`, `background-color`, `border-color`, `opacity`), `active:scale-[0.98]` nos botões e respeito integral a `@media (prefers-reduced-motion: reduce)`.
- **Acessibilidade:** Alvos interativos `>= 44px`, zero sobreposição no cabeçalho em `720px` (zoom 200%), lista vertical no mobile (`390px`) para Árvore e Mapa.
