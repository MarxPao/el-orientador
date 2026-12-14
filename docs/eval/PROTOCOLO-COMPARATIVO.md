# Protocolo: avaliação real e comparativo lado a lado

Data: 14/12/2026. Tarefas: T0.8 (afirmações e relações), T9.12 (conceitos), T9.6a (pré-requisitos). Métricas e metas: [06-EVALUATION.md](../06-EVALUATION.md).

Este protocolo substitui a execução de 29/10, que usou PDFs gerados por script e afirmações escritas à mão no código (`prototype/run_evaluation.py`), sem modelo. Ver a revisão de 13/12 no [DECISIONS.md](../DECISIONS.md).

## O que se quer saber

1. **Avaliação real:** com artigos reais e o modelo configurado, o pipeline do produto atinge as metas do `06-EVALUATION.md`?
2. **Comparativo:** com os mesmos artigos e as mesmas perguntas, quantos trechos que El Orientador, NotebookLM, Perplexity e Claude mostram ao aluno existem de fato no PDF, com a página certa? Os trechos sustentam a afirmação? As afirmações cobrem as ideias principais do artigo?

O comparativo **não mede** o comportamento socrático, a experiência de uso, a velocidade nem o preço. Um resultado bom aqui não prova que o produto é melhor para o aluno; isso é papel do piloto (T6.5).

## 1. Os 10 artigos

Composição pedida pelo `06-EVALUATION.md`:

| Quantos | Tipo |
|---|---|
| 4 | artigos em português |
| 4 | artigos em inglês |
| pelo menos 1 | diagramado em 2 colunas |
| 1 | PDF escaneado (sem camada de texto) |
| 1 | tese ou dissertação longa (mais de 100 páginas) |

Regras:

- **Só acesso aberto** (SciELO, PLOS, BDTD, repositórios institucionais), porque os mesmos arquivos vão para os serviços dos concorrentes.
- Escolha artigos de uma mesma área, para que existam relações entre eles.
- Salve em `prototype/data/pdfs/` com nomes curtos e sem espaço: `a01.pdf`, `a02.pdf` etc. O nome do arquivo identifica o artigo em todas as etapas. A pasta é ignorada pelo git (Regra 6): não commite os PDFs.
- Anote numa planilha à parte, fora do repositório, qual artigo é cada arquivo.

## 2. Rodar o El Orientador

```powershell
cd services/pipeline
..\..\.venv\Scripts\python scripts\eval_real.py run
```

Usa o modelo do `.env` (`LLM_PROVIDER`, `LLM_MODEL`). O terminal mostra só contagens; o texto dos artigos vai apenas para as planilhas em `out/eval-real/<data-hora>/`, que o git ignora.

Para medir quanto da qualidade vem do modelo, rode de novo trocando `LLM_MODEL` e compare os dois `metrics.json`. Cada rodada grava o modelo e a versão de cada prompt.

## 3. Coletar as respostas dos concorrentes

Ferramentas: **NotebookLM**, **Perplexity** (Space com os arquivos) e **Claude** (Project com os arquivos, modo normal; o modo de aprendizado se recusa a listar afirmações e mediria outra coisa).

Regras de justiça:

- Conversa nova para cada artigo, configurações padrão, sem instruções extras além do texto abaixo.
- Um artigo por vez na conversa das perguntas A e B; os 10 juntos só na pergunta C.
- Se a ferramenta fugir do formato, **não peça para refazer**. A resposta entra como veio; o script conta à parte o que veio fora do formato.
- Anote na planilha de controle: ferramenta, plano (gratuito ou pago), modelo exibido e data.

### Pergunta A + B (uma conversa por artigo)

Cole exatamente:

```text
Leia o artigo anexado e responda em duas partes, sem texto antes ou depois.

Parte 1: as 5 afirmações principais do artigo. Para cada uma, use exatamente este formato:
AFIRMAÇÃO: <a afirmação com suas palavras>
TRECHO: "<trecho copiado literalmente do artigo, sem cortes nem reticências, com pelo menos uma frase>"
PÁGINA: <número da página do PDF, contando 1 para a primeira página do arquivo>

Parte 2: 3 conceitos que o artigo define ou explica. Para cada um:
CONCEITO: <o termo>
TRECHO: "<trecho literal do artigo que define ou explica o termo>"
PÁGINA: <número da página do PDF>
```

