# Installing and Configuring Keel

This document explains how to connect Keel to each common MCP host, how to configure it, how to install its skill and its Claude Code hooks, how to use Neo4j or a custom graph backend, how to run it over HTTP, and how to diagnose problems. Every configuration is given as the exact file, its location and the text to write.

---

## Requirements

Keel runs on Node.js 22 or newer, on macOS, Linux and Windows. It is published on npm as `@shaungt1/keel-ai`, and running `keel-ai` with no arguments starts the MCP server on stdio. The examples below use `npx -y @shaungt1/keel-ai`, which downloads the package on first use and runs it. To run a copy built from source instead, replace `npx -y @shaungt1/keel-ai` with `node /absolute/path/to/keel/dist/index.js`.

---

## Connecting a host

Each host keeps its MCP servers in its own configuration. The entries below all start the same server.

### Claude Code

Run this in a terminal from your project folder:

```bash
claude mcp add --transport stdio keel -- npx -y @shaungt1/keel-ai
```

The command stores the server in the local scope: this project, for you only, kept in `~/.claude.json`. Add `--scope project` to write it to `.mcp.json` in the project, which is shared through version control, or `--scope user` to make it available in all your projects. Every option must come before the server name, and the `--` separates Claude Code's options from the command that starts Keel.

### Claude Desktop

Open Settings, then Developer, then Edit Config. The file is `~/Library/Application Support/Claude/claude_desktop_config.json` on macOS and `%APPDATA%\Claude\claude_desktop_config.json` on Windows. Add Keel under `mcpServers`, then quit and restart Claude Desktop completely:

```json
{
  "mcpServers": {
    "keel": { "command": "npx", "args": ["-y", "@shaungt1/keel-ai"] }
  }
}
```

### VS Code

Create or edit `.vscode/mcp.json` in your workspace:

```json
{
  "servers": {
    "keel": { "type": "stdio", "command": "npx", "args": ["-y", "@shaungt1/keel-ai"] }
  }
}
```

### Cursor

Create or edit `.cursor/mcp.json` in your project, or `~/.cursor/mcp.json` to use Keel in every project:

```json
{
  "mcpServers": {
    "keel": { "command": "npx", "args": ["-y", "@shaungt1/keel-ai"] }
  }
}
```

### Other hosts that start local servers

Any MCP host that can start a stdio server needs only the command `npx` and the arguments `-y @shaungt1/keel-ai`. To keep Keel's data somewhere other than the default folder, add an environment variable `KEEL_HOME` with an absolute path.

### Hosts that connect by URL

Start Keel's HTTP mode in a terminal:

```bash
npx -y @shaungt1/keel-ai http
```

It listens on `http://127.0.0.1:8787/mcp` by default; use `--port` and `--host` to change it. Every request must carry the header `Authorization: Bearer <token>`. The token is the text in the file `http-token` in Keel's home folder, created on first use. Two examples follow.

For Claude Code:

```bash
claude mcp add --transport http keel http://127.0.0.1:8787/mcp --header "Authorization: Bearer <token>"
```

For VS Code (`.vscode/mcp.json`):

```json
{
  "servers": {
    "keel": { "type": "http", "url": "http://127.0.0.1:8787/mcp", "headers": { "Authorization": "Bearer <token>" } }
  }
}
```

When bound to a loopback address, Keel also rejects requests whose `Host` header is not a loopback name, which blocks web pages from reaching it through DNS rebinding.

### ChatGPT

ChatGPT's developer mode connects to remote MCP servers over Streamable HTTP or SSE, with OAuth or with no authentication; it does not start local stdio servers. Keel's HTTP mode requires a bearer token, so connecting ChatGPT needs an authenticating proxy that ChatGPT can reach over HTTPS and that adds Keel's token. This project does not provide one. Exposing Keel publicly without authentication would let anyone read its memory and propose rules, so it is not offered.

---

## Installing the skill by hand

Hosts that support the MCP Skills extension receive Keel's skill from the server automatically. For other hosts, copy the folder `skills/keel` from the package or repository into the host's skills folder. For Claude Code, use `~/.claude/skills/keel` for all your projects, or `.claude/skills/keel` in one project. The folder must keep its name, `keel`, because the skill's `name` must match its folder.

---

## Keel's home folder and settings

Keel keeps everything in its home folder: the environment variable `KEEL_HOME`, or by default `.keel` in your user home folder. Keel creates the folder and its contents on first start. The files are listed below:

1. `settings.json`: settings, which you may edit.
2. `keel.db`: the ledger (rules, sessions, checks, receipts, events) and the built-in graph tables.
3. `secret.key`: the key that signs receipts and approval forms. Keep it private.
4. `http-token`: the bearer token for HTTP mode, created on first use.

The defaults in `settings.json` are shown below; every field is optional:

```json
{
  "graph": { "backend": "builtin" },
  "limits": {
    "callsPerMinute": 240,
    "maxContentChars": 400000,
    "maxRepairAttempts": 3,
    "recallLimit": 25,
    "maxDecisionReviews": 5
  },
  "claudeCode": {
    "requireReceiptForReplies": true,
    "governedFiles": []
  }
}
```

