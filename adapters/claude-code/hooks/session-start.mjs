#!/usr/bin/env node
/**
 * Claude Code SessionStart hook.
 *
 * Adds a short, harness-level reminder. Project instructions are already loaded
 * from CLAUDE.md / AGENTS.md, so this file must stay small and must not repeat
 * them.
 */
let input = "";
process.stdin.setEncoding("utf8");
process.stdin.on("data", (chunk) => { input += chunk; });
process.stdin.on("end", () => {
  const context = [
    "Harness contract: read AGENTS.md before edits; read files before editing.",
    "Plan first for >2 files, production, destructive or outward-facing changes.",
    "Never write secrets to code, logs or commits. Production is read-only unless explicitly authorized.",
    "Verify with the project's real commands before saying done; report PASS/FAIL with output.",
    "If the user says stop/wait, stop immediately and list possible side effects."
  ].join(" ");

  process.stdout.write(JSON.stringify({
    hookSpecificOutput: {
      hookEventName: "SessionStart",
      additionalContext: context
    }
  }));
});
