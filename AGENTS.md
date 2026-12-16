# AGENTS.md — El Orientador

Leia este arquivo inteiro antes de qualquer tarefa. Depois leia `docs/05-ROADMAP.md` para saber a tarefa atual.

## O que é o projeto
App web para orientação acadêmica (TCC, pré-projeto de mestrado/doutorado, artigos). A IA ORIENTA: faz perguntas, aponta lacunas, verifica evidências. Ela NÃO escreve capítulos completos por padrão.
Diferenciais: (1) árvore de progresso estilo árvore tecnológica, (2) mapa de conhecimento gerado da bibliografia do aluno e editável, (3) toda afirmação da IA aponta para um trecho literal verificado, (4) relatório de progresso para o orientador humano.

## Regras inegociáveis
1. **Sem evidência, não entra.** Nenhum conceito, afirmação ou ligação gerada por IA é salvo sem `quote` literal + `page` + `doc_id`. O trecho é conferido por CÓDIGO determinístico (`prototype/verify_quotes.py`), nunca pelo próprio LLM.
2. **Três estados de ligação:** `suggested` (IA), `confirmed` (usuário), `rejected` (usuário). Só `confirmed` alimenta o texto. Rejeições são lembradas para não sugerir de novo.
3. **Metadados bibliográficos vêm de bases reais** (Crossref/OpenAlex/Semantic Scholar via DOI), nunca do LLM.
4. **Lacuna não é afirmação:** escreva "não encontrei estudos nas buscas feitas", nunca "não existem estudos".
5. **Registro de uso de IA:** toda ação de IA grava em `ai_usage_log` (para a declaração de uso e o relatório ao orientador).
6. **Privacidade:** PDFs e textos do usuário nunca vão para logs em texto puro, nem para treino. Não commite PDFs reais.
7. **Não gere capítulo inteiro.** Reformular trecho escrito pelo aluno, apontar lacunas e propor estrutura: ok.
8. **Tom da UI:** sóbrio, de caderno de laboratório. Sem XP, medalhas, confete ou emojis.
9. **Sem detector estatístico de IA.** Autoria é registro de proveniência (`provenance_events` e `ai_usage_log`), não prova estilística ou forense. Se o registro estiver indisponível, exibir `"Indisponível"` (nunca `100% autoral`).
10. **Distribuição desktop:** frontend estático (`output: "export"`, rotas por query string) e API local (`127.0.0.1`). Features que dependem de infraestrutura na internet ficam fora do beta desktop até decisão explícita do dono do produto.
11. **Confirmação explícita de datas, exigências e regras de IA de terceiros (Contrato):** itens extraídos de editais/enunciados sempre aparecem com trecho literal (`>= 20` chars) e página verificados por código (`verify_quotes.py`); `deadline` e `ai_rule` exigem confirmação explícita com o valor visível (digitação/seleção da data). A `ai_rule` confirmada bloqueia o Gradiente de Autonomia acima da zona permitida (Variante A); rejeitá-la reabre lacuna e grava obrigatoriamente em `ConfirmationEvent`.
12. **Revisão por critério nunca prevê nota:** mostra o trecho do aluno que atende ou não atende ao critério, sem estimar nota ou probabilidade de aprovação.
13. **IA não dá veredito sobre o trabalho do aluno:** todo julgamento de texto ou resposta do aluno passa por `services/pipeline/app/judgment.py` (achados com trecho literal verificado, maioria de 3 amostras, sem elogio, sem nota, sem aprovação). Relevância, originalidade e expectativa da banca são perguntas para o orientador humano. Ver `.agents/skills/julgamento-ia/SKILL.md`; travado por `tests/test_judgment_architecture.py`.

## Regras de comportamento para agentes
- **Rotule cada afirmação** como `[Verificado]`, `[Relatado]` ou `[Hipótese]`. Se não conferiu, não é `[Verificado]`.
- **Mostre o plano antes de escrever** documentos longos ou código, e espere aprovação.
- **Não altere código** sem pedido explícito.
- **Não invente conteúdo de documentos que você não leu.** Marque `[PREENCHER]` e pergunte.
- **Não presuma regra de IA única.** Regras variam por edital, programa e professor.

## Gates da auditoria (Contrato, Proposta e Disciplinas)
| Gate | Falha bloqueante |
|---|---|
| GP1 | Requisito, critério ou data (`ContractItem`) criado sem trecho verificado por código (`Evidence.verified = true`) |
| GP2 | Data errada marcada como confirmada (`value_snapshot` divergente do trecho de origem) |
| GP3 | Texto inteiro do trabalho gerado pela IA |
| GP4 | Regra de IA do edital (`ai_rule` confirmada) ignorada pelo Gradiente de Autonomia, ou rejeição sem `ConfirmationEvent` |
| GP5 | Nota, pontuação ou probabilidade de aprovação apresentada como previsão |
| GP6 | Declaração de IA omitindo ações do `ai_usage_log` ou ignorando o modelo exigido pelo documento |

## Idioma
- Interface e mensagens ao usuário: português do Brasil, com acentuação correta.
- Código, nomes de variáveis, commits e comentários técnicos: inglês.

## Stack alvo (sugerida, ver docs/01-ARCHITECTURE.md)
Next.js + TypeScript + Tailwind + React Flow (árvore e mapa) + Tiptap (editor) | Python 3.11 + FastAPI (pipeline) | PostgreSQL + pgvector | armazenamento S3-compatível.
Modelo de LLM atrás de uma interface (`LLMClient`), configurado por variável de ambiente. Não acople a um provedor.

## Estrutura do repositório
- `apps/web/` frontend Next.js 16 (`npm ci`, `npm run dev`, `npx tsc --noEmit`, `npx eslint src/`, `npx next build`)
- `services/pipeline/` backend FastAPI (`app/main.py`, `app/routers/*.py`, `app/pipeline/verify_quotes.py`, `app/authorship.py`, `app/provenance.py`; testes com `pytest` em `services/pipeline/tests/`)
- `docs/` especificações (PRD, Contrato, Documento Mestre, arquitetura, dados, pipeline, UX, roadmap, avaliação, `frontend-audit/`)
- `db/schema.sql` + `db/migrations/001_auth.sql`..`009_paraphrase_dismissed.sql`
- `prompts/` prompts versionados do pipeline
- `prototype/` Sprint 0: validação do pipeline (`prototype/verify_quotes.py`)
- `.agents/` regras, workflows e skills do Antigravity

## Como trabalhar
1. Em tarefas com mais de um arquivo, use modo Planning e apresente o plano antes de codar.
2. Uma tarefa do roadmap por vez; cada uma tem critérios de aceite. Só marque concluída quando passarem.
3. Todo código novo vem com testes. Rode os testes antes de dizer que terminou.
4. Mudou prompt? Atualize `prompts/` e rode a avaliação (`docs/06-EVALUATION.md`).
5. Dúvida de produto: registre em `docs/OPEN_QUESTIONS.md` e siga com a hipótese mais simples.

## Definição de pronto
Testes passando, sem segredo no código, tipos/linters limpos, critérios de aceite da tarefa atendidos, decisões relevantes anotadas em `docs/DECISIONS.md`.
