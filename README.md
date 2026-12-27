# zclxsss Compliance & AI-Readiness MCP Server

[![Glama MCP Server](https://glama.ai/mcp/servers/sinastxs/zclxsss-compliance-mcp/badge)](https://glama.ai/mcp/servers/sinastxs/zclxsss-compliance-mcp)
[![Official MCP Registry](https://img.shields.io/badge/MCP%20Registry-io.github.sinastxs%2Fcompliance--mcp-254edb)](https://registry.modelcontextprotocol.io/v0.1/servers?search=io.github.sinastxs%2Fcompliance-mcp)
[![GHCR OCI Image](https://img.shields.io/badge/ghcr.io-1.0.0-0f172a)](https://github.com/sinastxs/zclxsss-compliance-mcp/pkgs/container/zclxsss-compliance-mcp)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
[![Node.js >=20](https://img.shields.io/badge/node-%3E%3D20.0.0-brightgreen.svg)](https://nodejs.org)
[![Zero Dependencies](https://img.shields.io/badge/dependencies-0-success.svg)](package.json)

A **zero-runtime-dependency** Model Context Protocol (MCP) server by **[Deallist Software Ltd.](https://deallist.ca/tools/)** exposing all **5 live compliance, GEO/MCP security, EU EPREL, and MedTech regulatory Actors** published by [`zclxsss` on Apify Store](https://apify.com/zclxsss) — plus **1 offline zero-token EU VAT/EORI/LEI validator** so you can verify your MCP setup immediately without credentials.

- **Instant startup**: Zero third-party runtime packages (`node:readline`, native `fetch`, `AbortController`).
- **Hardened security**: `APIFY_TOKEN` is sent only via `Authorization: Bearer` header (never query params), automatically redacted from all errors, with 5 MB bounded responses and clamped timeouts (5–300s).
- **MCP 2025-03-26 & 2024-11-05**: Full support for `tools/list`, `tools/call` (with MCP Tool Annotations), `resources/list`, `resources/read`, `prompts/list`, `prompts/get`, and `ping`.

## Try & Inspect on Glama

View the live **[zclxsss-compliance-mcp Glama MCP server listing](https://glama.ai/mcp/servers/sinastxs/zclxsss-compliance-mcp)** before installing to:
- Browse all 6 MCP tools, schemas, and automated quality/security checks
- Test the server directly in your browser using **[Glama MCP Inspector](https://glama.ai/mcp/inspector)**

---

## Available MCP Tools

| MCP Tool | Backing Engine / Live Apify Actor | Token Required? | What It Does |
| --- | --- | --- | --- |
| `verify_eu_trade_kyb` | [`zclxsss/eu-trade-kyb-verifier`](https://apify.com/zclxsss/eu-trade-kyb-verifier) | `APIFY_TOKEN` | Batch-verify EU VIES VAT (with legal `consultationNumber` proof), EU EORI customs numbers, GLEIF LEI corporate identities, and optional US Treasury OFAC SDN screening. |
| `monitor_api_mcp_changes` | [`zclxsss/api-mcp-breaking-change-monitor`](https://apify.com/zclxsss/api-mcp-breaking-change-monitor) | `APIFY_TOKEN` | Diff OpenAPI 3.0/3.1, Swagger 2.0, GraphQL introspection, and Remote MCP Server (`tools/list`) schemas against stateful baselines to catch breaking changes and tool-description rug-pulls. |
| `audit_ai_geo_mcp_readiness` | [`zclxsss/ai-geo-mcp-readiness-auditor`](https://apify.com/zclxsss/ai-geo-mcp-readiness-auditor) | `APIFY_TOKEN` | Audit websites for AI crawler access (12 bots in `robots.txt`), `/llms.txt` & `/llms-full.txt` validity, Schema.org GEO entities, Google A2A `agent.json`, EU AI Act `tdmrep.json`, RFC 9728 OAuth, and remote MCP security. |
| `enrich_eu_eprel_products` | [`zclxsss/eu-eprel-merchant-compliance-enricher`](https://apify.com/zclxsss/eu-eprel-merchant-compliance-enricher) | `APIFY_TOKEN` | Validate EU EPREL energy labels, EU 2023/1669 smartphone/tablet repairability classes, and generate ready-to-reimport Google Merchant Center `EC:EPREL` supplemental feed fields from product lists, Merchant feeds, or Shopify stores. |
| `monitor_medtech_pharma_recalls` | [`zclxsss/medtech-pharma-regulatory-monitor`](https://apify.com/zclxsss/medtech-pharma-regulatory-monitor) | `APIFY_TOKEN` | Track medical device & pharma safety alerts, recalls, and registrations across UK MHRA, Health Canada (Recalls + DPD), and EU EUDAMED with stateful Key-Value Store cursoring. |
| `preflight_eu_ids_offline` | Local offline validator | **None (Free)** | Instant zero-network EU/UK VAT country syntax, EORI format, and GLEIF LEI ISO 17442 MOD-97 checksum check. |

---

## Quick Setup (1-Click / Copy-Paste Configs)

Get a free Apify API token at **[https://console.apify.com/settings/integrations](https://console.apify.com/settings/integrations)** (optional if you only want to test `preflight_eu_ids_offline`).

### Claude Desktop (`claude_desktop_config.json`) — Recommended (Official OCI Image)

```json
{
  "mcpServers": {
    "zclxsss-compliance": {
      "command": "docker",
      "args": [
        "run", "-i", "--rm",
        "-e", "APIFY_TOKEN",
        "ghcr.io/sinastxs/zclxsss-compliance-mcp:1.0.0"
      ],
      "env": {
        "APIFY_TOKEN": "YOUR_APIFY_TOKEN"
      }
    }
  }
}
```

### Cursor (`.cursor/mcp.json` or `~/.cursor/mcp.json`)

```json
{
  "mcpServers": {
    "zclxsss-compliance": {
      "command": "docker",
      "args": [
        "run", "-i", "--rm",
        "-e", "APIFY_TOKEN",
        "ghcr.io/sinastxs/zclxsss-compliance-mcp:1.0.0"
      ],
      "env": {
        "APIFY_TOKEN": "YOUR_APIFY_TOKEN"
      }
    }
  }
}
```

### Windsurf (`~/.codeium/windsurf/mcp_config.json`)

```json
{
  "mcpServers": {
    "zclxsss-compliance": {
      "command": "docker",
      "args": [
        "run", "-i", "--rm",
        "-e", "APIFY_TOKEN",
        "ghcr.io/sinastxs/zclxsss-compliance-mcp:1.0.0"
      ],
      "env": {
        "APIFY_TOKEN": "YOUR_APIFY_TOKEN"
      }
    }
  }
}
```

### VS Code Copilot (`.vscode/mcp.json`)

```json
{
  "inputs": [
    {
      "type": "promptString",
      "id": "apify-token",
      "description": "Apify Personal API Token (https://console.apify.com/settings/integrations)",
      "password": true
    }
  ],
  "servers": {
    "zclxsss-compliance": {
      "type": "stdio",
      "command": "docker",
      "args": [
        "run", "-i", "--rm",
        "-e", "APIFY_TOKEN",
        "ghcr.io/sinastxs/zclxsss-compliance-mcp:1.0.0"
      ],
      "env": {
        "APIFY_TOKEN": "${input:apify-token}"
      }
    }
  }
}
```

### Google Antigravity (`mcp_config.json`)

```json
{
  "mcpServers": {
    "zclxsss-compliance": {
      "command": "docker",
      "args": [
        "run", "-i", "--rm",
        "-e", "APIFY_TOKEN",
        "ghcr.io/sinastxs/zclxsss-compliance-mcp:1.0.0"
      ],
      "env": {
        "APIFY_TOKEN": "YOUR_APIFY_TOKEN"
      }
    }
  }
}
```

### Without Docker (Run Directly from Source — Node.js >= 20)

```bash
git clone https://github.com/sinastxs/zclxsss-compliance-mcp.git
cd zclxsss-compliance-mcp
npm ci && npm run build
node dist/index.js --self-test
```

---

## Try Immediately Without a Token

Run the built-in self-test using the official multi-arch GHCR OCI image (`linux/amd64` + `linux/arm64`):

```bash
docker run --rm ghcr.io/sinastxs/zclxsss-compliance-mcp:1.0.0 --self-test
```

Or ask your AI assistant:

> "Use `preflight_eu_ids_offline` to validate SAP SE VAT `DE143454214` and LEI `529900D6BF99LW9R2E68`."

---

## Environment Variables

| Variable | Required | Default | Description |
| --- | --- | --- | --- |
| `APIFY_TOKEN` | For the 5 Apify tools | — | Personal API token from [Apify Console](https://console.apify.com/settings/integrations). Never sent in query strings. |
| `APIFY_TIMEOUT_SECS` | No | `120` | Default synchronous Actor run timeout in seconds (clamped `5`–`300`). |
| `MCP_DEBUG` | No | `0` | Set to `1` to emit debug logs to `stderr` (`stdout` is strictly reserved for JSON-RPC frames). |

---

## Transparent Pricing

This MCP server itself is **100% open-source (MIT)** and free to install.

- `preflight_eu_ids_offline` runs locally with **$0 cost** and no API token.
- The 5 live Actors execute on your Apify account under transparent **Pay-Per-Event (PPE)** pricing (with Apify's free monthly platform tier available for testing). See full Actor documentation and per-event pricing at **[https://apify.com/zclxsss](https://apify.com/zclxsss)**.

---

## Development & Testing

Requires Node.js >= 20 (Node.js 24 runs TypeScript natively with zero build step):

```bash
# Run offline unit tests (0 dependencies required)
npm test

# Run protocol & offline preflight self-test
npm run self-test

# Compile TypeScript to dist/
npm run build
```

## License

MIT — see [LICENSE](LICENSE).
