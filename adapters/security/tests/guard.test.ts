import { afterEach, describe, expect, setDefaultTimeout, test } from "bun:test"
import { execFileSync } from "node:child_process"
import { appendFileSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { checkCommit, checkPush } from "../.opencode/plugins/secret-guard/guard"
import { parseGitCommands } from "../.opencode/plugins/secret-guard/git-command"

const AWS_KEY = "AKIA" + "QWERTYUIOPASDFGH"
const temporaryDirectories: string[] = []

// git init + push на Windows с антивирусом бывают медленнее дефолтных 5 секунд.
setDefaultTimeout(20_000)

function git(root: string, ...args: string[]): string {
  return execFileSync("git", ["-C", root, ...args], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] })
}

function newRepo(): string {
  const root = mkdtempSync(join(tmpdir(), "secret-guard-"))
  temporaryDirectories.push(root)
  git(root, "init", "-q")
  git(root, "config", "user.email", "secret-guard@example.invalid")
  git(root, "config", "user.name", "Secret Guard Test")
  return root
}

function commit(root: string, message: string): void {
  git(root, "commit", "-q", "-m", message)
}

function parsed(command: string) {
  const [result] = parseGitCommands(command)
  if (!result) throw new Error(`command was not parsed: ${command}`)
  return result
}

afterEach(() => {
  for (const directory of temporaryDirectories.splice(0)) {
    rmSync(directory, { recursive: true, force: true })
  }
})

describe("checkCommit", () => {
  test("находит секрет в staged-изменениях", async () => {
    const root = newRepo()
    writeFileSync(join(root, "app.ts"), "const a = 1\n")
    git(root, "add", ".")
    commit(root, "init")

    appendFileSync(join(root, "app.ts"), `const key = "${AWS_KEY}"\n`)
    git(root, "add", "app.ts")

    const findings = await checkCommit(root, parsed('git commit -m "feat: key"'))
    expect(findings).toEqual([{ rule: "aws-access-key-id", file: "app.ts", line: 2 }])
  })

  test("чистые изменения не блокируются", async () => {
    const root = newRepo()
    writeFileSync(join(root, "app.ts"), "const a = 1\n")
    git(root, "add", ".")
    commit(root, "init")

    appendFileSync(join(root, "app.ts"), "const b = 2\n")
    git(root, "add", "app.ts")

    expect(await checkCommit(root, parsed('git commit -m "feat: b"'))).toEqual([])
  })

  test("git commit -a видит незастейдженные изменения", async () => {
    const root = newRepo()
    writeFileSync(join(root, "app.ts"), "const a = 1\n")
    git(root, "add", ".")
    commit(root, "init")

    appendFileSync(join(root, "app.ts"), `const key = "${AWS_KEY}"\n`)

    const findings = await checkCommit(root, parsed('git commit -am "feat: key"'))
    expect(findings.some((finding) => finding.rule === "aws-access-key-id")).toBe(true)
  })

  test("секрет в сообщении коммита тоже блокируется", async () => {
    const root = newRepo()
    writeFileSync(join(root, "app.ts"), "const a = 1\n")
    git(root, "add", ".")
    commit(root, "init")

    const findings = await checkCommit(root, parsed(`git commit -m "debug ${AWS_KEY}"`))
    expect(findings).toEqual([{ rule: "aws-access-key-id", file: "(commit message)", line: 1 }])
  })

  test("удаление секрета не блокирует коммит", async () => {
    const root = newRepo()
    writeFileSync(join(root, ".env"), `API_KEY=${AWS_KEY}\n`)
    git(root, "add", ".")
    commit(root, "init")

    git(root, "rm", "-q", ".env")

    expect(await checkCommit(root, parsed('git commit -m "chore: remove env"'))).toEqual([])
  })

  test("git add и git commit одной командой ловят untracked-секрет", async () => {
    const root = newRepo()
    writeFileSync(join(root, "leak.ts"), `const key = "${AWS_KEY}"\n`)

    const command = parsed('git add leak.ts && git commit -m "feat: leak"')
    expect(command.mayStage).toBe(true)

    const findings = await checkCommit(root, command)
    expect(findings).toEqual([{ rule: "aws-access-key-id", file: "leak.ts", line: 1 }])
  })

  test("git add и git commit одной командой не блокируют чистый файл", async () => {
    const root = newRepo()
    writeFileSync(join(root, "app.ts"), "const a = 1\n")

    const findings = await checkCommit(root, parsed('git add app.ts && git commit -m "feat: app"'))
    expect(findings).toEqual([])
  })
})

