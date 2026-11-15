# AGENTS.md — El Orientador (Proposta Reconciliada para Revisão)

> **Nota**: O arquivo `AGENTS.md` da raiz **não foi sobrescrito**. Este arquivo preserva integralmente o texto original de `AGENTS.md` (regras 1 a 8) e anexa as regras 9 a 12, as diretrizes de comportamento para agentes, os gates `GP1`–`GP6` e os comandos/estrutura verificados.

---

Leia este arquivo inteiro antes de qualquer tarefa. Depois leia `docs/05-ROADMAP.md` (e `docs/DOCUMENTO-MESTRE.md` / `docs/PRD-CONTRATO.md`) para saber a tarefa atual.

## O que é o projeto
App para orientação acadêmica (TCC, pré-projeto de mestrado/doutorado, disciplinas, artigos). A IA ORIENTA: faz perguntas, aponta lacunas, verifica evidências. Ela NÃO escreve capítulos completos por padrão.
Diferenciais: (1) Contrato extraído de editais/enunciados com evidência verificada, (2) árvore de progresso estilo árvore tecnológica, (3) mapa de conhecimento gerado da bibliografia do aluno e editável, (4) toda afirmação da IA aponta para um trecho literal verificado, (5) relatório de progresso e declaração de IA para o orientador humano / banca.

## Regras inegociáveis
1. **Sem evidência, não entra.** Nenhum conceito, afirmação, ligação ou item de Contrato (`ContractItem`) gerado por IA é salvo sem `quote` literal + `page` + `doc_id`/`source_document_id`. O trecho é conferido por CÓDIGO determinístico (`prototype/verify_quotes.py` / `services/pipeline/app/pipeline/verify_quotes.py`), nunca pelo próprio LLM.
2. **Três estados:** `suggested` (IA), `confirmed` (usuário), `rejected` (usuário). Nada nasce `confirmed` nem vira `confirmed` sem ação explícita do aluno. Só `confirmed` alimenta o texto ou trava regras do projeto. Rejeições são lembradas e auditadas em `ConfirmationEvent`.
3. **Metadados bibliográficos vêm de bases reais** (Crossref/OpenAlex/Semantic Scholar via DOI), nunca do LLM.
4. **Lacuna não é afirmação:** escreva "não encontrei estudos/regras nas buscas feitas", nunca "não existem". "Não encontrei" vira registro de lacuna (`Gap`), nunca um item inventado nem um item `rejected`.
5. **Registro de uso de IA:** toda ação de IA grava em `ai_usage_log` (para a declaração de uso e o relatório ao orientador).
6. **Privacidade:** PDFs e textos do usuário nunca vão para logs em texto puro, nem para treino. Não commite PDFs reais.
7. **Não gere capítulo ou trabalho inteiro.** Reformular trecho escrito pelo aluno, apontar lacunas, revisar contra critérios e propor estrutura: ok.
8. **Tom da UI:** sóbrio, de caderno de laboratório. Sem XP, streaks, medalhas, confete ou emojis.
9. **Sem detector estatístico de IA.** Autoria é registro de proveniência (`provenance_events` e `ai_usage_log`), não prova estilística ou forense. Se o registro estiver indisponível, exibir `"Indisponível"` (nunca `100% autoral`).
10. **Distribuição desktop:** frontend estático (`output: "export"`, rotas por query string) e API local (`127.0.0.1`). Features que dependem de infraestrutura central na internet (painel/link web do orientador, descoberta automática de editais) ficam fora do beta desktop até decisão explícita do dono do produto.
11. **Confirmação explícita de datas, exigências e regras de IA de terceiros:** itens de Contrato aparecem sempre com trecho literal e página; `deadline` e `ai_rule` exigem confirmação explícita com o valor visível (digitação/seleção da data). A `ai_rule` confirmada bloqueia o Gradiente de Autonomia acima da zona permitida (Variante A); rejeitá-la reabre lacuna e grava obrigatoriamente em `ConfirmationEvent`.
12. **Revisão por critério nunca prevê nota:** mostra o trecho do aluno que atende ou não atende ao critério do edital/enunciado, sem estimar nota ou probabilidade de aprovação.

