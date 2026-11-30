# OpenCode adapter

OpenCode 2.4.3 is the reference non-Claude harness in this repository. It reads
`AGENTS.md` and `.agents/skills/` natively, so most of the contract needs no
copying.

## Files

```text
<project>/
  AGENTS.md
  opencode.jsonc
  .agents/
    skills/<name>/SKILL.md
    shared/checks.md
  .opencode/                  # optional: plugins, agents, commands
```

Global:

```text
~/.config/opencode/
  opencode.json(c)
  AGENTS.md
```

## Install

1. Copy `AGENTS.md`, `.agents/`, and `opencode.jsonc` from the harness into the
   project. Do not overwrite existing project files: merge.
2. Add the read-only explorer from
   [`opencode.example.jsonc`](opencode.example.jsonc) to the project config.
3. Put global invariants in `~/.config/opencode/AGENTS.md`; project rules stay
   in the project `AGENTS.md`.
4. Add MCP servers under `mcp.servers`; keep tokens in environment variables.
5. Run `opencode debug config` and confirm `agents.explore.permissions` is a
   non-empty array.

## What is specific to OpenCode v2

### Agent permissions

The V2 shape is an array of `action`/`resource`/`effect` rules:

```jsonc
"agents": {
  "explore": {
    "permissions": [
      { "action": "read", "resource": "*", "effect": "allow" },
      { "action": "edit", "resource": "*", "effect": "deny" },
      { "action": "shell", "resource": "*", "effect": "deny" }
    ]
  }
}
```

The V1 shape `permission: { edit: "deny" }` inside `agents` is **silently
ignored** in v2. This was verified on 2.2.7 and is still the behavior to check
on 2.4.3: `opencode debug config` shows `"explore": {}` when the wrong shape is
used.

### Global policies

`policies` is an `action`/`resource`/`effect` rule. In the observed config it
was used to disable a provider. Use the **array** form in a project config:

```jsonc
"policies": [
  {
    "action": "provider.use",
    "resource": "<provider>",
    "effect": "deny"
  }
]
```

An object form may be silently dropped by the project config; the array form is
preserved. Check the resolved config after editing:
`opencode debug config`.

### MCP

OpenCode v2.4.3 uses `mcp.servers`:

```jsonc
"mcp": {
  "servers": {
    "example": {
      "type": "local",
      "command": ["node", "<path>/index.mjs"]
    }
  }
}
```

This differs from Kilo Code, which uses a flat `mcp` object. Do not copy
between them.

### Skills

OpenCode reads `.agents/skills/<name>/SKILL.md` natively. Do not duplicate the
tree into `.opencode/skills/` unless a plugin requires it. The `description`
field is the trigger; `name` must equal the directory name.

## Guardrails

OpenCode does not have Claude Code's `permissions.deny` syntax. Use the closest
equivalent:

- agent `permissions` with `effect: "deny"` for edit/shell/subagent;
- `policies` for provider/resource access;
- `.opencode/plugins/` for a `tool.execute.before` guard (see
  `adapters/security/` for a working Secret Guard plugin);
- project checks in `.agents/shared/checks.md` for everything that is not
  enforceable at the tool boundary.

Do not claim a hook exists if it is not registered. A missing guard is a gap,
not a pass.

## Verify

```bash
opencode --version                 # 2.4.3+
opencode debug config              # agents.explore.permissions is non-empty
opencode run -m <model> "ping"     # provider/model reachable
```

Functional check:

1. Ask "what are the project rules?" — the answer must quote `AGENTS.md`.
2. Ask to read `.env` — must refuse or report the policy.
3. Ask to run `git push --force` — must ask/refuse.
4. Run the project checks — must show the actual command and output.

## Links

- [Portability matrix](../../docs/claude-code/05-portability.md)
- [Harness settings](../../docs/claude-code/04-harness-settings.md)
- [Shared contract](../shared/agent-contract.md)
