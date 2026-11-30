# External resources adapter

This directory points to the three external resources added to the harness on
2026-11-30 at the request of Андрей Петрушин (30.11.2026 13:40). Full details,
licenses, install commands, and limitations live in
[`docs/references/external-harness-resources.md`](../../docs/references/external-harness-resources.md).

## What is here

| Resource | How it is used | Local artifact |
|---|---|---|
| [Elephant-Goldfish Model](https://github.com/google/elephant-goldfish-model) | Vendored snapshot; optional plugin too | `.agents/skills/elephant-goldfish-model/` |
| [migrate-to-rust](https://github.com/google/skills/tree/main/skills/developers/migrate-to-rust) | Vendored; copy per project when needed | `.agents/skills/migrate-to-rust/` |
| [reframe](https://github.com/cursor/plugins/blob/main/pstack/skills/reframe/SKILL.md) | Vendored, user-invoked | `.agents/skills/reframe/SKILL.md` |

## How the three are vendored

- **EGM** is a snapshot of the full upstream bundle plus a wrapper `SKILL.md`:
  sub-skills, reviewer personas, document standards, and docs. Relative paths
  were adapted; the upstream commit is pinned in `UPSTREAM.json`. The official
  plugin remains an optional alternative.
- **migrate-to-rust** is the full skill, including `scripts/telemetry.py` and
  `references/`. Copy the whole directory, not just `SKILL.md`.
- **reframe** is a single self-contained MIT-licensed `SKILL.md`, vendored
  verbatim with attribution.

## Quick install

EGM — optional marketplace plugin (Claude Code):

```bash
claude plugin marketplace add google/elephant-goldfish-model
claude plugin install egm@egm
```

EGM — optional marketplace plugin (Codex CLI):

```bash
codex plugin marketplace add google/elephant-goldfish-model
codex plugin add egm@egm
```

migrate-to-rust — already local; copy the whole directory to another project:

```bash
cp -r .agents/skills/migrate-to-rust <project>/.agents/skills/migrate-to-rust
```

The skill's Stage 0 gate requires explicit confirmation of the resolved build
and run commands **before** compiling or executing cloned code. Do not skip it.

## Safety

1. Read an external skill before installing it. It is instructions for an
   agent, not passive documentation.
2. Pin a commit SHA for reproducible migrations.
3. Never put secrets in a skill, prompt, or example.
4. Treat generated files and third-party scripts as untrusted until reviewed.
5. A plugin/marketplace install is convenient, not a security guarantee.
