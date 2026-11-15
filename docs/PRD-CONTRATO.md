# PRD — Contrato (El Orientador)

Data: 13/11/2026. Rascunho reconciliado com o repositório (`9825d7d`) para aprovação final. Sem alteração de código.
Documentos relacionados: [AGENTS.md](file:///C:/Users/rafae/.gemini/antigravity/scratch/el-orientador/AGENTS.md), [DOCUMENTO-MESTRE.md](file:///C:/Users/rafae/.gemini/antigravity/scratch/el-orientador/docs/DOCUMENTO-MESTRE.md).

Legenda: `[Verificado]` conferido em fonte ou execução no repositório; `[Relatado]` vem do handoff ou de fonte externa, não conferido; `[Hipótese]` proposta de desenho, a validar; `[PREENCHER]` lacuna.

## 1. Problema e objetivo

Cada entrega acadêmica tem regras externas (edital, enunciado, plano de ensino). O aluno lê na pressa e perde exigências, prazos e restrições de IA. `[Relatado]`

O Contrato transforma esse documento de origem em uma lista de itens estruturados, cada um com trecho literal e página verificados por código, que o aluno confirma. É a regra "sem evidência não entra" (`AGENTS.md:10`) aplicada a documentos de terceiros. `[Relatado]`

Fluxo único: Contrato → etapas → texto do aluno → revisão por critério → declaração de IA → exportação. `[Relatado]`

## 2. Escopo

Dentro do beta:
- Extração de Contrato a partir de PDF ou texto colado, com evidência verificada por código.
- Confirmação, rejeição e registro de lacunas.
- Regra de IA do documento configurando e travando o teto do Gradiente de Autonomia (Variante A, §6).
- Componentes compartilhados para o frontend (proposta de contrato visual, §7).
- Modelo de dados já preparado para versões e monitoramento (`origin_url`, `file_hash`, `version`, §3 e §9).

Fora do beta:
- Monitoramento automático e descoberta de editais (Fase 2, §9).
- Previsão de nota (proibida por `GP5`), detector estatístico de IA (proibido), notificações locais (`Decisão 4` pendente). `[Relatado]`

Premissa: primeiro público é seleção de mestrado e doutorado. Iniciação científica e bolsa de programa cursado ficam para depois. `[Hipótese]`

## 3. Modelo de dados (esboço) `[Hipótese]`

**SourceDocument**
- `id`, `kind` (`edital`, `enunciado`, `plano_ensino`), `title`
- `origin` (`upload`, `paste`, `url`), `origin_url` (nulo se não houver)
- `file_hash`, `fetched_at`, `page_count`, `has_text_layer`
- `version` (inteiro, começa em 1), `supersedes_id` (nulo na primeira versão)

**Contract**
- `id`, `owner_type` (`tcc`, `proposal`, `assignment`), `owner_id`
- `source_document_id` (versão corrente)
- `created_at`

**ContractItem**
- `id`, `contract_id`
- `kind`: `section`, `limit`, `criterion`, `deadline`, `ai_rule`, `format`, `other`
- `key`: identificador estável dentro do Contrato (ex.: `deadline.inscricao`), usado para comparar versões
- `label`, `value` (JSON estruturado), `weight` (nulo se não houver)
- `state`: `suggested`, `confirmed`, `rejected`
- `evidence_id`
- `diverges_from_item_id` (nulo; usado na reextração, §9)

**Evidence**
- `id`, `source_document_id`, `page`, `quote`
- `verified` (booleano), `verified_at`, `verifier_version`
- `match_kind`: `exact` ou `loose` (alinhado ao verificador existente em `verify_quotes.py` e `db/schema.sql:87`, que normaliza espaços, quebras de linha com hifenização e pontuação) `[Verificado]`

**Gap**
- `id`, `contract_id`, `expected_kind`, `note` (ex.: `"não encontrei regra de IA nas buscas feitas"`), `resolved_by_item_id`

**ConfirmationEvent**
- `id`, `item_id`, `from_state`, `to_state`, `value_snapshot`, `user_input`, `at`

Regras de integridade:
- `ContractItem` só existe com `Evidence.verified = true`. Se a verificação falhar, o item não é criado e, se couber, cria-se um `Gap`. (`GP1`)
- `ConfirmationEvent.value_snapshot` guarda o valor exato confirmado ou rejeitado, e `user_input` registra o valor digitado (na confirmação de `deadline`/`ai_rule`) ou a justificativa (na rejeição de `ai_rule`), para auditar `GP2` e `GP4`.
- Toda chamada de IA do pipeline grava em `ai_usage_log` (`db/schema.sql:160-171`). `[Verificado]`

## 4. Estados e transições

```
suggested ──confirmar──▶ confirmed
suggested ──rejeitar───▶ rejected
confirmed ──editar─────▶ suggested   (novo evento; o valor antigo fica no histórico)
rejected  ──reabrir────▶ suggested
```

- Nada nasce `confirmed`. `[Relatado]`
- Itens do tipo `deadline` e `ai_rule` (e exigências marcadas como obrigatórias) exigem confirmação explícita com o valor visível. Para datas, o aluno digita ou seleciona a data em vez de um "ok" genérico. `[Relatado]` (exigência); `[Hipótese]` (mecanismo)
- Qualquer transição (incluindo `suggested → rejected` e `confirmed → suggested`) grava um `ConfirmationEvent` imutável. Rejeitar um `ai_rule` exige motivo em `user_input` e mantém registro no histórico/relatório para não virar atalho silencioso. `[Hipótese]`
- "Não encontrei" não é estado: é `Gap`. `[Relatado]`

## 5. Extração com evidência

Estado atual do verificador no repositório (`[Verificado]` em [prototype/verify_quotes.py](file:///C:/Users/rafae/.gemini/antigravity/scratch/el-orientador/prototype/verify_quotes.py#L1-L104) e [services/pipeline/app/pipeline/verify_quotes.py](file:///C:/Users/rafae/.gemini/antigravity/scratch/el-orientador/services/pipeline/app/pipeline/verify_quotes.py)):
- Impõe `MIN_QUOTE_CHARS = 20` (`line 14`).
- `exact` (`normalize_with_map(..., loose=False)`): aplica NFKC, unifica aspas/travessões, junta palavras quebradas por hífen em fim de linha (`-\r\n`), colapsa espaços e aplica `casefold()`.
- `loose` (`normalize_with_map(..., loose=True)`): compara apenas caracteres alfanuméricos (`isalnum()`), retornando os offsets reais (`start`, `end`) no texto original da página.
- Tenta primeiro a `expected_page`; se não achar, varre as demais páginas e devolve a página real onde o trecho está (`lines 94-103`).

Pipeline proposto para o Contrato `[Hipótese]`:
1. Ler o PDF e extrair texto por página. Se não houver camada de texto (`has_text_layer = false`), o app avisa e não tenta inferir (OCR explícito em `db/migrations/003_jobs_ocr.sql` fica sujeito a aviso claro de qualidade).
2. Pedir ao modelo itens estruturados com `quote` (frase completa do edital com `>= 20` caracteres contendo o prazo/regra) e `page` para cada um.
3. O código (`verify_quote`) verifica se `quote` existe na `page` indicada (`exact`, depois `loose`). Se falhar nas duas (ou tiver `< 20` chars), o item é descartado e a falha é registrada.
4. Itens aprovados entram como `suggested` com a `Evidence`.
5. O que se esperava e não foi encontrado (data de inscrição, regra de IA, critérios) vira `Gap`.

Pontos de falha prováveis, a cobrir com testes de editais reais: tabelas de pesos que quebram entre páginas, anexos e apêndices com itens obrigatórios, hifenização, PDFs escaneados, datas curtas fora de frase contextual (`< 20` chars), formatos variados de data e retificações de edital.

O custo de IA por extração é desconhecido e precisa ser medido. `[Relatado]`

## 6. Regra de IA e Gradiente de Autonomia

O item `ai_rule` é extraído como qualquer outro, com trecho e página, e só configura o Gradiente depois de confirmado. `[Relatado]`

### Níveis reais do Gradiente de Autonomia no código `[Verificado]`

Em [services/pipeline/app/authorship.py](file:///C:/Users/rafae/.gemini/antigravity/scratch/el-orientador/services/pipeline/app/authorship.py#L7-L13) e [editor-view.tsx](file:///C:/Users/rafae/.gemini/antigravity/scratch/el-orientador/apps/web/src/app/projetos/[id]/editor/editor-view.tsx#L45-L106), o Gradiente é uma escala contínua de `0–100%` dividida em **5 zonas**:
- **Zona 1 (`0–15%`, mode `socratic`)**: Orientador Socrático Puro — `0%` de intervenção no texto; apenas perguntas e verificação de evidências.
- **Zona 2 (`16–35%`, mode `polish`)**: Revisão Ortográfica e Gramatical Estrita — corrige apenas ortografia, pontuação e concordância (isento COPE/ICMJE).
- **Zona 3 (`36–60%`, mode `polish`)**: Lapidação de Estilo Acadêmico e Coesão — aprimora coesão e norma culta preservando argumentos; `60%` é o limiar de isenção COPE/SciELO (`editor-view.tsx:969-974`).
- **Zona 4 (`61–80%`, mode `coauthor`)**: Co-escrita Híbrida com Evidência — expande tópico frasal do aluno costurando 1 citação literal verificada (`quote` + `page`).
- **Zona 5 (`81–100%`, mode `draft`)**: Redação Guiada por Evidências Verificadas — sintetiza 1 parágrafo ancorado exclusivamente em citações verificadas (`quote` + `page`), com declaração obrigatória.

### Mapeamento da `ai_rule` confirmada sobre o Gradiente `[Hipótese]`

| Regra encontrada no documento | Teto no Gradiente de Autonomia | Efeito no app |
|---|---|---|
| **Proíbe IA** | **Zona 1 (`0–15%`, `socratic`)** | Bloqueia Zonas 2–5 (`> 15%`); sem sugestão ou revisão textual por IA; declaração só se o documento exigir |
| **Permite só atividades auxiliares** (ex.: revisão ortográfica — UFV) | **Zona 2 (`0–35%`)** *(ou Zona 3 `<= 60%` se permitir coesão)* | Bloqueia Zonas 4–5 (geração/co-escrita); permite apenas apoio auxiliar; exige declaração no modelo do documento |
| **Permite com declaração** (ex.: CNPq Portaria 2664/2026) | **Zonas 1–5 (`0–100%`)** | Comportamento padrão da zona escolhida pelo aluno; `requires_disclosure = true` obrigatório |
| **Sem regra encontrada** | **Restrito até decisão (`Zona 1`)** | Cria `Gap`; o app avisa que não encontrou e pede ao aluno que informe; não presume que é permitido |
| **Regra ambígua** | **Mais restritiva aplicável** | Tratada como a mais restritiva até o aluno confirmar |

### Decisão 2 (Confirmada em 13/11/2026): Variante A — Bloquear com rejeição auditável

- **Decisão**: Adota-se a **Variante A (bloquear sugestões de texto acima da zona permitida)** quando `ai_rule` confirmado restringe IA, atendendo `GP4` por construção.
- **Mitigação contra erro de extração**: o aluno pode rejeitar o item `ai_rule` (o que reabre o caso como `Gap`), **mas a rejeição grava obrigatoriamente um `ConfirmationEvent`** (`from_state`, `to_state = "rejected"`, `value_snapshot`, `user_input` com justificativa do aluno e timestamp `at`), aparecendo no histórico/relatório para não se tornar um atalho silencioso.

Alerta de UI possível, depois de conferir a Portaria 2664/2026: não colar projeto de terceiros (ex.: do orientador) em IA generativa. A fonte hoje é um perfil de rede social. `[Relatado, fraco]`

## 7. Componentes compartilhados (proposta de contrato com o frontend)

Proposta conceitual sem lógica específica de feature (a inclusão no `REFACTOR-PLAN.md` aguarda aprovação final deste PRD e conclusão da auditoria `FE1`–`FE15`). Cada componente deve descrever estados: vazio, extraindo, com itens `suggested`, `confirmed`, `rejected` e erro. `[Hipótese]`

- **Painel do Contrato:** lista itens por tipo, com trecho e página sempre visíveis e ação de confirmar, rejeitar ou reabrir.
- **Checklist de conformidade:** itens obrigatórios do Contrato versus o estado do trabalho do aluno.
- **Etapas:** derivadas do Contrato e do prazo (modo sprint na Proposta; etapas curtas em Disciplinas).
- **Revisão por critério:** para cada critério, mostra o trecho do texto do aluno que atende ou não. Nunca apresenta nota como previsão (`GP5`).
- **Declaração de IA:** monta a declaração a partir do `ai_usage_log` e do modelo do documento (`GP6`).

## 8. Critérios de aceite

| Gate | Critério testável |
|---|---|
| **GP1** | Nenhum `ContractItem` existe sem `Evidence.verified = true`; extração com quote inexistente (ou `< 20` chars) não cria item |
| **GP2** | Nenhum item `deadline` em `confirmed` cujo `value_snapshot` difere do trecho de origem; teste com datas em vários formatos |
| **GP3** | Nenhuma tela do Contrato gera texto inteiro do trabalho do aluno |
| **GP4** | Com `ai_rule` confirmado e restritivo, o app bloqueia o Gradiente acima da zona permitida (Variante A), e eventual rejeição de `ai_rule` fica registrada em `ConfirmationEvent` |
| **GP5** | Nenhum texto ou componente apresenta nota, probabilidade ou aprovação como previsão |
| **GP6** | A declaração de IA inclui todas as ações do `ai_usage_log` do trabalho e segue o modelo do documento quando existir |

## 9. Monitoramento de editais (Fase 2)

Decisão de escopo (confirmada em 13/11/2026):
- **No Beta**: entram apenas os campos de versão, `file_hash` e `origin_url` em `SourceDocument` e `key` / `diverges_from_item_id` em `ContractItem`, sem execução automática.
- **Na Fase 2**: começa por **verificação manual (botão) ou ao abrir o app** para editais já cadastrados. Permanece em aberto (`Decisões 4 e 5`) se haverá descoberta de novos editais e notificações locais via agendador do sistema.

### Comportamento na reextração (Fase 2) `[Hipótese]`

Ao detectar uma nova versão (`file_hash` diferente):
1. Cria novo `SourceDocument` com `version + 1` e `supersedes_id`.
2. Reextrai e compara itens pela `key`.
3. Itens `confirmed` nunca são sobrescritos. Um valor diferente vira novo `suggested`, com `diverges_from_item_id` apontando para o confirmado, e o aluno decide.
4. Item que existia e não aparece mais vira aviso "não encontrado na nova versão" (`Gap`, não rejeição).
5. Mudança de data tem prioridade máxima na interface (`GP2`).

## 10. Riscos e lacunas

- Extração errada de prazo ou exigência é o pior caso. `[Relatado]`
- Cada tipo de documento exige rubrica e teste próprios. `[Relatado]`
- Concorrentes específicos de Proposta/Disciplinas e editais de iniciação científica não pesquisados. `[Relatado]`
- Retenção semanal e gate socrático nunca testados com alunos. `[Relatado]`
- Detalhes da Portaria CNPq 2664/2026 não conferidos no texto oficial; consequência de uso não ético no edital da UFV não confirmada. `[Relatado]`

## 11. Teste manual antes de codar `[Relatado]`

Pegar um edital real, montar o Contrato à mão e ver se um candidato escreve com ele. Gabarito:

| Campo | Valor |
|---|---|
| Edital (programa, ano, URL) | |
| Tipo de item (`section`, `limit`, `criterion`, `deadline`, `ai_rule`, `format`) | |
| Valor | |
| Trecho literal (`>= 20` chars) | |
| Página | |
| Confirmado pelo candidato? | |
| Lacunas (o que esperava e não achou) | |
| O candidato conseguiu escrever com o Contrato? O que faltou? | |

Critério de sucesso: o candidato identifica exigências e datas que teria perdido lendo sozinho, e nenhum item confirmado está errado. `[Hipótese]`

## 12. Status das decisões

1. **Primeiro público**: seleção de pós (premissa deste PRD; confirmar).
2. **Edital que restringe IA**: **Respondida (13/11/2026)** — Variante A (bloquear acima da zona permitida no Gradiente), com opção de rejeitar o item `ai_rule` gravando obrigatoriamente em `ConfirmationEvent`.
3. **Preço**: aberto (passe por proposta, passe por semestre, ou ambos).
4. **Notificações locais no desktop**: aberto (pós-beta por padrão).
5. **Monitoramento**: **Parcialmente respondida (13/11/2026)** — Beta apenas com campos de versão/hash/URL; Fase 2 com checagem manual ou ao abrir o app. Segue aberto se incluirá descoberta de editais novos e notificações em background.