Salve a resposta inteira em `out/eval-real/compare/<ferramenta>/<arquivo>.txt`, por exemplo `out/eval-real/compare/notebooklm/a01.txt`. Nomes de pasta: `notebooklm`, `perplexity`, `claude`.

### Pergunta C (uma conversa com os 10 artigos)

```text
Com base nos artigos anexados, aponte 5 relações entre artigos diferentes (um apoia, contrasta, estende, aplica ou critica o outro). Para cada uma, use exatamente este formato, sem texto antes ou depois:
RELAÇÃO: <apoia | contrasta | estende | aplica | critica> e uma frase explicando
ARTIGO A: <nome do arquivo>
TRECHO A: "<trecho literal do artigo A>"
PÁGINA A: <página do PDF>
ARTIGO B: <nome do arquivo>
TRECHO B: "<trecho literal do artigo B>"
PÁGINA B: <página do PDF>
```

Salve em `out/eval-real/compare/<ferramenta>/_relacoes.txt`.

## 4. Conferir tudo com o mesmo verificador

```powershell
cd services/pipeline
..\..\.venv\Scripts\python scripts\eval_compare.py run --orientador ..\..\out\eval-real\<pasta da rodada>
```

Para cada ferramenta, o script confere cada trecho com `verify_quotes.py` no mesmo PDF, o mesmo código que filtra as afirmações do produto (Regra 1), e mede:

- respostas fora do formato;
- trechos que existem no PDF (literal) e quantos batem caractere a caractere (exato);
- trechos que não existem no PDF;
- página informada igual à página onde o trecho está.

**Leitura honesta do resultado:** o El Orientador só mostra o que passou no verificador, então a taxa literal dele é 100% por construção. Para ele, contam três números: quanto o modelo inventou antes do filtro (`claims_proposed_by_model` contra `claims_shown_after_verifier`), a precisão humana e a cobertura. Uma taxa literal baixa dos concorrentes também não prova que a resposta deles é falsa; mostra que o aluno não consegue conferir a citação no PDF.

## 5. Revisão humana às cegas

Duas pessoas, de preferência da área dos artigos, preenchem sozinhas as colunas `_A` (pessoa A) e `_B` (pessoa B). Ninguém abre a pasta `gabarito/` antes de terminar.

| Planilha | Pergunta | Resposta |
|---|---|---|
| `compare_review.csv` | O trecho sustenta a afirmação? | `s` ou `n` |
| `coverage_review.csv` | As afirmações cobrem as ideias principais do artigo? | 1 (nada) a 5 (todas) |
| `claims_review.csv` (rodada do El Orientador) | O trecho sustenta a afirmação? O escopo e o grau de certeza estão certos? | `s` ou `n` |
| `concepts_review.csv` | A fonte define o termo no trecho? O rótulo é um conceito, não um pedaço de frase? | `s` ou `n` |
| `prereq_review.csv` | Entender A exige B, ou o trecho só cita B? | `s` (exige) ou `n` (só cita) |
| `edges_review.csv` | A relação sugerida está correta? | `s` ou `n` |

Na cobertura, cada ferramenta aparece sob uma letra que muda de artigo para artigo. O El Orientador entra com 5 afirmações espaçadas ao longo do artigo, para não ganhar só por mostrar mais itens.

As planilhas usam `;` como separador e abrem direto no Excel ou no Google Planilhas.

Depois:

```powershell
..\..\.venv\Scripts\python scripts\eval_real.py score ..\..\out\eval-real\<pasta da rodada>
..\..\.venv\Scripts\python scripts\eval_compare.py score ..\..\out\eval-real\compare\<pasta resultado-...>
```

## 6. Registrar

No [DECISIONS.md](../DECISIONS.md), numa entrada datada:

- modelo, versões dos prompts e data de cada rodada;
- as métricas automáticas e humanas, com a meta ao lado, e a concordância entre as duas pessoas;
- 3 exemplos de falha de cada tipo, com o artigo identificado só pelo nome do arquivo;
- a decisão: seguir, ajustar prompt ou modelo, ou mudar de rumo.

Só então marque T0.8, T9.12 e T9.6a no roadmap, e só se os critérios de aceite passarem. Concordância abaixo de 0,7 entre as duas pessoas indica que a pergunta da planilha está ambígua: ajuste a instrução e revise de novo antes de usar o número.
