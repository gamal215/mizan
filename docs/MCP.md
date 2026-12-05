# Running mizan as an MCP server

`mcp/server.mjs` exposes the checker over the Model Context Protocol (stdio transport). Any MCP client can call it, so an AI agent can verify a verse or document a hadith before it writes.

No dependencies, no API key, no network. The corpora ship with the repo and are read from disk.

## Requirements

- Node.js 18 or newer.
- The repo cloned with its data: `data/quran.json` (in the repo) and `data/hadith-index.json.gz` (`npm run sources:hadith` builds it, ~5 MB).

Check it starts:

```bash
node mcp/server.mjs
```

It prints one line on stderr and waits for JSON-RPC on stdin. Ctrl+C to stop.

## Client setup

Use an **absolute** path to `mcp/server.mjs`. Most clients do not expand `~` and do not inherit your shell's working directory.

### Claude Desktop

`claude_desktop_config.json`:

- macOS: `~/Library/Application Support/Claude/claude_desktop_config.json`
- Windows: `%APPDATA%\Claude\claude_desktop_config.json`

```json
{
  "mcpServers": {
    "mizan": {
      "command": "node",
      "args": ["/Users/you/code/mizan/mcp/server.mjs"]
    }
  }
}
```

Restart Claude Desktop after saving. The tools appear under the tools menu.

### Cursor

`.cursor/mcp.json` in the project, or `~/.cursor/mcp.json` globally:

```json
{
  "mcpServers": {
    "mizan": {
      "command": "node",
      "args": ["/Users/you/code/mizan/mcp/server.mjs"]
    }
  }
}
```

### VS Code (Copilot agent mode)

`.vscode/mcp.json`:

```json
{
  "servers": {
    "mizan": {
      "type": "stdio",
      "command": "node",
      "args": ["/Users/you/code/mizan/mcp/server.mjs"]
    }
  }
}
```

### Any other client

Point it at `node <abs path>/mcp/server.mjs` as a stdio server. The server speaks newline-delimited JSON-RPC 2.0 and implements `initialize`, `tools/list`, `tools/call` and `ping`.

## Tools

### `check_text`

Runs the full committee over a string and returns the decision with one finding per problem.

```json
{ "text": "قال تعالى: ﴿إن مع العسر يسرا﴾\nقال رسول الله ﷺ: «إنما الأعمال بالنيات»" }
```

Returns:

```json
{
  "decision": "reject",
  "decisionLabel": "REJECTED",
  "errors": 1,
  "reviews": 0,
  "counts": { "quran": { "error": 0, "review": 0, "note": 0, "pass": 1 }, "hadith": { "error": 1, "review": 0, "note": 0, "pass": 0 }, "fiqh": { "error": 0, "review": 0, "note": 0, "pass": 0 } },
  "findings": [
    {
      "severity": "error",
      "status": "missing-source",
      "check": "hadith",
      "file": "input",
      "line": 2,
      "quote": "إنما الأعمال بالنيات",
      "reference": "الموجود في المدونة: صحيح البخاري 1",
      "canonical": "حَدَّثَنَا الْحُمَيْدِيُّ …",
      "suggestion": "أضف التوثيق: صحيح البخاري، رقم 1، صحيح"
    }
  ]
}
```

### `check_path`

Same check over a file or folder on the machine running the server. Text, Markdown, HTML, JSON and JS are scanned.

```json
{ "path": "/Users/you/site/content" }
```

### `verify_verse`

One quote against the mushaf (6,236 verses).

```json
{ "text": "وإلى الأرض كيف بسطت" }
```

```json
{
  "status": "mismatch",
  "reference": "سورة الغَاشِيَةِ 88:20",
  "surah": 88,
  "ayah": 20,
  "canonical": "وَإِلَى الْأَرْضِ كَيْفَ سُطِحَتْ",
  "purity": 0.75,
  "diff": [{ "kind": "word-changed", "reference": "سطحت", "quote": "بسطت" }]
}
```

`status` is `exact`, `partial`, `mismatch` or `not_found`.

### `verify_hadith`

One hadith against the six books (34,153 hadith). Optional `book` prefers one of `bukhari`, `muslim`, `abudawud`, `tirmidhi`, `nasai`, `ibnmajah`.

```json
{ "text": "إنما الأعمال بالنيات وإنما لكل امرئ ما نوى", "book": "bukhari" }
```

```json
{
  "status": "found",
  "book": "bukhari",
  "bookName": "صحيح البخاري",
  "number": "1",
  "grades": "",
  "canonical": "حَدَّثَنَا الْحُمَيْدِيُّ …",
  "purity": 1
}
```

`status` is `found`, `partial`, `not_found` or `too_short` (fewer than three words).

## Prompting an agent to use it

Tool descriptions already say when to use each tool. A system prompt line helps too:

> Before publishing any Quran quote or hadith, call mizan `verify_verse` / `verify_hadith` on the exact wording. If the status is not `exact` / `found`, use the canonical text or drop the quote.

## Notes

- The first tool call loads the corpora (about a second); later calls are fast.
- The server never writes to the network. Content you send stays on your machine.
- `check_path` reads files from the server's own filesystem, so keep it pointed at folders you mean to expose.
- Errors come back as a tool result with `isError: true` and a one-line message, not as a crash.
