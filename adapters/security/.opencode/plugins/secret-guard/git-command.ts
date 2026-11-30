/**
 * Разбор командной строки агента: находит только `git commit` и `git push`.
 *
 * Это не полноценный shell-парсер. Задача уже: не пропустить коммит, даже если
 * он записан с `cd`, `&&`, `sudo`, env-переменными или через обёртку
 * `bash -c`/`pwsh -Command`. Ложное срабатывание стоит одного лишнего скана,
 * пропуск коммита — утёкшего токена.
 */

export type GitCommand = {
  subcommand: "commit" | "push"
  /** Значение `git -C <dir>`, если задано. */
  dir?: string
  all: boolean
  amend: boolean
  dryRun: boolean
  /** `git push --delete`/`-d`: удаление не отправляет содержимое. */
  delete?: boolean
  /** В команде есть `git add`: индекс изменится уже после проверки, поэтому
   *  проверять нужно рабочее дерево и untracked-файлы, а не staged diff. */
  mayStage?: boolean
  /** Тексты `-m/--message` — их тоже проверяем: секрет в сообщении тоже утечка. */
  messages: string[]
  /** Файлы `-F/--file` с сообщением коммита. */
  messageFiles: string[]
  pathspecs: string[]
  remote?: string
  refspecs: string[]
}

type Token = {
  value: string
  quoted: boolean
  operator: boolean
}

