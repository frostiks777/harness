import { Plugin } from "@opencode/plugin"
import { resolve } from "node:path"
import { parseGitCommands } from "./git-command"
import { checkCommit, checkPush, findRepoRoot, GuardError } from "./guard"
import { formatFindings } from "./scanner"

/**
 * Secret Guard перехватывает только коммит и push, выполняемые агентом через
 * shell-инструмент OpenCode. Коммиты мимо OpenCode (IDE, терминал владельца)
 * этот плагин не видит — для них нужен отдельный git pre-commit hook.
 *
 * Отключение для владельца: OPENCODE_SECRET_GUARD=off в окружении сервера
 * OpenCode. Агенту этот рычаг недоступен: переменная читается при загрузке
 * плагина, а не из текста команды.
 */
const DISABLED = process.env.OPENCODE_SECRET_GUARD === "off"

export default Plugin.define({
  id: "secret-guard",
  async setup(ctx) {
    if (DISABLED) return

    await ctx.tool.hook("execute.before", async (event) => {
      if (event.tool !== "bash" && event.tool !== "shell") return

      const input = event.input as {
        command?: unknown
        workdir?: unknown
        cwd?: unknown
      }
      const command = typeof input.command === "string" ? input.command : ""
      if (!command) return

      const parsed = parseGitCommands(command)
      if (parsed.length === 0) return

      const baseDirectory =
        typeof input.workdir === "string"
          ? resolve(ctx.location.directory, input.workdir)
          : typeof input.cwd === "string"
            ? resolve(ctx.location.directory, input.cwd)
            : ctx.location.directory

      for (const gitCommand of parsed) {
        if (gitCommand.dryRun) continue

        const directory = gitCommand.dir ? resolve(baseDirectory, gitCommand.dir) : baseDirectory
        const root = await findRepoRoot(directory)
        if (!root) {
          throw new Error(
            `Secret Guard: не удалось определить git-репозиторий для «${gitCommand.subcommand}» в ${directory}. ` +
              "Команда заблокирована, потому что проверить изменения невозможно.",
          )
        }

        let findings
        try {
          findings =
            gitCommand.subcommand === "commit"
              ? await checkCommit(root, gitCommand)
              : await checkPush(root, gitCommand)
        } catch (error) {
          if (error instanceof GuardError) {
            throw new Error(
              `Secret Guard: не удалось проверить изменения (${error.message}). ` +
                `${gitCommand.subcommand === "commit" ? "Коммит" : "Push"} заблокирован из осторожности.`,
            )
          }
          throw error
        }

        if (findings.length > 0) {
          throw new Error(formatFindings(findings, gitCommand.subcommand))
        }
      }
    })
  },
})
