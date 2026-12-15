/**
 * OpenCode server part of the fusion-harness plugin.
 *
 * Registers model-callable tools for every fusion-harness command. The TUI
 * part (./tui.tsx) adds user-facing /fh-* slash commands and palette entries.
 */
import { spawn } from "node:child_process"
import { homedir } from "node:os"
import * as fs from "node:fs"
import * as path from "node:path"
import { Plugin } from "@opencode/plugin"

function fhBin(): string {
  if (process.env.FH_BIN?.trim()) return process.env.FH_BIN.trim()
  const local = path.join(homedir(), ".local", "bin", "fh")
  return fs.existsSync(local) ? local : "fh"
}

type RunResult = { code: number; stdout: string; stderr: string }

function runFh(args: string[], cwd: string, signal?: AbortSignal): Promise<RunResult> {
  return new Promise((resolve) => {
    const child = spawn(fhBin(), args, { cwd, stdio: ["ignore", "pipe", "pipe"], env: { ...process.env } })
    let stdout = ""
    let stderr = ""
    child.stdout.on("data", (chunk) => (stdout += chunk))
    child.stderr.on("data", (chunk) => (stderr += chunk))
    const onAbort = () => {
      try {
        child.kill("SIGTERM")
      } catch {
        /* already gone */
      }
    }
    if (signal) {
      if (signal.aborted) onAbort()
      else signal.addEventListener("abort", onAbort, { once: true })
    }
    const cleanup = () => signal?.removeEventListener("abort", onAbort)
    child.on("error", (error) => {
      cleanup()
      resolve({ code: 127, stdout, stderr: `${stderr}${String(error)}` })
    })
    child.on("close", (code) => {
      cleanup()
      resolve({ code: code ?? 1, stdout, stderr })
    })
  })
}

function formatResult(result: RunResult): { content: string; failed: boolean } {
  const text = result.stdout.trim() || result.stderr.trim() || `fh exited with code ${result.code}`
  const withStderr = result.code !== 0 && result.stderr.trim() && !text.includes(result.stderr.trim()) ? `${text}\n\n${result.stderr.trim()}` : text
  return { content: withStderr, failed: result.code !== 0 }
}

export default Plugin.define({
  id: "fusion-harness",
  async setup(ctx) {
    const cwd = ctx.location.directory

    await ctx.tool.transform((editor) => {
      editor.namespace({ name: "fusion-harness", description: "Multi-model fusion harness (Combine Your Compute)" })
      const add = (name: string, description: string, properties: Record<string, unknown>, required: string[], buildArgs: (input: any) => string[]) => {
        editor.add({
          name,
          description,
          options: { namespace: "fusion-harness" },
          input: { type: "object", properties, required, additionalProperties: false },
          execute: async (input: any, context?: { signal?: AbortSignal }) => {
            try {
              const result = await runFh(buildArgs(input ?? {}), cwd, context?.signal)
              const formatted = formatResult(result)
              return { content: formatted.content }
            } catch (error) {
              return { content: `fusion-harness: ${error instanceof Error ? error.message : String(error)}` }
            }
          },
        })
      }

      add("fh_status", "Show fusion-harness stack, provider readiness, toolchain, and commands.", {}, [], () => ["status"])
      add(
        "fh_opinion",
        "Ask every configured model for an independent read-only opinion.",
        { prompt: { type: "string", description: "Question for every model" } },
        ["prompt"],
        (input) => ["opinion", String(input.prompt ?? "")],
      )
      add(
        "fh_debate",
        "Run an N-way read-only debate (default 3 rounds).",
        {
          prompt: { type: "string" },
          rounds: { type: "number", description: "Rounds (min 2, max 10)" },
        },
        ["prompt"],
        (input) => ["debate", ...(typeof input.rounds === "number" ? ["--rounds", String(input.rounds)] : []), String(input.prompt ?? "")],
      )
      add(
        "fh_fusion",
        "Read-only research from every slot, then one sole-writer FUSION agent merges/builds and every slot ACKs.",
        {
          prompt: { type: "string" },
          instruction: { type: "string", description: "Optional fusion/merge instruction" },
        },
        ["prompt"],
        (input) => ["fusion", typeof input.instruction === "string" && input.instruction.trim() ? `${String(input.prompt ?? "")} :: ${input.instruction}` : String(input.prompt ?? "")],
      )
      add(
        "fh_collaborate",
        "All slots plan read-only, architect merges a delegation DAG, tasks execute dependency-first with one writer at a time.",
        { prompt: { type: "string" } },
        ["prompt"],
        (input) => ["collaborate", String(input.prompt ?? "")],
      )
      add(
        "fh_auto_validate",
        "Gate-first loop: validator writes uv gate, builder builds until the gate passes.",
        {
          prompt: { type: "string" },
          max_validations: { type: "number" },
          escalate_to_validator_count: { type: "number" },
        },
        ["prompt"],
        (input) => [
          "auto-validate",
          ...(typeof input.max_validations === "number" ? ["--max-validations", String(input.max_validations)] : []),
          ...(typeof input.escalate_to_validator_count === "number" ? ["--escalate-to-validator-count", String(input.escalate_to_validator_count)] : []),
          String(input.prompt ?? ""),
        ],
      )
      add(
        "fh_only",
        "Route one prompt directly to one configured slot (full tools, writer lease).",
        {
          slot: { type: "string", description: "Slot id or name" },
          prompt: { type: "string" },
        },
        ["slot", "prompt"],
        (input) => ["only", String(input.slot ?? ""), String(input.prompt ?? "")],
      )
      add(
        "fh_model",
        "List or set session-only model overrides for a slot.",
        {
          slot: { type: "string" },
          model: { type: "string" },
          thinking: { type: "string" },
          reset: { type: "boolean" },
        },
        [],
        (input) => {
          if (input.reset === true) return ["model", "reset"]
          const args = ["model"]
          if (typeof input.slot === "string" && input.slot.trim()) {
            args.push(input.slot.trim())
            if (typeof input.model === "string" && input.model.trim()) {
              args.push(input.model.trim())
              if (typeof input.thinking === "string" && input.thinking.trim()) args.push(input.thinking.trim())
            }
          }
          return args
        },
      )
      add("fh_system_prompt", "Show the effective system prompt for every slot.", {}, [], () => ["system-prompt"])
      add("fh_reset", "Drop slot sessions and session-only overrides for this project.", {}, [], () => ["reset"])
    })
  },
})
