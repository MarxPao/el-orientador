# El Orientador — Documento Mestre (Reconciliado)

Data: 13/11/2026.
Reconciliado contra o repositório (`9825d7d`), [docs/RESUMO-PROJETO.md](file:///C:/Users/rafae/.gemini/antigravity/scratch/el-orientador/docs/RESUMO-PROJETO.md) e [docs/00-PRD.md](file:///C:/Users/rafae/.gemini/antigravity/scratch/el-orientador/docs/00-PRD.md).

Legenda: `[Verificado]` conferido em fonte ou execução no repositório; `[Relatado]` vem de fonte externa ou do handoff, não conferido; `[Hipótese]` a validar; `[PREENCHER]` lacuna.

## 1. Visão

Orientar o aluno na escrita acadêmica sem escrever por ele. O diferencial é a integridade: cada afirmação tem evidência verificada por código, a IA é registrada e a autoria é proveniência, não prova. `[Relatado]`

Estratégia de uso constante, não pontual: `[Hipótese]`
- **Proposta** (pré-projeto de seleção ou bolsa) é o motor de aquisição, por ter urgência e prazo.
- **Disciplinas** (trabalhos do dia a dia) é o motor de retenção, por ser semanal.
- O elo é uma **biblioteca única** que cresce a cada leitura e alimenta o mapa de conhecimento do TCC ou do pré-projeto.

## 2. Princípios

Ver [AGENTS.md](file:///C:/Users/rafae/.gemini/antigravity/scratch/el-orientador/AGENTS.md) e o diff proposto em [docs/AGENTS-RECONCILIADO.md](file:///C:/Users/rafae/.gemini/antigravity/scratch/el-orientador/docs/AGENTS-RECONCILIADO.md).
Resumo: sem evidência não entra; três estados (`suggested`, `confirmed`, `rejected`); metadados reais via DOI; lacuna não é afirmação; log de toda ação de IA em `ai_usage_log`; sem texto inteiro por padrão; sem detector estatístico de IA; distribuição desktop (`output: "export"` + API local); UI sóbria sem XP, medalhas, confete ou emojis. `[Verificado]`

## 3. Mapa de peças existentes no repositório `[Verificado]`

| Peça | Papel e estado real no código (`9825d7d`) | Arquivos principais (`[Verificado]`) |
|---|---|---|
| **Pipeline de PDF e verificação literal (`verify_quotes.py`)** | Extrai texto por página (`PyMuPDF` + OCR em `003_jobs_ocr.sql`) e verifica trechos com `MIN_QUOTE_CHARS = 20` nos modos `exact` (NFKC, hifenização de quebra de linha, espaços) e `loose` (alfanumérico). | [prototype/verify_quotes.py](file:///C:/Users/rafae/.gemini/antigravity/scratch/el-orientador/prototype/verify_quotes.py), [services/pipeline/app/pipeline/verify_quotes.py](file:///C:/Users/rafae/.gemini/antigravity/scratch/el-orientador/services/pipeline/app/pipeline/verify_quotes.py) |
| **Árvore de progresso** | Grafo `@xyflow/react` com estados `locked`, `available`, `done`, `skipped`, `needs_review` e templates (`tcc.json`, `pre_projeto_mestrado.json`); vira "modo sprint" na Proposta `[Hipótese]`. | [tree-view.tsx](file:///C:/Users/rafae/.gemini/antigravity/scratch/el-orientador/apps/web/src/app/projetos/[id]/arvore/tree-view.tsx), [services/pipeline/app/tree.py](file:///C:/Users/rafae/.gemini/antigravity/scratch/el-orientador/services/pipeline/app/tree.py) |
| **Gate socrático** | Diálogo por turnos antes de concluir etapa, com opção de pular com justificativa que vai ao relatório; nunca testado com alunos `[Relatado]`. *(Auditoria `AUD-06`: possui hoje atalho `"Concluir sem perguntas"` que deve ser removido).* | [gate-dialog.tsx](file:///C:/Users/rafae/.gemini/antigravity/scratch/el-orientador/apps/web/src/app/projetos/[id]/arvore/gate-dialog.tsx), [services/pipeline/app/gate.py](file:///C:/Users/rafae/.gemini/antigravity/scratch/el-orientador/services/pipeline/app/gate.py) |
| **Gradiente de Autonomia** | Escala contínua `0–100%` em **5 zonas**: Zona 1 (`0–15%` Socrático puro, 0% texto), Zona 2 (`16–35%` Ortografia/gramática estrita), Zona 3 (`36–60%` Estilo acadêmico, limiar COPE 60%), Zona 4 (`61–80%` Co-escrita híbrida c/ citação), Zona 5 (`81–100%` Parágrafo ancorado em citações verificadas). | [services/pipeline/app/authorship.py](file:///C:/Users/rafae/.gemini/antigravity/scratch/el-orientador/services/pipeline/app/authorship.py#L7-L13), [editor-view.tsx](file:///C:/Users/rafae/.gemini/antigravity/scratch/el-orientador/apps/web/src/app/projetos/[id]/editor/editor-view.tsx#L45-L106) |
| **Simulador de banca e análise dialética** | Sessões de arguição por turnos com rubrica (`defesa`), Mesa de Confronto A×B e detector de parágrafos "vagão de trem" (`boxcar`). | [defesa/page.tsx](file:///C:/Users/rafae/.gemini/antigravity/scratch/el-orientador/apps/web/src/app/projetos/[id]/defesa/page.tsx), [services/pipeline/app/banca.py](file:///C:/Users/rafae/.gemini/antigravity/scratch/el-orientador/services/pipeline/app/banca.py), [text_analysis.py](file:///C:/Users/rafae/.gemini/antigravity/scratch/el-orientador/services/pipeline/app/text_analysis.py) |
| **Referências verificadas, Tiptap, DOCX/LaTeX ABNT** | Busca em Crossref/OpenAlex/Semantic Scholar/SciELO/BDTD, editor `@tiptap/react` com picker `@citation` e exportação `.docx` e pacote `.zip` LaTeX/ABNT. | [referencias/page.tsx](file:///C:/Users/rafae/.gemini/antigravity/scratch/el-orientador/apps/web/src/app/projetos/[id]/referencias/page.tsx), [export_docx.py](file:///C:/Users/rafae/.gemini/antigravity/scratch/el-orientador/services/pipeline/app/export_docx.py), [export_latex.py](file:///C:/Users/rafae/.gemini/antigravity/scratch/el-orientador/services/pipeline/app/export_latex.py) |
| **Declaração de IA e Prisma de Autoria** | Ledger de proveniência (`006_provenance.sql`: `ai_draft`, `ai_coauthor`, `ai_polish`, `ai_paraphrase`, `paste`) + `ai_usage_log` + anexo de declaração no DOCX e em `/relatorio`. *(Auditoria `AUD-01`: corrigir fallback `DEFAULT_PRISM` offline).* | [services/pipeline/app/provenance.py](file:///C:/Users/rafae/.gemini/antigravity/scratch/el-orientador/services/pipeline/app/provenance.py), [reports.py](file:///C:/Users/rafae/.gemini/antigravity/scratch/el-orientador/services/pipeline/app/reports.py) |
| **Mapa de conhecimento e biblioteca** | Grafo de conceitos e ligações (`suggested`, `confirmed`, `rejected`) com painel de evidência e detecção de lacunas (`gaps.py`). *(Auditoria `AUD-04`: adicionar rótulo `"experimental"` na UI).* | [map-view.tsx](file:///C:/Users/rafae/.gemini/antigravity/scratch/el-orientador/apps/web/src/app/projetos/[id]/mapa/map-view.tsx), [services/pipeline/app/gaps.py](file:///C:/Users/rafae/.gemini/antigravity/scratch/el-orientador/services/pipeline/app/gaps.py) |

## 4. Conceito central: o Contrato

Requisitos, critérios, prazos e regras de IA extraídos de um documento de origem (edital, enunciado, plano de ensino), cada item com trecho literal e página verificados por código (`verify_quotes.py`), em estado `suggested` até o aluno confirmar. Detalhes em [docs/PRD-CONTRATO.md](file:///C:/Users/rafae/.gemini/antigravity/scratch/el-orientador/docs/PRD-CONTRATO.md).

Fluxo único para TCC, Proposta e Trabalho: Contrato → etapas → texto do aluno → revisão por critério → declaração de IA → exportação.

## 5. Feature A: Proposta

Foco inicial: seleção de mestrado e doutorado. Iniciação científica não foi pesquisada. `[Relatado]`

Fluxo:
1. Edital (PDF) vira Contrato.
2. Cronograma reverso a partir do prazo real (modo sprint).
3. Escrita por camadas (problema, justificativa, objetivos, método, cronograma), gate socrático leve, nunca o texto inteiro.
4. Verificador de coerência (objetivo, método, cronograma) e detector "vagão de trem".
5. Leitura de parecerista: por critério, mostra o trecho do aluno que atende ou não. Não prevê nota (`GP5`).
6. Ensaio de defesa oral.
7. Checklist final de conformidade.
8. Declaração de IA no formato do edital (`GP6`).

A regra de IA extraída e confirmada no Contrato bloqueia o teto do Gradiente de Autonomia (Variante A, `GP4`), permitindo rejeição auditada em `ConfirmationEvent` se a extração falhar.

## 6. Feature B: Disciplinas

Disciplina (semestre) → Trabalho (tipo, enunciado, prazo, critérios) → etapas leves. Tipos iniciais `[Hipótese]`: fichamento, resenha, resumo, relatório, seminário, estudo de caso, artigo de disciplina.

Ganchos: enunciado ou plano de ensino vira Contrato; tela "Hoje" com entregas da semana e próximo passo de 15 a 25 min; fichamento rápido com citação verificada e referência ABNT; revisão pré-entrega contra os critérios do professor, sem reescrever; declaração de IA por trabalho; modos Rápido (`Zona 1–2`), Orientado (`Zona 3`) e Profundo (`Zona 4–5`, se permitido pelo Contrato) ligados ao Gradiente `[Hipótese]`.

## 7. Monitoramento de editais

Posição confirmada em 13/11/2026:
- **Beta:** o modelo de dados do Contrato já nasce preparado (`origin_url`, `file_hash`, `version`, `supersedes_id`, `key`, `diverges_from_item_id`), sem monitoramento automático.
- **Fase 2:** verificação manual (botão) ou ao abrir o app (desenho em [docs/PRD-CONTRATO.md](file:///C:/Users/rafae/.gemini/antigravity/scratch/el-orientador/docs/PRD-CONTRATO.md), §9).
- Segue aberto (`Decisões 4 e 5`) se haverá descoberta de editais novos e notificações locais.

## 8. Evidências da pesquisa (todas `[Relatado]`)

- Portaria CNPq 2664/2026 (6/3/2026): proponente deve declarar uso de IA generativa. Fonte: nota de comitê do CNPq. Detalhes da Portaria não conferidos no texto oficial.
- O CNPq não proíbe o uso de IA (blog, fonte secundária).
- Edital PPGAdm/UFV 2026.2: IA só em atividades auxiliares, com modelo de declaração. A consequência para uso não ético estava em trecho truncado e não foi confirmada.
- Pré-projeto eliminatório e qualitativo, avaliado pelo orientador com carta de aceite (UCS).
- Pré-projeto com nota ponderada: valor científico e originalidade 0,30; domínio de autores e linguagem científica 0,30 (UFMS).
- Exame oral de até 20 minutos (UCDB). Defesa do pré-projeto no cronograma (UFMS).
- Mestrados profissionais costumam pedir carta de intenção ou memorial.
- Doutorado UFRGS PPGC com inscrições de ago/2026 a fev/2027.
- Fonte fraca: vedado inserir projetos de terceiros em IA generativa para pareceres. Conferir na Portaria.

## 9. Riscos e lacunas

- Extração errada de prazo ou exigência é o pior caso. Mitigação: trecho e página sempre visíveis, confirmação explícita obrigatória, "não encontrei" legítimo (`Gap`).
- Escopo grande; cada tipo de documento exige rubrica e teste próprios.
- Retenção semanal é hipótese não validada.
- Concorrentes dessas duas features e editais de iniciação científica não foram pesquisados (há levantamento inicial de concorrentes gerais em `docs/RESUMO-PROJETO.md:38-69`).
- Regras de IA variam por edital, programa e professor.
- Custo de IA por uso diário deve ser medido.

## 10. Decisões

Respondidas em 13/11/2026:
1. **Primeiro público**: seleção de pós, como premissa do PRD (a confirmar validação em campo).
2. **Edital que restringe IA**: **Variante A confirmada** — bloquear o Gradiente acima da zona permitida, com opção de rejeitar o item `ai_rule` gravando obrigatoriamente em `ConfirmationEvent`.
3. **Monitoramento no Beta vs Fase 2**: **Confirmado** — Beta apenas com campos de versão, `file_hash` e `origin_url`; Fase 2 iniciando com verificação manual ou ao abrir o app.

Abertas:
4. **Preço**: passe por proposta, só passe por semestre, ou ambos (faixa levantada em `docs/RESUMO-PROJETO.md:64`: R$ 89 a 149 por projeto/semestre ou R$ 25 a 50/mês).
5. **Notificações locais e descoberta de editais novos**: entram na Fase 2 via agendador/servidor ou apenas acompanhamento de editais já enviados pelo aluno?

## 11. Sequência sugerida `[Hipótese]`

1. Aprovar o `PRD-CONTRATO.md` e rodar o teste manual com um edital real (gabarito em `PRD-CONTRATO.md`, §11).
2. Concluir/reconciliar a auditoria (`FE1`–`FE14` já entregues em [docs/frontend-audit/REPORT.md](file:///C:/Users/rafae/.gemini/antigravity/scratch/el-orientador/docs/frontend-audit/REPORT.md); verificar escopo de eventual `FE15`) e incorporar os componentes compartilhados do Contrato ao `REFACTOR-PLAN.md`.
3. Executar a refatoração do frontend + motor do Contrato.
4. Proposta, testada com 5 a 10 candidatos reais.
5. Disciplinas no início do semestre.
6. Monitoramento (Fase 2), conforme decisões 4 e 5.

## 12. Documentos relacionados

- [AGENTS.md](file:///C:/Users/rafae/.gemini/antigravity/scratch/el-orientador/AGENTS.md) e [docs/AGENTS-RECONCILIADO.md](file:///C:/Users/rafae/.gemini/antigravity/scratch/el-orientador/docs/AGENTS-RECONCILIADO.md): regras do produto e dos agentes.
- [docs/PRD-CONTRATO.md](file:///C:/Users/rafae/.gemini/antigravity/scratch/el-orientador/docs/PRD-CONTRATO.md): especificação do Contrato.
- [docs/RESUMO-PROJETO.md](file:///C:/Users/rafae/.gemini/antigravity/scratch/el-orientador/docs/RESUMO-PROJETO.md) e [docs/00-PRD.md](file:///C:/Users/rafae/.gemini/antigravity/scratch/el-orientador/docs/00-PRD.md): visão inicial e MVP original.
- [docs/frontend-audit/REPORT.md](file:///C:/Users/rafae/.gemini/antigravity/scratch/el-orientador/docs/frontend-audit/REPORT.md): auditoria independente de frontend (`FE1`–`FE14` e `FG1`–`FG8`).
