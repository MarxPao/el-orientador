# Estratégia Competitiva, Descoberta Global, Síntese Rigorosa & Scanner Web

Data: 13/12/2026 · Branch: `frontend-audit`
Documentos relacionados: [AGENTS.md](file:///C:/Users/rafae/.gemini/antigravity/scratch/el-orientador/AGENTS.md), [DOCUMENTO-MESTRE.md](file:///C:/Users/rafae/.gemini/antigravity/scratch/el-orientador/docs/DOCUMENTO-MESTRE.md), [PRD-CONTRATO.md](file:///C:/Users/rafae/.gemini/antigravity/scratch/el-orientador/docs/PRD-CONTRATO.md), [DECISIONS.md](file:///C:/Users/rafae/.gemini/antigravity/scratch/el-orientador/docs/DECISIONS.md), [06-EVALUATION.md](file:///C:/Users/rafae/.gemini/antigravity/scratch/el-orientador/docs/06-EVALUATION.md).
Referências no irmão `teacher-ai-app`: [SCANNER_LIVRO_WEB.md](file:///C:/Users/rafae/.gemini/antigravity/scratch/teacher-ai-app/docs/historico/SCANNER_LIVRO_WEB.md), [webBookBridge.ts](file:///C:/Users/rafae/.gemini/antigravity/scratch/teacher-ai-app/lib/server/webBookBridge.ts), [bookMap.ts](file:///C:/Users/rafae/.gemini/antigravity/scratch/teacher-ai-app/lib/bookMap.ts), [extension_bridge.py](file:///C:/Users/rafae/.gemini/antigravity/scratch/teacher-ai-app/sidecar/extension_bridge.py).

Legenda epistêmica (`AGENTS.md`): `[Verificado]` conferido em fonte primária no repositório ou nos arquivos lidos; `[Relatado]` obtido por pesquisa web ou relato externo; `[Hipótese]` proposta estratégica a validar após o piloto real.

---

## 1. Cenário Competitivo (Dezembro/2026)

Chat com PDF, busca rápida e síntese multimídia generalista viraram **commodities gratuitas ou de baixo custo** (`US$ 5–20/mês`). Tentar vencer **Google NotebookLM**, **Perplexity** ou **Claude** na força bruta de GPU é derrota certa. O El Orientador precisa **incorporar** velocidade de descoberta e síntese rápida, mas vencer em terreno onde os gigantes globais não entram porque contradiz o modelo generalista deles: **restrição voluntária de IA, prova por código determinístico, governança de edital e adaptação ao ecossistema acadêmico brasileiro**. `[Hipótese]`

### 1.1. Os 4 Grupos de Concorrentes

| Categoria | Principais Players | Pontos Fortes (2026) | Lacunas Críticas para Pós-Graduação / TCC no Brasil |
| :--- | :--- | :--- | :--- |
| **1. Busca & Revisão Sistemática** | **Perplexity** (Deep Research + Spaces; Education Pro `US$ 10/mês`), **Elicit**, **Consensus**, **Scite**, **ResearchRabbit**, **SciSpace** | Descoberta rápida em massa; tabelas de extração (Elicit); citações *apoia/contrasta* (Scite); redes visuais de citações (ResearchRabbit). `[Relatado]` | Sem roteiro metodológico do problema até a entrega; não lê atrás de paywalls/bibliotecas web sem PDF; zero foco em ABNT, editais brasileiros ou autoria auditável; assinaturas separadas em dólar (`US$ 10–49/mês`). `[Relatado]` |
| **2. Estúdio sobre PDFs** | **Google NotebookLM / Gemini Notebook** (Plus/Pro), **Anara** (ex-Unriddle) | Até 50 fontes grátis (300–500 nos planos pagos `US$ 4,99–19,99/mês`), *Mind Maps* direcionáveis, *Audio/Video Overviews* com voz interativa em 50+ idiomas, flashcards e `.pptx`. `[Relatado]` | **"Ilusão de síntese"**: suaviza controvérsias metodológicas, exagera certezas conversacionais nos áudios, exige upload de PDF (não lê leitores fechados) e não gera trilha auditável de escrita nem documento ABNT. `[Relatado]` |
| **3. Socráticos Generalistas** | **Claude** (Projects + Learning Mode / Claude for Education), **ChatGPT** (Study Mode `@study` + Deep Research) | Contexto amplo e prosa acadêmica superior (Claude em Humanas); análise quantitativa/código (ChatGPT). Claude Learning Mode cruza arquivos do projeto. `[Relatado]` | Modo socrático é **voluntário** (1 clique desliga e gera o capítulo inteiro); sem verificação determinística de citações por código; zero *ledger* de proveniência para banca/CNPq. `[Relatado]` |
| **4. Ecossistema Brasil / ABNT** | **Mettzer**, **FastFormat**, **Zotero** | Formatação ABNT NBR 14724 / 6023 automática impecável (Mettzer), gestor de referências e plugins (Zotero). Mettzer oferece assistente *Labor* e antiplágio. `[Relatado]` | Foco em formatação/edição; não confere citações literalmente por código contra PDF/livro, não transforma edital em Contrato (`GP1–GP6`) nem exige defesa em portão socrático. `[Relatado]` |

### 1.2. Matriz Comparativa Direta

| Dimensão | El Orientador (hoje) | Perplexity | NotebookLM | Claude Learning | Elicit / Scite / Anara | Mettzer |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: |
| Descoberta global / Deep Research | Básico (`SciELO`/`BDTD`/`OpenAlex`) `[Verificado]` | **Excelente** | Fraco | Médio | **Excelente** | Não |
| Síntese rápida & mídia (áudio/prancha) | Não (revertido p/ piloto) `[Verificado]` | Bom | **Imbatível** | Bom | Bom | Não |
| Citação conferida por código determinístico | **Sim** ([verify_quotes.py](file:///C:/Users/rafae/.gemini/antigravity/scratch/el-orientador/services/pipeline/app/pipeline/verify_quotes.py)) `[Verificado]` | Não | Não | Não | Parcial | Não |
| Memória de ligações (`suggested`/`confirmed`/`rejected`) | **Sim** `[Verificado]` | Não | Não | Não | Não | Não |
| Roteiro + Gate Socrático (com modo sem IA) | **Sim** `[Verificado]` | Não | Não | Voluntário | Não | Não |
| Contrato de Edital + Teto de IA (`GP1–GP6`) | **Sim** (`PRD-CONTRATO.md`) `[Verificado]` | Não | Não | Não | Não | Não |
| Proveniência + Declaração IA (**CNPq 2.664/2026**) | **Sim** (`provenance_events` + relatório) `[Verificado]` | Não | Não | Não | Não | Parcial |
| Link transparente para o orientador humano | **Sim** `[Verificado]` | Não | Não | Não | Não | Básico |
| ABNT nativa (`.docx` + `abnTeX2`) | **Sim** `[Verificado]` | Não | Não | Não | Não | **Excelente** |
| Validação empírica com usuários/artigos reais | **Reaberta / pendente** (`DECISIONS.md`) `[Verificado]` | Massiva | Massiva | Massiva | Massiva | Massiva |

---

## 2. Onde o El Orientador Perde Hoje vs. Os 4 Fossos Defensáveis

### Onde perde hoje `[Verificado]` / `[Relatado]`
1. **Descoberta global**: Perplexity, Elicit e Consensus entregam varredura e tabelas comparativas em minutos.
2. **Digestão imediata em 30 segundos**: NotebookLM recebe 20 PDFs e entrega áudio e mapa mental instantaneamente.
3. **Validação empírica pendente**: T0.8 e T9.6a ainda não foram medidos em 10 artigos reais com modelo real ([DECISIONS.md](file:///C:/Users/rafae/.gemini/antigravity/scratch/el-orientador/docs/DECISIONS.md)); e nenhum piloto real com 5–10 alunos foi concluído.

### Os 4 Fossos Defensáveis `[Hipótese]`
1. **Fosso 1 — "Cartório de Autoria" (Portaria CNPq nº 2.664/2026)**: entregar o **Dossiê de Processo Autoral** (Prisma de Autoria baseado no ledger `provenance_events`, `ai_usage_log`, etapas concluídas/puladas e transcrição dos portões socráticos) + Declaração de IA pronta no modelo do edital (`GP6`). `[Verificado]` / `[Relatado]`
2. **Fosso 2 — Motor de Contrato (`Edital → Pré-Projeto Aprovado`)**: transformar o edital em requisitos/prazos/critérios com trecho e página conferidos por código, cronograma reverso, trava de Gradiente de Autonomia (`GP4`) e leitura parecerista sem previsão de nota (`GP5`). `[Verificado]`
3. **Fosso 3 — Confiabilidade Auditável contra a "Ilusão de Síntese"**: toda afirmação amarrada a `quote` literal verificada + `page_no` + grau de certeza (`demonstra`/`sugere`/`especula`), validada publicamente em benchmark reproduzível (10 artigos reais: El Orientador vs. NotebookLM vs. Perplexity). `[Hipótese]`
4. **Fosso 4 — Loop B2B2C via Orientador Humano**: o link mágico de relatório economiza tempo real do professor (mostrando leitura efetiva, rejeições e uso de IA), incentivando orientadores a adotarem o app com suas turmas/orientandos. `[Hipótese]`

---

## 3. Arquitetura de Superação em 3 Ondas (Pós-Piloto)

> [!IMPORTANT]
> **Trava de Sequência (Auditoria 13/12/2026)**: Nenhuma das 3 ondas abaixo entra em código antes de concluir (1) a avaliação real `T0.8` + `T9.6a` com 10 artigos reais e modelo real ([06-EVALUATION.md](file:///C:/Users/rafae/.gemini/antigravity/scratch/el-orientador/docs/06-EVALUATION.md)) e (2) o piloto fechado real com 5 a 10 candidatos à pós-graduação. `[Verificado]`

```mermaid
flowchart LR
  subgraph Onda1["Onda 1 — Descoberta Global (API/MCP)"]
    Q["Pergunta / Sementes"] --> FED["repositories.py\nOpenAlex MCP + Semantic Scholar\n+ Crossref + SciELO + BDTD + Unpaywall"]
    FED --> SNOW["Snowballing\n(citações para frente/trás)\n+ Filtro por Contrato"]
  end

  subgraph Onda2["Onda 2 — Scanner Web Chrome (portado do Teacher AI)"]
    EXT["Extensão Chrome\n(sessão logada do aluno:\nCAPES CAFe, Minha Biblioteca,\nPearson, Google Acadêmico)"] -->|"Long-poll 127.0.0.1"| BRIDGE["WebSourceBridge\n(RAM 30min / 400p)"]
    PDF["PDFs Locais\n(document_pages)"] --> PROV
    BRIDGE -->|"SourceMap + pageFingerprints\n(hash, sem texto em disco)"| PROV["SourceContentProvider\n(PdfProvider + WebBookProvider)"]
    SNOW -->|"Import 1 clique"| PROV
  end

  subgraph Onda3["Onda 3 — Síntese & Mídia Orientada à Banca"]
    PROV --> VER["verify_quotes.py\n(quote + printedPage + certeza)"]
    VER --> XRAY["Raio-X 15s por Capítulo/Artigo"]
    VER --> AUDIO["Áudio Crítico\n'Banca em 4 Minutos'"]
    VER --> PLATES["Pranchas SVG/PNG\ncom Fonte ABNT/APA"]
  end
```

---

### 3.1. Onda 1 — Descoberta Global via API/MCP (Sem Scraping do Google Acadêmico)

- **Por que NÃO usar servidor MCP que raspa o Google Acadêmico**: o Google Scholar não possui API oficial; wrappers de scraping violam os Termos de Serviço do Google e sofrem bloqueio de IP / CAPTCHA sob uso real. `[Relatado]`
- **Pilha oficial e aberta (evoluindo [repositories.py](file:///C:/Users/rafae/.gemini/antigravity/scratch/el-orientador/services/pipeline/app/repositories.py))**:
  1. **OpenAlex MCP oficial (`mcp.openalex.org`) + REST API (CC0)**: cobertura de 250M+ obras, grafo de citações, Open Access e forte indexação de **SciELO** e **BDTD/CAPES**. `[Relatado]`
  2. **Semantic Scholar API / MCP**: 200M+ artigos, *influential citations* e papers relacionados. `[Relatado]`
  3. **Crossref + Unpaywall**: metadados canônicos por DOI, flag de retratação (Regra 3) e PDFs legais Open Access. `[Verificado]` / `[Relatado]`
  4. **Snowballing Automático**: a partir de 2 artigos-semente, puxar referências fundadoras (para trás) e artigos recentes que os citam/contrastam (para frente), ranqueando por aderência ao `research_problem` e ao Contrato. `[Hipótese]`
  5. **Importação `.bib` / `.ris` (Google Acadêmico / Zotero / Elicit)**: compatibilidade direta para o aluno trazer buscas externas em 1 clique. `[Hipótese]`

---

### 3.2. Onda 2 — Scanner Web no Chrome (Portado do `teacher-ai-app`)

O diferencial que **nenhum concorrente global possui**: destravar **livros e artigos presos em leitores web acadêmicos brasileiros** (Minha Biblioteca, Biblioteca Virtual Pearson, Pressbooks, Portal de Periódicos CAPES/CAFe) mantendo conformidade estrita às Regras 1, 6 e 10 de [AGENTS.md](file:///C:/Users/rafae/.gemini/antigravity/scratch/el-orientador/AGENTS.md).

Peças já comprovadas no `teacher-ai-app` prontas para adaptação:
1. **Abstração única `SourceContentProvider` (inspirada em [SCANNER_LIVRO_WEB.md](file:///C:/Users/rafae/.gemini/antigravity/scratch/teacher-ai-app/docs/historico/SCANNER_LIVRO_WEB.md#L88-L94))**:
   - `PdfProvider`: lê `document_pages` do PostgreSQL local. `[Verificado]`
   - `WebBookProvider`: busca no cache em RAM; se ausente, despacha job via long-poll para a extensão Chrome na aba em que o aluno está autenticado. `[Verificado]`
2. **Privacidade & Direitos Autorais por Arquitetura ([webBookBridge.ts](file:///C:/Users/rafae/.gemini/antigravity/scratch/teacher-ai-app/lib/server/webBookBridge.ts), [bookMap.ts](file:///C:/Users/rafae/.gemini/antigravity/scratch/teacher-ai-app/lib/bookMap.ts))**:
   - **No banco local**: salva somente índice estrutural (`chapters`/`sections`, `startPage..endPage`, `pageLocators` e `pageFingerprints` com hash curto para detectar mudança de edição). **Nunca grava texto completo em disco.** `[Verificado]`
   - **Na RAM**: cache efêmero de leitura sob demanda (`TTL = 30 min`, teto de `400 páginas`), limpo deterministicamente antes do LLM (cabeçalhos/rodapés repetidos, `latexToText`, teto de 16 páginas por pedido — economia estimada de 10–20% de tokens). `[Verificado]`
3. **Sinergia Direta com o Núcleo do El Orientador**:
   - **Página impressa real (`printedPage`)**: o scanner separa índice do leitor da página impressa no livro (`"p. 89"`), alimentando `verify_quotes.py` com paginação citável na ABNT/APA. `[Verificado]` / `[Hipótese]`
   - **Cláusula de licença (`license.aiBlocked`)**: já modelada em [webBookBridge.ts](file:///C:/Users/rafae/.gemini/antigravity/scratch/teacher-ai-app/lib/server/webBookBridge.ts#L38), conecta-se direto ao Contrato (`GP4`) para bloquear envio ao LLM quando o termo do leitor proibir IA, mantendo leitura/indexação humana. `[Verificado]` / `[Hipótese]`
   - **Clipper de 1 clique no Google Acadêmico / CAPES**: quando o aluno navegar manualmente no Google Scholar ou Portal CAPES, um botão humano na extensão captura metadados/DOI ou o texto da aba aberta para a biblioteca do projeto — sem automação ou scraping contra os termos do Google. `[Hipótese]`
4. **MCP Bidirecional (Futuro)**:
   - *Consumir*: MCP oficial do OpenAlex e Semantic Scholar.
   - *Servir*: expor um servidor MCP local do projeto (`el-orientador-mcp`) para que quem usa Claude Desktop / Cursor consulte `claims` verificados e regras do Contrato sem perder a trava determinística. `[Hipótese]`

> [!NOTE]
> A combinação **App Desktop Local (Regra 10) + Extensão Chrome** cria uma vantagem estrutural sobre SaaS puramente em nuvem (NotebookLM, Perplexity, Elicit), pois opera dentro da sessão autenticada do aluno na máquina dele. `[Hipótese]`

---

### 3.3. Onda 3 — Síntese Rápida & Mídia Orientada à Banca

Entrega a velocidade visual e sonora que atrai usuários para o NotebookLM, porém **sem ilusão de síntese** (toda peça respeita `AGENTS.md` Regras 1, 8 e 9):

1. **Raio-X Estruturado em 15s (por PDF ou capítulo web)**:
   - Extrai em 5 blocos curtos com `quote` + `page_no` + grau de certeza (`demonstra`/`sugere`/`especula`):
     1. *Pergunta & Recorte*
     2. *Método & Amostra*
     3. *Achado Principal (calibrado por certeza)*
     4. *Limitações declaradas pelo próprio autor*
     5. *Diálogo com sua biblioteca (apoia ou contrasta autores já fichados)* `[Hipótese]`
2. **Áudio Crítico de Bolso ("Banca em 4 Minutos")**:
   - Em vez de podcast recreativo genérico, gera um roteiro JSON curto (3–5 min) no formato **"Orientador × Examinador Estrito"**, ancorado 100% nos `claims` verificados e divergências do mapa do aluno, expondo flancos para a arguição real antes de converter para áudio (TTS). `[Hipótese]`
3. **Pranchas de Síntese (Infográficos Acadêmicos SVG/PNG)**:
   - Reativação pós-piloto dos 4 moldes vetoriais (`controversy_matrix`, `concept_timeline`, `method_pipeline`, `evidence_gap_map`) validados pela regra **IG1** (nenhum bloco sem `claim_id` com `quote_verified = true`) e rodapé automático ABNT/APA. `[Hipótese]`

---

## 4. Plano de Sequência e Critério de Desbloqueio

| Fase | Objetivo | Critério de Saída para Avançar |
| :--- | :--- | :--- |
| **0. Rigor & Núcleo (Agora)** | Concluir correções da auditoria (`gate` sem IA, abertura no Roteiro, relatório conforme Regras 8–9) e distribuir local (`output: "export"`, Regra 10). | Fluxo sem bloqueios artificiais e 100% aderente às 12 Regras de `AGENTS.md`. `[Verificado]` |
| **1. Validação Real (`T0.8` + Piloto)** | Rodar [06-EVALUATION.md](file:///C:/Users/rafae/.gemini/antigravity/scratch/el-orientador/docs/06-EVALUATION.md) em **10 artigos reais + modelo real** (incluindo comparativo lado a lado contra NotebookLM/Perplexity) + piloto real com **5–10 candidatos à pós**. | Métricas de verificação literal (`>= 85%`), aceitação de ligações (`>= 50%`) e retenção/preço registradas em `DECISIONS.md`. `[Verificado]` |
| **2. Onda 1 (Descoberta)** | OpenAlex MCP + Semantic Scholar + Unpaywall + Snowballing + importação `.bib`/`.ris`. | Aluno sai de 2 artigos-semente ou uma pergunta para corpus triado em `< 60s`. `[Hipótese]` |
| **3. Onda 2 (Scanner Chrome)** | Portar `WebBookBridge` + extensão do `teacher-ai-app` (`SourceContentProvider`) para CAPES CAFe, Minha Biblioteca, Pearson e Scholar Clipper. | Citações extraídas de livro web sem PDF passando em `verify_quotes.py` com `printedPage`. `[Hipótese]` |
| **4. Onda 3 (Síntese & Mídia)** | Raio-X 15s, Áudio Crítico ("Banca em 4 Minutos") e Pranchas SVG/PNG com legenda ABNT. | Aluno digere capítulo em `< 1 min` sem perder rastreabilidade de página na banca. `[Hipótese]` |
