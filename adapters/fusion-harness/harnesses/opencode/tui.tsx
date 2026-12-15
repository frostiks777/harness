/**
 * OpenCode TUI part of the fusion-harness plugin.
 *
 * Adds palette/slash commands for the /fh-* surface. Each command shells out to
 * the shared `fh` CLI and shows the complete result in a dialog; artifacts are
 * printed in the result itself. Long-running runs stream progress to the CLI
 * process and block with a toast until the command finishes.
 */
import { Plugin } from "@opencode/plugin/tui"
import { spawn } from "node:child_process"
import { homedir } from "node:os"
import * as fs from "node:fs"
import * as path from "node:path"

function fhBin(): string {
  if (process.env.FH_BIN?.trim()) return process.env.FH_BIN.trim()
  const local = path.join(homedir(), ".local", "bin", "fh")
  return fs.existsSync(local) ? local : "fh"
}

type RunResult = { code: number; stdout: string; stderr: string }

function runFh(args: string[], cwd: string): Promise<RunResult> {
  return new Promise((resolve) => {
    const child = spawn(fhBin(), args, { cwd, stdio: ["ignore", "pipe", "pipe"], env: { ...process.env } })
    let stdout = ""
    let stderr = ""
    child.stdout.on("data", (chunk) => (stdout += chunk))
    child.stderr.on("data", (chunk) => (stderr += chunk))
    child.on("error", (error) => resolve({ code: 127, stdout, stderr: `${stderr}${String(error)}` }))
    child.on("close", (code) => resolve({ code: code ?? 1, stdout, stderr }))
  })
}

export default Plugin.define({
  id: "fusion-harness.tui",
  setup(context) {
    const cwd = () => context.location?.directory ?? context.data.location.default().directory ?? process.cwd()

    const execute = async (label: string, args: string[]) => {
      context.ui.toast.show({ title: "Fusion Harness", message: `${label} запущен…` })
      try {
        const result = await runFh(args, cwd())
        const output = result.stdout.trim() || result.stderr.trim() || `fh exited with code ${result.code}`
        const message =
          output.length > 16000
            ? `${output.slice(0, 16000)}\n\n… вывод обрезан в диалоге; полный текст — в артефактах /tmp/fusion-harness-*`
            : output
        await context.ui.dialog.alert({
          title: result.code === 0 ? `Fusion Harness — ${label}` : `Fusion Harness — ${label} (ошибка ${result.code})`,
          message,
        })
      } catch (error) {
        await context.ui.dialog.alert({
          title: `Fusion Harness — ${label}`,
          message: error instanceof Error ? error.message : String(error),
        })
      }
    }

    const commands: Array<{
      id: string
      title: string
      slash: { name: string; arguments?: boolean }
      build: (input: string | undefined) => string[]
    }> = [
      { id: "fusion-harness.fh", title: "Fusion Harness: обзор стека и команд", slash: { name: "fh" }, build: (input) => (input?.trim() ? ["status"] : ["status"]) },
      { id: "fusion-harness.opinion", title: "Fusion Harness: мнения всех моделей (read-only)", slash: { name: "fh-opinion", arguments: true }, build: (input) => ["opinion", input ?? ""] },
      { id: "fusion-harness.debate", title: "Fusion Harness: дебаты моделей (read-only)", slash: { name: "fh-debate", arguments: true }, build: (input) => ["debate", input ?? ""] },
      { id: "fusion-harness.fusion", title: "Fusion Harness: fan-out → один writer → ACK", slash: { name: "fh-fusion", arguments: true }, build: (input) => ["fusion", input ?? ""] },
      { id: "fusion-harness.collaborate", title: "Fusion Harness: план → DAG → исполнение", slash: { name: "fh-collaborate", arguments: true }, build: (input) => ["collaborate", input ?? ""] },
      { id: "fusion-harness.auto-validate", title: "Fusion Harness: gate-first auto-validate", slash: { name: "fh-auto-validate", arguments: true }, build: (input) => ["auto-validate", input ?? ""] },
      { id: "fusion-harness.only", title: "Fusion Harness: один слот напрямую", slash: { name: "fh-only", arguments: true }, build: (input) => ["only", input ?? ""] },
      { id: "fusion-harness.model", title: "Fusion Harness: session-only выбор модели", slash: { name: "fh-model", arguments: true }, build: (input) => ["model", ...(input?.trim() ? input.trim().split(/\s+/) : [])] },
      { id: "fusion-harness.system-prompt", title: "Fusion Harness: системные промпты слотов", slash: { name: "fh-system-prompt" }, build: () => ["system-prompt"] },
      { id: "fusion-harness.reset", title: "Fusion Harness: сброс сессий и overrides", slash: { name: "fh-reset" }, build: () => ["reset"] },
    ]

    context.keymap.layer(() => ({
      mode: "global",
      priority: 10,
      commands: commands.map((command) => ({
        id: command.id,
        title: command.title,
        group: "Fusion Harness",
        palette: true,
        slash: command.slash,
        run: async (input?: string) => {
          await execute(command.slash.name, command.build(input))
        },
      })),
    }))
  },
})
