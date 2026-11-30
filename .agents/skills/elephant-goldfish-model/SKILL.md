---
name: elephant-goldfish-model
description: >-
  Elephant-Goldfish Model (EGM): develop an idea into a design specification with a
  context-holding "elephant" pass, then review documents with independent "goldfish"
  reviewers that start from fresh context with no conversation history. Use for
  brainstorming a half-formed idea into an RFC, drafting or revising a design
  document, spec, README or implementation plan, adversarial multi-lens review of a
  design document, checking drift between documents and code, or a lightweight
  checklist/execute/review cycle for small changes. Triggers: "EGM",
  "elephant-goldfish", "goldfish review", "review with fresh eyes", "review this
  design/spec/plan", "draft a design doc", "drift report", "egm-review",
  "egm-brainstorm", "egm-draft", "egm-lite". Don't use for code implementation,
  ordinary code review, or single-paragraph copy editing.
license: Apache-2.0
---

# Elephant-Goldfish Model (EGM)

EGM is a design workflow. An **Elephant** holds the project context and drafts the
specification; **Goldfish** reviewers read the draft and its source material in a
fresh context with no conversation history, so unstated assumptions and blind spots
surface; the **user** makes the architectural trade-offs and approves the
specification before implementation.

This skill is a harness wrapper around the canonical EGM bundle
(`google/elephant-goldfish-model`, Apache-2.0, see `UPSTREAM.json`). The complete
upstream plugin is preserved inside this skill directory. The only edits to upstream
text are `${CLAUDE_PLUGIN_ROOT}` references rewritten to bundle-relative paths.

## Bundle layout

`<plugin-root>` below means **this skill's directory** — the skill tool reports the
base directory when it loads this file. Canonical upstream layout is preserved:
sub-skills sit in `<plugin-root>/skills/<name>/`, so their `../../…` links resolve to
`<plugin-root>`.

| Path | Contents |
|---|---|
| `skills/egm-*/SKILL.md` | Canonical sub-skill instructions — read the one the request needs |
| `agents/*.md` | Reviewer personas (frontmatter `name`, e.g. `egm-zoom-out`, plus the prompt body) |
| `resources/execution_instructions.md` | Shared execution rules: resource paths, Goldfish isolation, design constraints |
| `resources/document_standards/*.md` | Review standards: feature spec, implementation readiness, zoom-out, re-implementation, Heilmeier |
| `docs/*.md` | Upstream host integration guides and quickstart, including `opencode.md` |
| `README.md`, `LICENSE`, `TESTING.md`, `tests/` | Upstream README, Apache-2.0 license and validation material |

## Routing

Read the matching sub-skill file before acting; do not approximate its rules from
memory. `<plugin-root>` is the base path above.

| Request | Read |
|---|---|
| Turn an idea into a refined RFC / concepts brief | `<plugin-root>/skills/egm-brainstorm/SKILL.md` |
| Draft a design document section by section | `<plugin-root>/skills/egm-draft/SKILL.md` |
| Full Goldfish review of a design document (5 stages) | `<plugin-root>/skills/egm-review/SKILL.md` |
| Automated antagonistic review loop over docs | `<plugin-root>/skills/egm-review-loop/SKILL.md` |
| Apply reviewer findings and resolve them | `<plugin-root>/skills/egm-resolve/SKILL.md` |
| Lightweight checklist → execute → review cycle | `<plugin-root>/skills/egm-lite/SKILL.md` |
| Document a codebase subtree with README.md files | `<plugin-root>/skills/egm-bootstrap/SKILL.md` |
| Drift report: documents vs. code | `<plugin-root>/skills/egm-drift-report/SKILL.md` |

Before running a review phase, read the applicable sections of
`<plugin-root>/resources/execution_instructions.md` — they carry the Goldfish
isolation rules and the shared design/review constraints. Do not apply its
drafting-only section to review phases.

## Harness mapping

Upstream text names other hosts' tools. In this harness:

- **Subagent tool** (upstream `invoke_subagent` / `Agent` / `spawn_agent`) → the
  `subagent` tool. Pass the persona body (read from `agents/<file>.md`, or the
  resolved absolute path plus its content) as the prompt; the child starts without
  this conversation, which is the required Goldfish isolation.
- **Structured question tool** (upstream `ask_question`) → `ask_user_question`.
  Where upstream forbids structured tools for open-ended input, ask in plain chat.
- **Read/write tools** → `read` and `write`. Resolve `<plugin-root>` first, then
  read bundled files by absolute path.

If no subagent tool is available, stop and tell the user that a review in the same
context is not a Goldfish review. Never simulate reviewers in the parent
conversation.

## Goldfish isolation (mandatory)

- Each reviewer gets a **fresh** subagent with no parent history, private reasoning,
  memory, or earlier reviewer findings. Pass only: the persona, the target document
  path, the approved context file paths, the relevant standard, and the single
  review question.
- Reviewers are read-only in intent: instruct the subagent to only read files and to
  return the report as text. Do not let a reviewer edit the workspace. This harness
  does not enforce read-only for child agents, so the instruction is the control —
  say so if the user asks about isolation guarantees.
- Run independent lenses in parallel where the sub-skill says so, then synthesise.
- If a reviewer returns malformed or incomplete results, report it as incomplete; do
  not fill the gap from the parent context.

## Workflow invariants

- The user approves each gate. Missing tools or elapsed time are not approval.
- Write large artifacts (concepts brief, drafts, reports) to files in the workspace
  and link them in chat; do not dump them into the conversation.
- Follow the plain-English and anti-sycophancy rules in the sub-skills verbatim.

## Provenance

Source, pinned commit, version and adaptation notes: `UPSTREAM.json`. Upstream
labels its sub-skills `disable-model-invocation: true` (they are slash-command
entry points in other hosts); here they are read as files, so that flag is inert and
this wrapper is the model-invocable entry point.
