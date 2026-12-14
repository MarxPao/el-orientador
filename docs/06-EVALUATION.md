# Avaliação do pipeline

## Conjunto de referência
10 artigos para o protótipo (mistura de português e inglês, 2 colunas, 1 com PDF escaneado, 1 tese longa). Depois, 20 a 30 com anotação de pesquisadores ou orientadores.

## Métricas
| Métrica | Como medir | Meta inicial (hipótese) |
|---|---|---|
| Taxa de verificação literal | claims aprovados / claims gerados | >= 85% |
| Precisão da evidência | humano: o trecho sustenta o statement? | >= 90% dos aprovados |
| Escopo/certeza corretos | humano, amostra de 50 claims | >= 80% |
| Ligações aceitas | confirmadas / sugeridas (usuários) | >= 50% |
| Falhas de parsing | PDFs sem texto útil / total | <= 10% |
| Lacunas úteis | humano: faz sentido investigar? | relatar, sem meta |

As metas são hipóteses; ajuste com os primeiros resultados.

## Procedimento
1. Rodar T0.5 e T0.6 nos 10 artigos.
2. Gerar planilha (T0.7); duas pessoas avaliam amostra de 50 claims e 20 ligações.
3. Registrar métricas, exemplos de falha e decisão em `docs/DECISIONS.md`.
4. Mudou prompt ou modelo? Rodar de novo e comparar.

Scripts e passo a passo, incluindo o comparativo com NotebookLM, Perplexity e Claude: [eval/PROTOCOLO-COMPARATIVO.md](eval/PROTOCOLO-COMPARATIVO.md). O `prototype/run_evaluation.py` é só uma demonstração, sem modelo.

## Conceitos (`prompts/extract_concepts.md`, T9.12)
O LLM propõe termos que o texto define; o código confere trecho, página, formato do termo e presença do termo no trecho. Só o que passa é salvo.

| Métrica | Como medir | Meta inicial (hipótese) |
|---|---|---|
| Taxa de aceitação | conceitos aceitos pelo código / propostos (rejeições por motivo: `quote`, `shape`, `term_not_in_quote`, `invalid`) | >= 70% |
| Definição de fato | humano: a fonte define ou explica o termo no trecho? | >= 90% dos aceitos |
| Termo de verdade | humano: o rótulo é um conceito (não fragmento de frase)? | >= 90% dos aceitos |
| Cobertura | humano: conceitos centrais do documento que faltaram (amostra de 10 documentos) | relatar, sem meta |

Procedimento: rodar `POST /projects/{id}/concepts/extract?use_llm=true` nos 10 artigos de referência, avaliar 50 conceitos aceitos e registrar em `docs/DECISIONS.md`. **Ainda não executado com um modelo real** (só testes com LLM simulado); mudou o prompt ou o modelo, rodar de novo e comparar com o extrator local (palavras-chave e padrões de definição).

## Ligações entre conceitos (`prompts/suggest_prerequisites.md`, T9.6a)
O código escolhe os pares; o LLM só diz se entender A exige B. Só `true` vira sugestão, sempre com o trecho verificado de A.

| Métrica | Como medir | Meta inicial (hipótese) |
|---|---|---|
| Ligações confirmadas | confirmadas / sugeridas (alunos) | >= 50% |
| Pares avaliados que o modelo aceita | aceitos / pares enviados | relatar, sem meta |
| Rejeitadas com motivo "só cita o termo" | humano: o trecho exige B ou só o menciona? | <= 30% das sugeridas |
| Pares ambíguos (A cita B e B cita A) | contagem por projeto | relatar, sem meta |

Procedimento: rodar `POST /projects/{id}/prerequisites/suggest` nos 10 artigos de referência com conceitos já extraídos, revisar 20 sugestões e registrar em `docs/DECISIONS.md`. **Ainda não executado com um modelo real** (só testes com LLM simulado); mudou o prompt ou o modelo, rodar de novo.
