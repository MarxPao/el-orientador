# El Orientador — Extensão Chrome (Scanner Web & Clipper)

Extensão MV3 para indexar livros web já abertos na sessão autenticada do estudante (Minha Biblioteca, Pearson, Pressbooks, leitores universitários) e capturar referências em 1 clique no Google Acadêmico, SciELO e Portal CAPES.

## Garantias de Privacidade & Direitos Autorais (`AGENTS.md`)
- O banco do El Orientador armazena **apenas o índice estrutural** (sumário, número impresso e hash curto de cada página).
- O texto integral fica **exclusivamente em memória RAM** por até 30 minutos e nunca é salvo em disco.
- Nenhum login automático, bypass de DRM ou scraping em lote é realizado; as permissões de site são concedidas explicitamente por origem pelo próprio usuário.

## Como instalar no Chrome (Modo Desenvolvedor)
1. Abra `chrome://extensions` no Google Chrome.
2. Ative **Modo do desenvolvedor** (canto superior direito).
3. Clique em **Carregar sem compactação** (`Load unpacked`) e selecione a pasta `extensions/orientador-chrome` deste repositório.
4. No El Orientador (`Referências › Scanner Web`), copie o token da sessão caso queira usar o **Clipper Acadêmico (1 clique)** diretamente do popup da extensão.
