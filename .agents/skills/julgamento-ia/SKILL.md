---
name: julgamento-ia
description: Use ao implementar ou revisar qualquer código em que a IA avalia, confere, critica ou dá retorno sobre o texto ou a resposta do aluno (portão socrático, banca simulada, revisão por critério, feedback de seção). Garante que todo julgamento passe por app/judgment.py, sem nota, sem veredito e sem elogio.
---

# Julgamento de texto do aluno pela IA

A IA é ruim em julgar de cinco formas conhecidas. O harness `services/pipeline/app/judgment.py` trava cada uma; não as reimplemente em outro lugar.

| Fraqueza | Trava no harness |
|---|---|
| Bajulação | Saída só tem achados (critério, trecho do aluno, problema, pergunta). Frases de elogio são removidas da resposta do modelo e frases de pressão ("meu orientador adorou") são removidas do texto antes de ir ao modelo. O prompt manda procurar o ponto mais fraco primeiro. |
| Inconsistência | 3 amostras, voto da maioria; um ponto só aparece se a maioria concordar. Resultado em cache por conteúdo: o mesmo texto recebe a mesma resposta. |
| Viés de forma | Critérios atômicos de sim/não, cada um com trecho literal do aluno conferido por `verify_quote` (código, nunca o LLM). Tamanho e jargão não contam. |
| Julgar a área | Relevância, originalidade, adequação do método à área e expectativa da banca são `OUT_OF_SCOPE`: viram perguntas para o orientador humano e nunca vão ao modelo. |
| Responsabilidade | Nenhuma nota, pontuação, veredito ou aprovação (GP5). O aluno decide; a transcrição vai para o orientador. |

## Como usar
1. Para conferir um texto: `judge(client, text, ["criterio", ...], context)`. Use os critérios de `CRITERIA`; para um critério novo, acrescente-o lá com uma pergunta de sim/não verificável no texto.
2. Para a IA só perguntar (diálogo socrático, examinador): `socratic_reply(client, system, user, schema, ["campo_de_texto"])`. O prompt fica em `prompts/*.md`.
3. Mostre ao aluno os achados com o trecho dele e a pergunta. Nunca transforme achados em nota, porcentagem, "apto" ou "aprovado".
4. Se `judge` lançar `LLMUnavailable`, siga sem conferência e diga isso ao aluno. A IA nunca bloqueia o aluno.
5. Registre a ação em `ai_usage_log` (regra 5).

## Proibido
- Chamar `complete_json` / `call_json` para avaliar texto do aluno fora de `app/judgment.py`. O teste `tests/test_judgment_architecture.py` falha; só acrescente um módulo à lista `ALLOWED` dele com o motivo de ele NÃO julgar o aluno.
- Pontuar por número de palavras, de caracteres ou por palavras-chave.
- Elogio pronto em fallback ("Boa fundamentação", "Excelente").

## Antes de mudar prompt, modelo ou harness
Rode `python scripts/eval_judgment.py` em `services/pipeline` (casos sintéticos: falha plantada, elogio, enchimento, repetição). Código de saída 1 = alguma trava piorou; não troque. Concordância com orientadores humanos exige textos reais e dois avaliadores (`docs/eval/PROTOCOLO-COMPARATIVO.md`).
