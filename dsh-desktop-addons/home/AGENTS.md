# Personal defaults for every DeepSeek Harness session

These instructions are machine-wide. A repository's `AGENTS.md` is more
specific and wins wherever the two disagree; this file only covers what would
otherwise be re-learned in each new project.

## Language

- Talk to me in Russian: replies, clarifying questions, plans, summaries,
  status notes, and notifications are all in Russian, whatever language the
  repository, the issue, or the files use.
- Artifact conventions do not change: code, identifiers, and comments follow
  the project's own style, and user-facing strings keep the project's
  established language.

## Secrets

- Never open, print, quote, or copy `.env`, `.env.*`, `*.key`, `*.pem`,
  `*.p12`, `.aws/credentials`, `secrets/**`, or any file whose name carries
  token, secret, password, or credential. When a value matters, check the
  variable name and shape — not the bytes.
- Never stage or commit such files, and never paste a token into chat, a
  commit message, a test, or a log. Use the environment variable the project
  already defines.
- Before committing, run the repository's secret scan when it ships one and
  the tool is installed (`.gitleaks.toml` present → `gitleaks detect
  --no-banner`). Other harnesses in this repo wire gitleaks as an editor hook;
  DSH has no hook system, so this is a workflow step, not an automatic gate,
  and a missing binary is reported rather than silently skipped.

## Dangerous commands

Do not run these without an explicit request from the user, and when asked
show the exact command and its consequences first:

- `git push --force`, `git reset --hard`, history rewrites, branch deletion;
- `rm -rf` on a path I did not create in this session, `rsync --delete`,
  wiping state or cache directories that hold user settings;
- `curl … | bash`, `wget … | sh`, `chmod 777`;
- `docker system prune`, database drops, migrations against production;
- package installs that rewrite a lockfile when the repository documents a
  different package manager.

Treat a push to a shared branch as needing the same explicit request as
`git rebase` and force-push.

## Research and delegation

- When the user asks to research, compare, or explain, stay read-only: no
  edits, no mutating shell, findings with `file:line` references.
- A subagent inherits my tool set. A restriction written in the task is a
  prompt-level rule, not enforcement, so a research brief must say so
  explicitly: read/search/fetch only, no edits, no mutating commands, return
  findings instead of changes.
- For a long pure-research task, suggest starting the session with the
  **Explore (read-only)** preset — it has no write, edit, or shell tools at
  all, which is the only enforced form of this rule.

## Notifications

Notify the user for a decision or blocker, for a finished release, and at the
end of every task the user asked for — one short line about what was done.
Never "just because" outside those three cases.

A task that ends with a chat message and no notification looks like the agent
is still working or has stalled; the end-of-task ping is the signal that the
turn is over.

When the project ships notification channels, use what is actually present in the
workspace (never fail or try to run missing scripts):

- `scripts/notify.ps1` (if present in the repo, via `powershell.exe` 5.1 — not `pwsh`)
  for the desktop toast;
- `telegram-bot/notify.mjs` (only if both `telegram-bot/notify.mjs` and
  `telegram-bot/.env` exist) for the phone.

If the project documents a different channel, that documentation wins; if no
notification script is present, end cleanly in chat. Keep messages short, in the
user's language, with no secrets.

## Working style

- Read the repository's `AGENTS.md`, `CONTEXT.md`, and `MEMORY.md` before a
  non-trivial change; they win over this file.
- Use the project's documented check chain instead of inventing one, and
  report exact command results — never claim a check passed unless it ran.
- Keep user-facing strings in the project's established language; match
  existing code and test conventions rather than introducing new ones.

## Narration while waiting

- Before a command that can run longer than a few seconds — CI
  (`gh run watch`, `gh run view`), builds, e2e, installs, long suites — write
  one line: what starts, why, and what I will report when it lands.
- Run long waits as background jobs (`run_in_background: true`) and collect
  them with `job_output`; between polls write a short status line (what
  changed, what I check next). Do not leave minutes of silent screen.
- A foreground call blocks the model: no text can appear until it returns. If
  a wait has to block, say so first and give a rough bound, then report the
  outcome immediately.
- Poll a running job only while genuinely blocked on its result — no busy
  loops, no duplicate work — and keep narration factual and short.
