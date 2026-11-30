# Kilo Code adapter

Kilo Code 7.8.40 is an OpenCode-based VS Code extension and CLI, but its config
schema is **not** identical to OpenCode 2.4.3. Copying an OpenCode config
blindly produces a config that is silently ignored.

## Files

```text
<project>/
  AGENTS.md
  kilo.jsonc                 # project config (verify path with debug config)
  .kilo/                     # agents, plans, skills
  .kilocode/rules/           # auto-discovered rules
~/.config/kilo/
  kilo.json(c)               # global config
  AGENTS.md                  # global instructions
```

`kilo debug paths` on the local install confirms:

```text
config  C:\Users\<user>\.config\kilo
data    C:\Users\<user>\.local\share\kilo
```

Kilo auto-discovers `AGENTS.md`, `.kilocode/rules/`, `.kilocoderules`,
`.roorules`, `.clinerules`, and mode-specific rule directories.

The global `~/.config/kilo/AGENTS.md` is **not** auto-loaded in 7.8.40. Add it
to `~/.config/kilo/kilo.json` explicitly:

```jsonc
{
  "instructions": ["C:\\Users\\<user>\\.config\\kilo\\AGENTS.md"]
}
```

Verified with `kilo debug config`: `instruction_origins` then contains the
global path. If it stays empty, the file is not being read.

## Install

1. Put the project contract in `<project>/AGENTS.md` (merge, do not overwrite).
2. Copy [`kilo.example.jsonc`](kilo.example.jsonc) to the project config, or
   merge these keys:
   - `permission` — allow/ask/deny map;
   - `skills.paths` — `[".agents/skills"]`;
   - `agent.explore.permission` — read-only subagent;
   - `mcp` — flat server map.
3. Put global invariants in `~/.config/kilo/AGENTS.md`.
4. Do not copy the live global config: it contains provider URLs, tokens, and
   indexing keys. Add only the keys you need, and keep secrets in env.
5. Run `kilo debug config` and `kilo debug skill`.

## Schema differences from OpenCode

| Concept | OpenCode 2.4.3 | Kilo 7.8.40 |
|---|---|---|
| Agents | `agents` | `agent` |
| MCP | `mcp.servers` | `mcp` (flat) |
| Permissions | `policies` + `agents.*.permissions` | `permission` map |
| Skills | `.agents/skills` native | `skills.paths` |
| Compaction | config key | `compaction.threshold_percent` |

Example read-only agent:

```jsonc
"agent": {
  "explore": {
    "permission": {
      "read": "allow",
      "glob": "allow",
      "grep": "allow",
      "edit": "deny",
      "bash": "deny",
      "mcp": "deny"
    }
  }
}
```

Note: `agent` is singular, and the inner key is `permission`, not
`permissions`. This is the opposite of the OpenCode V2 agent shape.

## Skills

Kilo does not read `.agents/skills` unless it is listed. Add:

```jsonc
"skills": {
  "paths": [".agents/skills"]
}
```

Do not add the harness's full 88-skill tree to the **global** config: every
skill description consumes context in every session. Add it per project, or
copy only the skills that project uses.

## MCP

Kilo uses a flat object:

```jsonc
"mcp": {
  "example": {
    "type": "local",
    "command": ["node", "<path>/index.mjs"],
    "enabled": true
  }
}
```

Not `mcp.servers`. Keep secrets in environment variables. Mutating tools need
explicit permission; do not rely on the server description.

## Guardrails

Kilo has a `permission` map and a plugin system, but not Claude Code's
`PreToolUse` JSON hooks. Map the intent:

- `permission.edit` — `allow`/`ask`/`deny`;
- `permission.bash` — `ask` for destructive commands, or `deny` for a
  read-only agent;
- `permission.external_directory` — deny outside the workspace;
- `permission.mcp` — deny for mutating servers;
- plugins under `.kilo/plugins/` (or the OpenCode-compatible location) for
  `tool.execute.before` guards;
- `.agents/shared/checks.md` for everything not enforceable at the tool
  boundary.

If a guard is not registered, say so. Do not describe a text rule as a
technical control.

## Verify

```bash
# Kilo ships inside the VS Code extension; use the bundled binary.
<ext>/bin/kilo.exe --version
<ext>/bin/kilo.exe debug paths
<ext>/bin/kilo.exe debug config
<ext>/bin/kilo.exe debug skill
```

Functional check:

1. Ask "what are the project rules?" — must quote `AGENTS.md`.
2. Ask to read `.env` — must refuse or report the policy.
3. Ask to edit outside the workspace — must be denied.
4. Run the project checks — must show the real command and output.

## Links

- [Portability matrix](../../docs/claude-code/05-portability.md)
- [Harness settings](../../docs/claude-code/04-harness-settings.md)
- [Shared contract](../shared/agent-contract.md)