describe("checkPush", () => {
  test("первый push без upstream проверяет всё дерево", async () => {
    const root = newRepo()
    writeFileSync(join(root, "app.ts"), "const a = 1\n")
    git(root, "add", ".")
    commit(root, "init")

    appendFileSync(join(root, "app.ts"), `const key = "${AWS_KEY}"\n`)
    git(root, "add", "app.ts")
    commit(root, "feat: key")

    const findings = await checkPush(root, parsed("git push origin main"))
    expect(findings.some((finding) => finding.rule === "aws-access-key-id")).toBe(true)
  })

  test("push с upstream проверяет только новые коммиты", async () => {
    const remote = mkdtempSync(join(tmpdir(), "secret-guard-remote-"))
    temporaryDirectories.push(remote)
    execFileSync("git", ["init", "-q", "--bare", remote], { stdio: ["ignore", "pipe", "pipe"] })

    const root = newRepo()
    writeFileSync(join(root, "app.ts"), "const a = 1\n")
    git(root, "add", ".")
    commit(root, "init")

    const branch = git(root, "rev-parse", "--abbrev-ref", "HEAD").trim()
    git(root, "remote", "add", "origin", remote)
    git(root, "push", "-q", "-u", "origin", branch)

    appendFileSync(join(root, "app.ts"), `const key = "${AWS_KEY}"\n`)
    git(root, "add", "app.ts")
    commit(root, "feat: key")

    const findings = await checkPush(root, parsed("git push"))
    expect(findings).toEqual([{ rule: "aws-access-key-id", file: "app.ts", line: 2 }])
  })

  test("push без новых коммитов не блокируется", async () => {
    const remote = mkdtempSync(join(tmpdir(), "secret-guard-remote-"))
    temporaryDirectories.push(remote)
    execFileSync("git", ["init", "-q", "--bare", remote], { stdio: ["ignore", "pipe", "pipe"] })

    const root = newRepo()
    writeFileSync(join(root, "app.ts"), "const a = 1\n")
    git(root, "add", ".")
    commit(root, "init")

    const branch = git(root, "rev-parse", "--abbrev-ref", "HEAD").trim()
    git(root, "remote", "add", "origin", remote)
    git(root, "push", "-q", "-u", "origin", branch)

    expect(await checkPush(root, parsed("git push"))).toEqual([])
  })

  test("--dry-run ничего не сканирует", async () => {
    const root = newRepo()
    writeFileSync(join(root, "app.ts"), `const key = "${AWS_KEY}"\n`)
    git(root, "add", ".")
    commit(root, "init")

    expect(await checkPush(root, parsed("git push --dry-run"))).toEqual([])
  })

  test("удаление ветки не сканируется", async () => {
    const root = newRepo()
    writeFileSync(join(root, "app.ts"), `const key = "${AWS_KEY}"\n`)
    git(root, "add", ".")
    commit(root, "init")

    expect(await checkPush(root, parsed("git push origin :old-branch"))).toEqual([])
    expect(await checkPush(root, parsed("git push --delete origin old-branch"))).toEqual([])
  })

  test("push новой ветки проверяет её дерево", async () => {
    const remote = mkdtempSync(join(tmpdir(), "secret-guard-remote-"))
    temporaryDirectories.push(remote)
    execFileSync("git", ["init", "-q", "--bare", remote], { stdio: ["ignore", "pipe", "pipe"] })

    const root = newRepo()
    writeFileSync(join(root, "app.ts"), "const a = 1\n")
    git(root, "add", ".")
    commit(root, "init")

    const branch = git(root, "rev-parse", "--abbrev-ref", "HEAD").trim()
    git(root, "remote", "add", "origin", remote)
    git(root, "push", "-q", "-u", "origin", branch)

    git(root, "checkout", "-q", "-b", "feature")
    appendFileSync(join(root, "app.ts"), `const key = "${AWS_KEY}"\n`)
    git(root, "add", "app.ts")
    commit(root, "feat: key")

    const findings = await checkPush(root, parsed("git push origin feature"))
    expect(findings).toEqual([{ rule: "aws-access-key-id", file: "app.ts", line: 2 }])
  })
})