const COMMAND_PREFIXES = new Set(["sudo", "env", "command", "time", "nohup", "exec", "nice"])
const SHELL_WRAPPER = /\b(?:bash|sh|zsh|dash|pwsh|powershell|cmd)(?:\.exe)?\s+(?:-lc|-c|-Command|\/c)\b/i
const RAW_GIT = /\bgit(?:\.exe)?\s+(?:-C\s+(?:"[^"]+"|'[^']+'|\S+)\s+)?(commit|push)\b/i

function tokenize(input: string): Token[] {
  const tokens: Token[] = []
  let index = 0

  const pushWord = (value: string, quoted = false) => {
    tokens.push({ value, quoted, operator: false })
  }
  const pushOperator = (value: string) => {
    tokens.push({ value, quoted: false, operator: true })
  }

  // Слово может склеиваться из кавычек и обычного текста:
  // `--message="fix: x"` — один токен, а не два.
  const readWord = (start: number): { value: string; next: number } => {
    let position = start
    let value = ""
    while (position < input.length) {
      const current = input[position]!
      if (/\s/.test(current) || current === ";" || current === "|" || current === "&") break
      if (current === '"' || current === "'") {
        const quote = current
        position++
        while (position < input.length) {
          const inside = input[position]!
          if (inside === quote) {
            position++
            break
          }
          if (quote === '"' && inside === "\\" && position + 1 < input.length) {
            value += input[position + 1]
            position += 2
            continue
          }
          value += inside
          position++
        }
        continue
      }
      value += current
      position++
    }
    return { value, next: position }
  }

  while (index < input.length) {
    const char = input[index]!

    if (char === " " || char === "\t" || char === "\r") {
      index++
      continue
    }
    if (char === "\n") {
      pushOperator("\n")
      index++
      continue
    }
    if (char === "&" && input[index + 1] === "&") {
      pushOperator("&&")
      index += 2
      continue
    }
    if (char === "|" && input[index + 1] === "|") {
      pushOperator("||")
      index += 2
      continue
    }
    if (char === ";" || char === "|" || char === "&") {
      pushOperator(char)
      index++
      continue
    }
    if (char === "#") {
      while (index < input.length && input[index] !== "\n") index++
      continue
    }

    // PowerShell-перенос строки: одиночный обратный апостроф в конце строки.
    if (char === "`" && (input[index + 1] === "\n" || input[index + 1] === "\r")) {
      while (index < input.length && input[index] !== "\n") index++
      continue
    }

    const word = readWord(index)
    pushWord(word.value)
    index = word.next
  }

  return tokens
}

function isGit(value: string): boolean {
  const base = value.replace(/\\/g, "/").split("/").pop() ?? value
  return base.toLowerCase() === "git" || base.toLowerCase() === "git.exe"
}

function nextValue(tokens: Token[], index: number): { value?: string; next: number } {
  const token = tokens[index + 1]
  if (!token || token.operator) return { next: index + 1 }
  return { value: token.value, next: index + 2 }
}

function splitLongOption(value: string): { name: string; inline?: string } {
  const equals = value.indexOf("=")
  if (equals === -1) return { name: value }
  return { name: value.slice(0, equals), inline: value.slice(equals + 1) }
}

function skipToOperator(tokens: Token[], start: number): number {
  let index = start
  while (index < tokens.length && !tokens[index]!.operator) index++
  return index
}

function emptyCommand(subcommand: "commit" | "push", dir?: string): GitCommand {
  return {
    subcommand,
    dir,
    all: false,
    amend: false,
    dryRun: false,
    messages: [],
    messageFiles: [],
    pathspecs: [],
    refspecs: [],
  }
}

function parseCommit(tokens: Token[], start: number, dir?: string): GitCommand {
  const command = emptyCommand("commit", dir)
  let index = start
  let afterSeparator = false

  while (index < tokens.length && !tokens[index]!.operator) {
    const token = tokens[index]!
    const value = token.value

    if (afterSeparator) {
      command.pathspecs.push(value)
      index++
      continue
    }
    if (value === "--") {
      afterSeparator = true
      index++
      continue
    }

    if (value.startsWith("--")) {
      const { name, inline } = splitLongOption(value)
      if (name === "--all") command.all = true
      else if (name === "--amend") command.amend = true
      else if (name === "--dry-run") command.dryRun = true
      else if (name === "--message") {
        if (inline !== undefined) command.messages.push(inline)
        else {
          const taken = nextValue(tokens, index)
          if (taken.value !== undefined) command.messages.push(taken.value)
          index = taken.next
          continue
        }
      } else if (name === "--file") {
        if (inline !== undefined) command.messageFiles.push(inline)
        else {
          const taken = nextValue(tokens, index)
          if (taken.value !== undefined) command.messageFiles.push(taken.value)
          index = taken.next
          continue
        }
      } else if (
        name === "--author" ||
        name === "--date" ||
        name === "--cleanup" ||
        name === "--template" ||
        name === "--fixup" ||
        name === "--squash" ||
        name === "--trailer" ||
        name === "--pathspec-from-file"
      ) {
        const taken = nextValue(tokens, index)
        index = taken.next
        continue
      }
      index++
      continue
    }

    if (/^-[^-]/.test(value)) {
      let offset = 1
      let nextIndex = -1
      while (offset < value.length) {
        const flag = value[offset]!
        if (flag === "a") {
          command.all = true
          offset++
          continue
        }
        if (flag === "m" || flag === "F") {
          const rest = value.slice(offset + 1)
          if (rest) {
            if (flag === "m") command.messages.push(rest)
            else command.messageFiles.push(rest)
            offset = value.length
            continue
          }
          const taken = nextValue(tokens, index)
          if (taken.value !== undefined) {
            if (flag === "m") command.messages.push(taken.value)
            else command.messageFiles.push(taken.value)
          }
          nextIndex = taken.next
          offset = value.length
          continue
        }
        if (flag === "C" || flag === "c") {
          // -C/-c <commit>: переиспользование старого сообщения, новых данных нет.
          const rest = value.slice(offset + 1)
          if (!rest) nextIndex = nextValue(tokens, index).next
          offset = value.length
          continue
        }
        offset++
      }
      index = nextIndex >= 0 ? nextIndex : index + 1
      continue
    }

    command.pathspecs.push(value)
    index++
  }

  return command
}

function parsePush(tokens: Token[], start: number, dir?: string): GitCommand {
  const command = emptyCommand("push", dir)
  const positionals: string[] = []
  let index = start

  while (index < tokens.length && !tokens[index]!.operator) {
    const token = tokens[index]!
    const value = token.value

    if (value.startsWith("--")) {
      const { name, inline } = splitLongOption(value)
      if (name === "--dry-run") command.dryRun = true
      else if (name === "--delete") command.delete = true
      else if (
        name === "--repo" ||
        name === "--receive-pack" ||
        name === "--exec" ||
        name === "--push-option"
      ) {
        if (inline === undefined) {
          const taken = nextValue(tokens, index)
          index = taken.next
          continue
        }
      }
      index++
      continue
    }

    if (/^-[^-]/.test(value)) {
      let next = index + 1
      for (const flag of value.slice(1)) {
        if (flag === "n") command.dryRun = true
        if (flag === "d") command.delete = true
        if (flag === "o") {
          const taken = nextValue(tokens, index)
          next = taken.next
          break
        }
      }
      index = next
      continue
    }

    positionals.push(value)
    index++
  }

  if (positionals.length > 0) command.remote = positionals[0]
  command.refspecs = positionals.slice(1)
  return command
}

function parseGitArgs(tokens: Token[], start: number): { command: GitCommand; next: number } | null {
  let index = start
  let dir: string | undefined

  while (index < tokens.length && !tokens[index]!.operator) {
    const token = tokens[index]!
    const value = token.value

    if (value === "-C" || value === "--git-dir" || value === "--work-tree" || value === "-c") {
      const taken = nextValue(tokens, index)
      if (value === "-C" && taken.value !== undefined) dir = taken.value
      index = taken.next
      continue
    }
    if (value.startsWith("--git-dir=") || value.startsWith("--work-tree=")) {
      index++
      continue
    }
    if (value.startsWith("-C") && value.length > 2) {
      dir = value.slice(2)
      index++
      continue
    }
    if (value.startsWith("-c") && value.length > 2) {
      index++
      continue
    }
    if (value.startsWith("-")) {
      index++
      continue
    }

    const subcommand = value.toLowerCase()
    if (subcommand === "commit") {
      return { command: parseCommit(tokens, index + 1, dir), next: skipToOperator(tokens, index + 1) }
    }
    if (subcommand === "push") {
      return { command: parsePush(tokens, index + 1, dir), next: skipToOperator(tokens, index + 1) }
    }
    return null
  }

  return null
}

function isEnvironmentAssignment(value: string): boolean {
  return /^[A-Za-z_][A-Za-z0-9_]*=/.test(value)
}

/**
 * Есть ли в команде `git add`. Пересечение с `git commit` означает, что индекс
 * изменится после нашей проверки; такие команды сканируются по рабочему дереву.
 * Проверка намеренно грубая: лишний скан безопаснее пропущенного `git add -A`.
 */
export function stagesFiles(command: string): boolean {
  return /\bgit(?:\.exe)?\b[^\n;&|]*\b(?:add|stage)\b/i.test(command)
}

/**
 * Возвращает все `git commit`/`git push` из команды. Пустой массив — команда
 * не относится к коммиту, проверять нечего.
 */
export function parseGitCommands(command: string): GitCommand[] {
  const tokens = tokenize(command)
  const parsed: GitCommand[] = []
  let expectCommand = true
  let index = 0

  while (index < tokens.length) {
    const token = tokens[index]!

    if (token.operator) {
      expectCommand = true
      index++
      continue
    }
    if (!expectCommand) {
      index++
      continue
    }
    if (isEnvironmentAssignment(token.value) || COMMAND_PREFIXES.has(token.value)) {
      index++
      continue
    }

    if (isGit(token.value)) {
      const result = parseGitArgs(tokens, index + 1)
      if (result) {
        parsed.push(result.command)
        index = result.next
      } else {
        index++
      }
      expectCommand = false
      continue
    }

    expectCommand = false
    index++
  }

  if (parsed.length > 0) {
    const stages = stagesFiles(command)
    for (const item of parsed) {
      if (item.subcommand === "commit") item.mayStage = stages
    }
    return parsed
  }

  // Закрываем обёртки, которые токенизатор не раскрывает: `bash -c "git commit"`,
  // `pwsh -Command "git commit"`, `cmd /c "git commit"`.
  if (SHELL_WRAPPER.test(command)) {
    const raw = RAW_GIT.exec(command)
    if (raw) {
      const subcommand = raw[1]!.toLowerCase() === "commit" ? "commit" : "push"
      const fallback = emptyCommand(subcommand)
      if (subcommand === "commit") fallback.mayStage = stagesFiles(command)
      return [fallback]
    }
  }

  return []
}
