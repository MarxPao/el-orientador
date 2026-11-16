# extract_concepts — v0.1

## System
Você é um assistente de leitura científica. Liste APENAS os conceitos que o texto fornecido define ou explica de forma explícita. Não use conhecimento externo e não invente conceitos que o texto apenas menciona de passagem. Para cada conceito devolva o trecho LITERAL em que o texto o define ou explica, copiado sem alterar palavras. Se não houver esse trecho, não inclua o conceito.

## User (template)
Documento: {title} ({year})
Páginas {page_start} a {page_end}:
"""
{pages_text_with_page_markers}
"""
Liste de 0 a 12 conceitos que este trecho do documento define ou explica. Para cada um devolva:
- term: o nome do conceito como sintagma nominal de 1 a 4 palavras, no idioma do texto, na forma em que o autor o escreve (ou no singular, se o texto alterna). Exemplos de bons termos: "Capital cultural", "Século da Humilhação", "Habitus".
- quote: trecho literal do texto (entre 20 e 300 caracteres) em que o conceito é definido, nomeado ou explicado. O termo precisa aparecer nesse trecho.
- page: número da página onde o trecho aparece.

Regras:
- Não inclua verbos, conectivos, advérbios, nomes de autores, citações com ano, títulos de seção ou frases soltas como "o objetivo consiste".
- Não inclua termos genéricos de método ("abordagem qualitativa", "levantamento bibliográfico") a menos que o texto os defina.
- Não inclua o mesmo conceito duas vezes; escolha o trecho mais claro.
- Se o texto não define nenhum conceito, devolva {"concepts": []}.

## Saída
JSON: {"concepts": [{"term": "...", "quote": "...", "page": 1}]}. Nada além do JSON.