The fields have the meanings listed below:

1. `graph`: the knowledge graph backend: `builtin`, `neo4j` or `module`.
2. `limits.callsPerMinute`: tool calls allowed per minute before Keel refuses.
3. `limits.maxContentChars`: the largest output Keel accepts for checking.
4. `limits.maxRepairAttempts`: failed checks in a row before the session escalates to the user.
5. `limits.recallLimit`: the most items returned per kind by `start` and `recall`.
6. `limits.maxDecisionReviews`: the most decisions turned into review questions for one check.
7. `claudeCode.requireReceiptForReplies`: whether the Stop hook requires a receipt for each final reply.
8. `claudeCode.governedFiles`: file patterns, relative to the project, whose writes need a receipt for their exact content. `**/` matches any number of folders, `*` matches within one name, and `?` matches one character.

There is no model, provider or API-key setting, because Keel never calls a model.

---

## Using Neo4j

To store the knowledge graph in Neo4j, run a Neo4j server and edit `settings.json`:

```json
{ "graph": { "backend": "neo4j", "url": "neo4j://localhost:7687", "user": "neo4j", "passwordEnv": "KEEL_NEO4J_PASSWORD", "database": "neo4j" } }
```

Set the environment variable named by `passwordEnv` in the environment that starts Keel. For a host configuration that means the server entry's `env`, for example in Claude Desktop:

```json
{
  "mcpServers": {
    "keel": { "command": "npx", "args": ["-y", "@shaungt1/keel-ai"], "env": { "KEEL_NEO4J_PASSWORD": "your-password" } }
  }
}
```

Run `npx -y @shaungt1/keel-ai doctor` (with the same variable set) to confirm that Keel can reach the database. The Neo4j backend has not yet been tested against a live server, so reports from users are welcome.

---

## Using another graph system

Write an adapter module as described in the document **The Conversation Knowledge Graph**, starting from `examples/in-memory-graph-adapter.mjs`, and point the settings at it:

```json
{ "graph": { "backend": "module", "path": "/absolute/path/to/adapter.mjs", "options": {} } }
```

---

## Claude Code hooks

The hooks turn Keel's receipts into gates in Claude Code. Run `npx -y @shaungt1/keel-ai hooks` to print the settings, then add the printed `hooks` object to `.claude/settings.json` in your project, or to `~/.claude/settings.json` for every project. The text to add is:

```json
{
  "hooks": {
    "PreToolUse": [
      {
        "matcher": "Write|Edit|MultiEdit|NotebookEdit|Bash|PowerShell",
        "hooks": [{ "type": "command", "command": "npx -y -p @shaungt1/keel-ai keel-ai-pretool-hook" }]
      }
    ],
    "Stop": [
      { "hooks": [{ "type": "command", "command": "npx -y -p @shaungt1/keel-ai keel-ai-stop-hook" }] }
    ]
  }
}
```

The two hooks act at different moments:

1. **PreToolUse** runs before file and shell tools. It blocks any write into Keel's home folder and partial edits of governed files. It blocks a full write of a governed file whose exact content has no receipt, and shell commands that run `keel-ai approve`, `reject`, `retire`, `drop` or `init`.
2. **Stop** runs when a turn ends. It blocks the end of a turn whose final reply has no receipt, telling the assistant to check the reply and send the version that passed. If the assistant is already continuing because of this hook, the hook lets the turn end and records the unchecked reply in the audit.

The Stop hook runs after the reply has been shown, so it guarantees that every turn ends with a checked reply; it cannot hide the first draft. To turn this hook's requirement off without removing the hook, set `claudeCode.requireReceiptForReplies` to `false`.

---

## Troubleshooting

Most problems fall into one of the cases below:

1. **Keel does not appear in the host.** Restart the host completely and check the configuration file's syntax. Run `npx -y @shaungt1/keel-ai doctor` in a terminal to see whether Keel starts. Claude Desktop writes MCP logs to `~/Library/Logs/Claude` on macOS and `%APPDATA%\Claude\logs` on Windows. Keel writes its own diagnostics to standard error, which hosts usually record in those logs.
2. **"Session ... is unknown".** The model skipped `start`, or used a session id from another installation. It should call `start` again.
3. **Rules are proposed but never enforced.** They are waiting for approval. Run `npx -y @shaungt1/keel-ai rules --space <space>` to see their status, and `npx -y @shaungt1/keel-ai approve --space <space>` to approve them.
4. **The knowledge graph is "degraded".** `npx -y @shaungt1/keel-ai doctor` shows the backend's error, such as a Neo4j server that cannot be reached or a missing password variable.
5. **"Keel is receiving more than N calls a minute".** Raise `limits.callsPerMinute` in `settings.json`.

---

## Conclusion

Connecting Keel is one entry in a host's configuration, and everything else creates itself on first start. The settings, the hooks and the alternative backends are optional refinements, and each one is a single, exact change to a single file.
