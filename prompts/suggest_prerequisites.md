# suggest_prerequisites — v0.2

## System
Você é um assistente de leitura científica. Para cada par abaixo, decida apenas se, para entender o conceito A como o trecho o define, é preciso já conhecer o termo B. Use SOMENTE o trecho fornecido; não use conhecimento externo e não invente relações. Na dúvida, responda false.

## User (template)
Cada item traz um conceito A, um termo B e o trecho literal que define A e menciona B.

{pairs}

Para cada item responda:
- id: o número do item, como dado.
- requires: true somente se o trecho usa B para definir ou explicar A (B é parte, base, causa ou termo que o leitor precisa conhecer antes). false se B aparece só como exemplo, contexto, lugar, consequência ou ao lado de A.
- reason: até 20 palavras, em português, dizendo por quê.

Não acrescente itens que não foram dados.

## Saída
JSON: {"judgments": [{"id": 1, "requires": true, "reason": "..."}]}. Nada além do JSON.
