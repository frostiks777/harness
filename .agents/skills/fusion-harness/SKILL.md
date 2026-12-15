---
name: fusion-harness
description: "Fuse 2–5 frontier models instead of racing them (disler/fusion-harness port): N-way opinions, debate, one-writer fusion with context ACKs, dependency-DAG collaboration, and gate-first auto-validation. Use when the user asks to combine models, run /fh-opinion, /fh-debate, /fh-fusion, /fh-collaborate, /fh-auto-validate, /fh-only, inspect or change the fusion model stack, or invoke fusion-harness / `fh` / Combine Your Compute."
---

# Fusion Harness

Portable port of [disler/fusion-harness](https://github.com/disler/fusion-harness).
One configured **ARCHITECT**, one primary/Main **BUILDER**, and up to three
secondary **BUILDERS** work on the same checkout. The shared CLI is `fh`; the
original Pi extension also lives in `~/github/fusion-harness`.

## Commands

| Command | Behavior |
| --- | --- |
| `fh status` | Stack, provider key readiness, toolchain, command index. |
| `fh opinion <prompt>` | Every slot answers independently with read-only tools. |
| `fh debate [--rounds N] <prompt>` | N-way read-only debate (default 3 rounds, min 2, max 10); no judge. |
| `fh fusion "<prompt>" ["<instruction>"]` or `fh fusion <prompt> :: <instruction>` | Parallel read-only research → one fresh sole-writer FUSION agent → every slot must ACK the fused SHA-256. |
| `fh collaborate <prompt>` | All slots plan read-only → architect writes one delegation DAG → tasks run on dependency readiness (reads overlap, exactly one write-enabled child at a time) → final architect integration. |
| `fh auto-validate [--max-validations N] <prompt>` | VALIDATOR writes a `uv` acceptance gate to disk first, baseline must be red, BUILDER builds until green (default cap 5; triage at failure 3, one gate repair). |
| `fh only <slot> <prompt>` | Route one prompt to one slot with full tools (holds the writer lease). |
| `fh model [slot] [provider/model] [thinking]` | Show/set session-only overrides; never rewrites the YAML. `fh model reset` clears them. |
| `fh system-prompt` | Effective system prompt per slot (base + appended prompts). |
| `fh reset` | Drop slot sessions and session-only overrides for this project. |
| `fh mcp` | Stdio MCP server exposing the same commands as tools (`fh_opinion`, `fh_debate`, `fh_fusion`, `fh_collaborate`, `fh_auto_validate`, `fh_only`, `fh_status`, `fh_model`, `fh_system_prompt`, `fh_reset`). |

Native harness commands are also registered where available: `/fh-*` slash
commands in OpenCode, DSH, and Kilo Code, plus MCP tools in Antigravity/Kilo.
In Pi, launch the upstream extension with the local stack:

```bash
pi -e ~/github/fusion-harness/extensions/fusion-harness/fusion-harness.ts \
  --fh-config ~/.pi/fusion-harness/model-stack-local.yaml
```

## Stack and keys

- Stack config: `--config <path>`, `FH_CONFIG`, or default
  `~/.pi/fusion-harness/model-stack-local.yaml` (2–5 slots, exactly one
  `architect: true` and one non-architect `primary: true`, models fully
  qualified as `provider/id`).
- Keys: shell env, else `~/.pi/fusion-harness/.env` or
  `~/github/fusion-harness/.env`. Never print key values, never commit `.env`.
  This machine uses `OPENCODE_API_KEY` (`opencode-go/*`) and `MINIMAX_API_KEY`
  (`minimax/*`); other providers need their matching env keys.
- Every Python child runs through `pi --mode json -p`; check `pi --version` and
  provider readiness with `fh status` before a live run.

## Invariants (do not weaken)

1. **Single writer.** Opinion, debate, fusion sources, and collaboration
   planning use read-only tools (`read,grep,find,ls`). Only the fusion writer,
   one write-enabled collaboration task at a time, or an `only` call may mutate
   the checkout. Mutating commands hold an atomic CWD writer lease in
   `/tmp/fusion-harness-writer-locks/`; if it is busy, wait — do not delete it.
2. **Artifacts.** Each run writes an inspectable directory `/tmp/fusion-harness-*`
   with `stack.json`, `prompt.md`, per-agent answers, round reports, and
   `summary.json`. Quote the artifacts path in the final answer.
3. **Never silently truncate debate.** If a prior-round packet exceeds the
   handoff budget, the command fails loudly instead of dropping opinions.
4. **No worktrees.** Collaboration observes `git worktree` commands and fails
   the run if any appear.
5. **Secrets and prod.** Follow the project AGENTS.md: read-only in
   production/staging, no tokens in code/logs/commits, no destructive commands
   without confirmation.

## When using this skill

1. Run `fh status` once to confirm the active stack and that required keys are
   present. If `pi` or keys are missing, report exactly which provider env key
   is missing instead of inventing a model call.
2. Pick the smallest command that answers the task: `opinion` for quick
   comparison, `debate` for contested decisions, `fusion` for implementation
   that needs merged context, `collaborate` for multi-step work, and
   `auto-validate` when a prefixed gate-first build loop is wanted.
3. Pass the full output through to the user, including failures per slot and
   the artifacts directory. Do not claim a slot succeeded if its section says
   `FAILED`.
4. For long runs prefer running `fh ...` in a terminal/background process and
   streaming progress lines; never spawn parallel mutating commands in the same
   checkout.
