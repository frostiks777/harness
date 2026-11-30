/**
 * Git-часть Secret Guard: получить diff, который реально уйдёт в коммит или
 * push, и отдать его сканеру.
 *
 * Техническая ошибка проверки трактуется как блокировка (fail closed): лучше
 * остановить коммит, чем пропустить секрет из-за недоступного git.
 */

import { execFile } from "node:child_process"
import { readFileSync, statSync } from "node:fs"
import { resolve } from "node:path"
import { scanContent, scanDiff, type Finding } from "./scanner"
import type { GitCommand } from "./git-command"

const MAX_BUFFER = 128 * 1024 * 1024
const MAX_MESSAGE_FILE_BYTES = 1024 * 1024
const MAX_SCANNED_FILE_BYTES = 2 * 1024 * 1024
const MAX_UNTRACKED_FILES = 5000
const EMPTY_TREE = "4b825dc642cb6eb9a060e54bf8d69288fbee4904"

export class GuardError extends Error {}

function runGit(cwd: string, args: string[]): Promise<string> {
  return new Promise((resolvePromise, reject) => {
    execFile(
      "git",
      ["-C", cwd, "-c", "core.quotepath=false", ...args],
      { encoding: "utf8", maxBuffer: MAX_BUFFER, windowsHide: true },
      (error, stdout, stderr) => {
        if (error) {
          const detail = String(stderr || error.message || "git failed")
            .trim()
            .split(/\r?\n/)[0]
            .slice(0, 300)
          reject(new GuardError(detail))
          return
        }
        resolvePromise(stdout)
      },
    )
  })
}

export async function findRepoRoot(directory: string): Promise<string | null> {
  try {
    const output = await runGit(directory, ["rev-parse", "--show-toplevel"])
    return output.trim() || null
  } catch {
    return null
  }
}

async function resolveCommit(root: string, ref: string): Promise<string | null> {
  try {
    const output = await runGit(root, ["rev-parse", "--verify", "--quiet", `${ref}^{commit}`])
    return output.trim() || null
  } catch {
    return null
  }
}

const DIFF_FLAGS = ["-U0", "--no-color", "--no-ext-diff", "--diff-filter=ACMR"]

function scanMessage(message: string): Finding[] {
  return scanContent(message, "(commit message)")
}

function scanMessageFile(root: string, path: string): Finding[] {
  try {
    const absolute = resolve(root, path)
    if (!statSync(absolute).isFile()) return []
    if (statSync(absolute).size > MAX_MESSAGE_FILE_BYTES) return []
    return scanContent(readFileSync(absolute, "utf8"), path)
  } catch {
    // Git сам сообщит, что файл сообщения недоступен; это не повод менять
    // поведение guard.
    return []
  }
}

function isBinary(buffer: Buffer): boolean {
  const limit = Math.min(buffer.length, 8000)
  for (let index = 0; index < limit; index++) {
    if (buffer[index] === 0) return true
  }
  return false
}

/**
 * Сканирует untracked-файлы. Нужно для команды `git add ... && git commit`:
 * к моменту проверки индекс ещё пуст, но коммит заберёт содержимое файлов.
 * `.gitignore` учитывается — иначе скан упирался бы в node_modules.
 */
async function scanUntracked(root: string): Promise<Finding[]> {
  const output = await runGit(root, ["ls-files", "--others", "--exclude-standard", "-z"])
  const files = output.split("\u0000").filter(Boolean)

  if (files.length > MAX_UNTRACKED_FILES) {
    throw new GuardError(
      `слишком много untracked-файлов (${files.length}); раздели git add и git commit на отдельные команды`,
    )
  }

  const findings: Finding[] = []
  for (const file of files) {
    try {
      const absolute = resolve(root, file)
      const stats = statSync(absolute)
      if (!stats.isFile() || stats.size > MAX_SCANNED_FILE_BYTES) continue
      const buffer = readFileSync(absolute)
      if (isBinary(buffer)) continue
      findings.push(...scanContent(buffer.toString("utf8"), file))
    } catch {
      // Файл исчез между листингом и чтением — коммит всё равно его не заберёт.
    }
  }
  return findings
}

