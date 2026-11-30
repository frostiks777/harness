#!/usr/bin/env node
/**
 * Claude Code PreToolUse guard.
 *
 * Exit code 2 blocks the tool call and feeds stderr back to the model.
 * This is a safety net, not a replacement for permissions: keep deny/ask rules
 * in .claude/settings.json as the primary policy.
 */
let input = "";
process.stdin.setEncoding("utf8");
process.stdin.on("data", (chunk) => { input += chunk; });
process.stdin.on("end", () => {
  let payload;
  try {
    payload = JSON.parse(input);
  } catch {
    process.exit(0);
  }

  const tool = payload.tool_name || payload.toolName || "";
  const args = payload.tool_input || payload.toolInput || {};
  const command = typeof args.command === "string" ? args.command : "";
  const body = [
    args.content,
    args.new_string,
    args.newString,
    args.old_string,
    args.oldString
  ].filter((v) => typeof v === "string").join("\n");

  const dangerous = [
    [/\bgit\s+push\b[^\n]*(--force|-f)(\s|$)/i, "force-push"],
    [/\bgit\s+reset\s+--hard\b/i, "git reset --hard"],
    [/\bgit\s+clean\s+-[a-z]*f[a-z]*d?x?/i, "git clean -fdx"],
    [/\brm\s+-rf\s+(\/|\*|~)(\s|$)/i, "rm -rf on root/home"],
    [/\b(curl|wget)\b[^\n|]*\|\s*(ba)?sh\b/i, "pipe download to shell"],
    [/\bchmod\s+777\b/i, "chmod 777"],
    [/\bdocker\s+system\s+prune\b/i, "docker system prune"]
  ];

  const secrets = [
    [/-----BEGIN (?:[A-Z0-9 ]+ )?PRIVATE KEY-----/i, "private key"],
    [/\bghp_[A-Za-z0-9]{20,}\b/, "GitHub personal access token"],
    [/\bgithub_pat_[A-Za-z0-9_]{20,}\b/, "GitHub fine-grained token"],
    [/\bsk-ant-[A-Za-z0-9_-]{20,}\b/, "Anthropic API key"],
    [/\bAKIA[0-9A-Z]{16}\b/, "AWS access key id"],
    [/\bxox[baprs]-[A-Za-z0-9-]{10,}\b/, "Slack token"]
  ];

  const haystack = `${command}\n${body}`;
  for (const [re, label] of dangerous) {
    if (re.test(haystack)) {
      process.stderr.write(`Blocked by harness: ${label}. Ask the user for an explicit, scoped approval first.\n`);
      process.exit(2);
    }
  }
  for (const [re, label] of secrets) {
    if (re.test(haystack)) {
      process.stderr.write(`Blocked by harness: possible ${label} in tool input. Redact it and use a secret manager or environment variable.\n`);
      process.exit(2);
    }
  }

  process.exit(0);
});
