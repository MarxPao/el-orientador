# Servidor MCP Local (`el-orientador-mcp`) — Onda 4

O El Orientador expõe um servidor compatível com **Model Context Protocol (MCP `2025-03-26`)** em dois transportes locais:
- **Streamable HTTP**: `POST http://localhost:3000/api/mcp` (autenticado via `Authorization: Bearer <TOKEN>`).
- **Stdio CLI**: `python -m app.mcp_stdio` (encaminhando para o servidor local e compartilhando o PostgreSQL embarcado e o cache RAM do Scanner Web).

---

## Ferramentas Expostas (`9 tools`)

| Ferramenta | Finalidade | Trava / Regra Aplicada |
| :--- | :--- | :--- |
| `list_projects` | Lista projetos do estudante autenticado | Isolamento por conta |
| `list_verified_claims` | Retorna apenas fichamentos com citação literal verificada | **Regra 1** (`quote_verified = true`) |
| `verify_quote_against_source` | Confere trecho literal contra PDF ou fonte web em RAM | **Regra 1** + **GP4** (`ai_blocked` recusado) |
| `get_contract_and_ai_rules` | Retorna contratos, requisitos, `ai_rule` e `max_intensity` | **GP2 / GP4** (teto do Gradiente 0–100) |
| `get_knowledge_map` | Retorna conceitos, arestas e `gaps` com memória de rejeições | **Regra 2** (preserva `rejected` + `user_note`) |
| `generate_source_xray` | Raio-X estruturado em 5 blocos de um PDF ou fonte web | **Regra 1** + **GP4** (`ai_blocked` recusado) |
| `search_academic_repositories` | Busca federada (SciELO, BDTD, OpenAlex, Semantic Scholar) | Sem scraping de Google Acadêmico |
| `snowball_citations` | Rede de citações (`citations` / `references`) via DOI | Semantic Scholar + OpenAlex |
| `get_audio_defense_brief` | Roteiro "Banca em 4 Minutos" ancorado em `claims` reais | **Regra 1** + estado honesto sem evidência |

## Recursos Expostos (`2 resources`)
- `orientador://projects/{project_id}/claims` — JSON dos fichamentos verificados do projeto.
- `orientador://projects/{project_id}/contract` — JSON das regras de edital e Gradiente de Autonomia.

Toda chamada vinculada a um `project_id` registra evento `mcp:<tool_name>` em `ai_usage_log` (**Regra 7** / Declaração CNPq).

---

## Configuração Rápida

### 1. Claude Desktop (`claude_desktop_config.json`) ou Antigravity (`mcp_config.json`)
```json
{
  "mcpServers": {
    "el-orientador": {
      "command": "C:\\Users\\rafae\\.gemini\\antigravity\\scratch\\el-orientador\\.venv\\Scripts\\python.exe",
      "args": ["-m", "app.mcp_stdio"],
      "cwd": "C:\\Users\\rafae\\.gemini\\antigravity\\scratch\\el-orientador\\services\\pipeline",
      "env": {
        "PYTHONPATH": "C:\\Users\\rafae\\.gemini\\antigravity\\scratch\\el-orientador\\services\\pipeline",
        "ORIENTADOR_API_URL": "http://127.0.0.1:8000",
        "ORIENTADOR_TOKEN": "<COLE_SEU_TOKEN_JWT_AQUI>"
      }
    }
  }
}
```

### 2. Cursor (`.cursor/mcp.json` via Streamable HTTP)
```json
{
  "mcpServers": {
    "el-orientador": {
      "url": "http://localhost:3000/api/mcp",
      "headers": {
        "Authorization": "Bearer <COLE_SEU_TOKEN_JWT_AQUI>"
      }
    }
  }
}
```