/** Проверяет то, что попадёт в коммит: staged-изменения или worktree при `-a`/pathspec. */
export async function checkCommit(root: string, command: GitCommand): Promise<Finding[]> {
  const findings: Finding[] = []

  for (const message of command.messages) findings.push(...scanMessage(message))
  for (const file of command.messageFiles) findings.push(...scanMessageFile(root, file))

  const needsWorktree = command.all || command.pathspecs.length > 0 || command.mayStage === true
  let diff: string

  if (needsWorktree) {
    const args = ["diff", ...DIFF_FLAGS, "HEAD"]
    if (command.pathspecs.length > 0) args.push("--", ...command.pathspecs)
    try {
      diff = await runGit(root, args)
    } catch {
      // Первый коммит: HEAD ещё нет. В индексе уже лежит то, что уйдёт в коммит.
      const stagedArgs = ["diff", "--cached", ...DIFF_FLAGS]
      if (command.pathspecs.length > 0) stagedArgs.push("--", ...command.pathspecs)
      diff = await runGit(root, stagedArgs)
    }
    if (command.mayStage) findings.push(...(await scanUntracked(root)))
  } else {
    diff = await runGit(root, ["diff", "--cached", ...DIFF_FLAGS])
  }

  findings.push(...scanDiff(diff))
  return findings
}

function refspecParts(refspec: string): { source: string; destination: string } {
  const clean = refspec.replace(/^\+/, "")
  const separator = clean.indexOf(":")
  if (separator === -1) {
    return { source: clean, destination: clean }
  }
  return {
    source: clean.slice(0, separator),
    destination: clean.slice(separator + 1),
  }
}

function shortRef(ref: string): string {
  return ref.replace(/^refs\/heads\//, "").replace(/^refs\/tags\//, "")
}

/** Проверяет коммиты, которые уйдут в push, или всё дерево при первом push. */
export async function checkPush(root: string, command: GitCommand): Promise<Finding[]> {
  if (command.dryRun || command.delete) return []

  const findings: Finding[] = []
  const refspecs = command.refspecs.filter((refspec) => {
    const { source } = refspecParts(refspec)
    return source.length > 0
  })

  // Все refspec — удаления (`git push origin :old`): содержимое не отправляется.
  if (command.refspecs.length > 0 && refspecs.length === 0) return []

  let head = "HEAD"
  for (const refspec of refspecs) {
    const { source } = refspecParts(refspec)
    const resolved = await resolveCommit(root, source)
    if (resolved) {
      head = resolved
      break
    }
  }
  const headRef = await resolveCommit(root, head)
  if (!headRef) throw new GuardError(`не найден коммит ${head}`)

  const bases: string[] = []
  if (command.remote && refspecs.length > 0) {
    for (const refspec of refspecs) {
      const { destination } = refspecParts(refspec)
      if (!destination) continue
      bases.push(`${command.remote}/${shortRef(destination)}`)
    }
  } else {
    // Без явного refspec `git push` отправляет текущую ветку в её upstream.
    bases.push("@{push}", "@{upstream}")
  }

  let base: string | null = null
  for (const candidate of bases) {
    base = await resolveCommit(root, candidate)
    if (base) break
  }

  if (base) {
    const diff = await runGit(root, ["diff", ...DIFF_FLAGS, `${base}..${headRef}`])
    findings.push(...scanDiff(diff))

    try {
      const log = await runGit(root, [
        "log",
        "--format=%B%x00",
        "--max-count=500",
        `${base}..${headRef}`,
      ])
      for (const message of log.split("\u0000")) {
        if (message.trim()) findings.push(...scanMessage(message))
      }
    } catch {
      // Сообщения коммитов — дополнительная проверка; diff уже проверен.
    }
    return findings
  }

  // Нет upstream и remote-tracking ref (первый push): проверяем всё дерево,
  // которое уйдёт на remote.
  const diff = await runGit(root, ["diff", ...DIFF_FLAGS, EMPTY_TREE, headRef])
  findings.push(...scanDiff(diff))

  try {
    const log = await runGit(root, ["log", "--format=%B%x00", "--max-count=100", headRef])
    for (const message of log.split("\u0000")) {
      if (message.trim()) findings.push(...scanMessage(message))
    }
  } catch {
    // см. выше
  }

  return findings
}