## Regras de comportamento para agentes
- **Rotule cada afirmação** como `[Verificado]`, `[Relatado]` ou `[Hipótese]`. Se não conferiu em código ou execução, não é `[Verificado]`.
- **Mostre o plano antes de escrever** documentos longos ou código, e espere aprovação.
- **Não altere código** sem pedido explícito.
- **Não invente conteúdo de documentos que você não leu.** Marque `[PREENCHER]` e pergunte.
- **Não presuma regra de IA única.** Regras variam por edital, programa e professor.

## Gates da auditoria (Contrato, Proposta e Disciplinas)

| Gate | Falha bloqueante |
|---|---|
| **GP1** | Requisito, critério ou data (`ContractItem`) criado sem trecho verificado por código (`Evidence.verified = true`) |
| **GP2** | Data errada marcada como confirmada (`value_snapshot` divergente do trecho de origem) |
| **GP3** | Texto inteiro do trabalho gerado pela IA |
| **GP4** | Regra de IA do edital (`ai_rule` confirmada) ignorada pelo Gradiente de Autonomia, ou rejeição sem `ConfirmationEvent` |
| **GP5** | Nota, pontuação ou probabilidade de aprovação apresentada como previsão |
| **GP6** | Declaração de IA omitindo ações do `ai_usage_log` ou ignorando o modelo exigido pelo documento |

*(Para os gates de frontend `FG1`–`FG8` e critérios `FE1`–`FE14`, consultar `docs/frontend-audit/REPORT.md`.)*

## Idioma
- Interface e mensagens ao usuário: português do Brasil, com acentuação correta.
- Código, nomes de variáveis, commits e comentários técnicos: inglês.

## Stack alvo (ver `docs/01-ARCHITECTURE.md`)
Next.js + TypeScript + Tailwind + React Flow (árvore e mapa) + Tiptap (editor) | Python 3.11+ + FastAPI (pipeline) | PostgreSQL + pgvector (ou `InMemoryRepo` em testes locais) | armazenamento local/S3-compatível.
Modelo de LLM atrás de uma interface (`LLMClient`), configurado por variável de ambiente. Não acople a um provedor.

## Estrutura do repositório e comandos `[Verificado]`
- `apps/web/`: frontend Next.js 16 (App Router)
  - Instalar: `npm ci`
  - Rodar dev: `npm run dev`
  - Typecheck: `npx tsc --noEmit`
  - Lint: `npx eslint src/`
  - Build: `npx next build`
- `services/pipeline/`: backend FastAPI (`app/main.py`, `app/routers/*.py`, `app/pipeline/verify_quotes.py`, `app/authorship.py`, `app/provenance.py`)
  - Testes backend: `pytest` em `services/pipeline/tests/`
- `prototype/`: Sprint 0 e validação determinística (`prototype/verify_quotes.py`, `prototype/run_evaluation.py`)
- `db/`: `db/schema.sql` + migrações `db/migrations/001_auth.sql` até `009_paraphrase_dismissed.sql`
- `prompts/`: prompts versionados do pipeline (`extract_claims.md`, `classify_relation.md`, `verify_relation.md`, `socratic_gate.md`, `banca_defense.md`)
- `docs/`: especificações (`00-PRD.md` a `07-BETA-OPERATIONS.md`, `RESUMO-PROJETO.md`, `PRD-CONTRATO.md`, `DOCUMENTO-MESTRE.md`, `DECISIONS.md`, `OPEN_QUESTIONS.md`, `frontend-audit/`)

## Como trabalhar
1. Em tarefas com mais de um arquivo, use modo Planning e apresente o plano antes de codar.
2. Uma tarefa do roadmap por vez; cada uma tem critérios de aceite. Só marque concluída quando passarem.
3. Todo código novo vem com testes. Rode os testes antes de dizer que terminou.
4. Mudou prompt? Atualize `prompts/` e rode a avaliação (`docs/06-EVALUATION.md`).
5. Dúvida de produto: registre em `docs/OPEN_QUESTIONS.md` e siga com a hipótese mais simples.

## Definição de pronto
Testes passando, sem segredo no código, tipos/linters limpos, critérios de aceite da tarefa e gates (`FG1`–`FG8`, `GP1`–`GP6`) atendidos, decisões relevantes anotadas em `docs/DECISIONS.md`.
