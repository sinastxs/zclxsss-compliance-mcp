# MCP Registry & `awesome-mcp-servers` Distribution Snippets

## 1. Entry for `punkpeye/awesome-mcp-servers` (PR Diff Snippet)

Add under **Security & Compliance** (or **Finance & Fintech** / **Developer Tools**):

```markdown
- [sinastxs/zclxsss-compliance-mcp](https://github.com/sinastxs/zclxsss-compliance-mcp) 📇 ☁️ 🏠 - Zero-dependency MCP server exposing 5 live Apify compliance & AI-readiness tools (EU VIES VAT/EORI/LEI KYB, EU EPREL energy/repairability enrichment, UK MHRA/Health Canada/EUDAMED MedTech recalls, OpenAPI/MCP breaking-change monitoring, and GEO/AI-readiness auditing) plus a local zero-token EU VAT/EORI/LEI MOD-97 validator.
```

### Suggested Pull Request Title

`Add zclxsss-compliance-mcp (EU KYB, EPREL, MedTech Recalls, GEO & MCP Security)`

### Suggested Pull Request Body

```markdown
## Summary
Adds `zclxsss-compliance-mcp` — a zero-runtime-dependency TypeScript MCP server (MIT license, published on npm & Official MCP Registry) providing:

- `verify_eu_trade_kyb`: EU VIES VAT (with consultation proof), EU EORI, GLEIF LEI, and optional OFAC SDN screening.
- `monitor_api_mcp_changes`: Stateful OpenAPI 3.0/3.1, GraphQL, and Remote MCP (`tools/list`) breaking-change & rug-pull monitoring.
- `audit_ai_geo_mcp_readiness`: Website AI crawler (`robots.txt`), `/llms.txt`, Schema.org GEO, A2A `agent.json`, EU AI Act `tdmrep.json`, and remote MCP security auditing.
- `enrich_eu_eprel_products`: EU EPREL energy labels, EU 2023/1669 smartphone/tablet repairability, and Google Merchant `EC:EPREL` feed enrichment.
- `monitor_medtech_pharma_recalls`: UK MHRA, Health Canada (Recalls + DPD), and EU EUDAMED safety alert monitoring.
- `preflight_eu_ids_offline`: Local zero-token EU VAT syntax, EORI format, and LEI ISO 17442 MOD-97 validator.

## Checklist
- [x] Open-source MIT license
- [x] Zero runtime dependencies (`docker run -i --rm ghcr.io/sinastxs/zclxsss-compliance-mcp:1.0.0`)
- [x] Includes `server.json`, `glama.json`, `smithery.yaml`, and `Dockerfile`
- [x] Passes offline `node --test` and `--self-test` verification
```

---

## 2. 5-Step Distribution Pipeline Commands

1. **npm**:
   ```bash
   npm run build && npm test && npm publish --access public
   ```
2. **Official MCP Registry (`mcp-publisher`)**:
   ```bash
   mcp-publisher login github
   mcp-publisher publish
   ```
3. **Glama**: Submit repo URL at https://glama.ai/mcp/servers (auto-reads `glama.json` + `Dockerfile` and verifies `preflight_eu_ids_offline` with zero secrets).
4. **PulseMCP**: Auto-indexes from Official MCP Registry & GitHub; verify listing at https://www.pulsemcp.com/servers.
5. **Smithery**: Connect GitHub repo at https://smithery.ai (auto-reads `smithery.yaml` + `Dockerfile`).
6. **`punkpeye/awesome-mcp-servers`**: Open PR using the snippet above.
