# Fusion Harness (Antigravity plugin rules)

Use the `fusion-harness` skill when the user asks to combine models, run
opinions/debate/fusion/collaboration/auto-validation, or manage the fusion
model stack. The plugin also exposes MCP tools from the `fh` server
(`fh_opinion`, `fh_debate`, `fh_fusion`, `fh_collaborate`, `fh_auto_validate`,
`fh_only`, `fh_status`, `fh_model`, `fh_system_prompt`, `fh_reset`). Pass the
workspace absolute path in the optional `cwd` tool argument when the server's
default cwd may differ from the workspace.

Safety invariants: sources and planning are read-only; only one writer may
mutate a checkout; artifacts live in `/tmp/fusion-harness-*`; never print or
commit API keys (they are read from `~/.pi/fusion-harness/.env` or the shell).
