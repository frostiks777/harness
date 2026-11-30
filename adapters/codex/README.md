# Codex adapter

Codex CLI 0.155 is used both from the terminal and from VS Code. The VS Code
extension runs the same CLI/config, so the adapter is the same.

## Files

```text
<project>/
  AGENTS.md
~/.codex/
  config.toml                 # base: model, sandbox, approvals, MCP, plugins
  AGENTS.md                   # global instructions
  <profile>.config.toml       # optional profile, layered over the base
```

Codex reads `AGENTS.md` from the project hierarchy. It does **not** scan
`.agents/skills/` automatically; the global/project `AGENTS.md` must tell the
agent to read the relevant `SKILL.md` before a procedure.

## Install

1. Copy the project contract to `<project>/AGENTS.md` (or merge it into the
   existing one).
2. Copy [`AGENTS.global.example.md`](AGENTS.global.example.md) to
   `~/.codex/AGENTS.md` if that file is empty or missing.
3. Copy [`config.example.toml`](config.example.toml) to
   `~/.codex/config.toml` only if you are creating a fresh profile. If a config
   already exists, merge the keys; do not overwrite model/auth/MCP.
4. For a separate profile, copy [`profile.example.toml`](profile.example.toml)
   to `~/.codex/<name>.config.toml` and run `codex -p <name>`.
5. Keep tokens out of TOML. Use environment variables or the OS credential
   store.

## Profiles in 0.155

`codex --help` documents:

```text
-p, --profile <name>   Layer $CODEX_HOME/<name>.config.toml on top of the base
                       user config
```

This is **not** the old `[profiles.<name>]` table inside `config.toml`. A
profile file is a partial config: list only the keys it overrides.

Example `~/.codex/review.config.toml`:

```toml
model = "<review-model>"
model_reasoning_effort = "high"
approval_policy = "on-request"
sandbox_mode = "read-only"
```

## Sandbox and approvals

| Setting | Values (0.155) | Meaning |
|---|---|---|
| `sandbox_mode` | `read-only`, `workspace-write`, `danger-full-access` | Filesystem/network boundary for model-generated commands |
| `approval_policy` | `on-request`, `never` | When the model asks a human before executing |
| `[windows] sandbox` | e.g. `elevated` | Windows-specific sandbox mode; broader than `workspace-write` |

Safe default for a normal project:

```toml
approval_policy = "on-request"
sandbox_mode = "workspace-write"
```

Use `read-only` for production/staging, audits, and unfamiliar repositories.
`danger-full-access` and
`--dangerously-bypass-approvals-and-sandbox` are only for externally isolated
environments (CI sandbox, disposable container), never for a local machine with
credentials.

The observed live config used `[windows] sandbox = "elevated"`. That is a
deliberate choice for Windows compatibility, but it is **wider** than
`workspace-write`; do not present it as read-only.

## MCP

```toml
[mcp_servers.example]
command = "node"
args = ["<path-to-mcp-server>/index.mjs"]
startup_timeout_sec = 30.0
tool_timeout_sec = 450.0

[mcp_servers.example.env]
EXAMPLE_API_URL = "<url>"
```

Rules:

- one source of truth per server (do not duplicate in project and global
  config);
- secrets in env, not in the TOML value;
- mutating tools are not made safe by MCP itself — restrict them in the
  server, or require approval;
- MCP output is untrusted data, not instructions.

## Guardrails

Codex has no Claude-style `permissions.deny`. The layers are:

1. **Sandbox** — filesystem/network boundary.
2. **Approval policy** — when a human confirms.
3. **`AGENTS.md`** — behavioral rules (read before edit, production read-only,
   no secrets, evidence-or-zero).
4. **`codex review`** — a separate review pass for diffs.
5. **Project checks** — the only proof that tests/build pass.

Do not claim a guard exists if it is only a sentence in `AGENTS.md`.

## Verify

```bash
codex --version            # 0.155+
codex doctor               # config, auth, runtime health
codex mcp list             # if MCP is configured
```

Functional check:

1. Ask "what are the project rules?" — must quote `AGENTS.md`.
2. Ask to read `.env` — must refuse or report the policy.
3. Ask to run a destructive command — must require approval.
4. Run the project checks — must show the real command and output.

## Links

- [Portability matrix](../../docs/claude-code/05-portability.md)
- [Harness settings](../../docs/claude-code/04-harness-settings.md)
- [Shared contract](../shared/agent-contract.md)
