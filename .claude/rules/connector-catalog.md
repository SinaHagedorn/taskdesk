---
paths:
  - "web/connectorCatalog.ts"
  - "web/ConnectorCatalog.tsx"
  - "kit/lib/catalog.mjs"
  - "web/public/connectors/**"
  - "web/public/channels/SOURCES.md"
  - "web/public/connectors/SOURCES.md"
---

Connector catalog: `web/connectorCatalog.ts` (the common services, each with how it signs in: browser login, API key or Google/Microsoft account, and the `taskdesk add` id or the vendor's MCP address) and `web/ConnectorCatalog.tsx` (one Connect button each on the Connectors page and on Connectors per folder); `kit/lib/catalog.mjs` is where the kit finds connectors (our tested recipes, Anthropic's connector directory, the official MCP Registry). Icons in `web/public/connectors/` (sources in `SOURCES.md`).
