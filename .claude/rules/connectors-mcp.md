---
paths:
  - "server/mcp.ts"
  - "server/mcpproxy.ts"
  - "server/enginemcp.ts"
  - "server/enginemcp.test.ts"
  - "server/oauthcallback.ts"
---

`server/mcp.ts`: connectors per folder (read from `~/.claude.json`); `mcpproxy.ts`: one process per local connector, shared by all sessions. `server/enginemcp.ts`: the same connectors for Codex and Antigravity: `taskServers` in `runner.ts` builds one set for every engine (folder or kit connectors, the server browser, `browser_mac`, `cua_mac`, protected ones); Claude Code takes it in process, the other engines get each server at `/mcp/<task>/<server>` (`engineServers`; Codex over HTTP, agy through the stdio bridge), so a task keeps its tools when it switches provider. An engine may show only some tools of a server (agy loads a few per server and cannot call the rest over ACP), so these engines also get `connectors` (`CALLER`), first in the list: one `call_tool` with a tiny schema (agy shows only tools whose schema is small, about 450 bytes) that reaches every tool of every task connector and the taskdesk tools. Tests `server/enginemcp.test.ts`. `server/oauthcallback.ts`: finishes a connector's browser sign-in when the browser runs on another device.
