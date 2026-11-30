import { describe, expect, test } from "bun:test"
import { parseGitCommands, stagesFiles } from "../.opencode/plugins/secret-guard/git-command"

function parse(command: string) {
  return parseGitCommands(command)
}

describe("parseGitCommands: commit", () => {
  test("простой коммит с сообщением", () => {
    const [command] = parse('git commit -m "fix: typo"')
    expect(command?.subcommand).toBe("commit")
    expect(command?.messages).toEqual(["fix: typo"])
  })

  test("коммит в цепочке команд", () => {
    const parsed = parse("cd repo && git add -A && git commit -am 'feat: add'")
    expect(parsed).toHaveLength(1)
    expect(parsed[0]?.subcommand).toBe("commit")
    expect(parsed[0]?.all).toBe(true)
    expect(parsed[0]?.messages).toEqual(["feat: add"])
  })

  test("git -C задаёт каталог", () => {
    const [command] = parse("git -C ./nested commit --amend --no-edit")
    expect(command?.dir).toBe("./nested")
    expect(command?.amend).toBe(true)
  })

  test("глобальные опции git не мешают", () => {
    expect(parse("git --no-pager -c core.pager=cat commit -m x")[0]?.subcommand).toBe("commit")
    expect(parse("git --git-dir=.git --work-tree=. commit -m x")[0]?.subcommand).toBe("commit")
  })

  test("sudo и env-переменные не мешают", () => {
    expect(parse("FOO=bar sudo GIT_AUTHOR_NAME=x git commit -m x")[0]?.subcommand).toBe("commit")
  })

  test("--message= и -F", () => {
    const [inline] = parse('git commit --message="fix: x"')
    expect(inline?.messages).toEqual(["fix: x"])

    const [file] = parse("git commit -F .git/COMMIT_MSG")
    expect(file?.messageFiles).toEqual([".git/COMMIT_MSG"])
  })

  test("pathspec после --", () => {
    const [command] = parse('git commit -m "x" -- src/a.ts src/b.ts')
    expect(command?.pathspecs).toEqual(["src/a.ts", "src/b.ts"])
  })

  test("--dry-run распознаётся", () => {
    expect(parse("git commit --dry-run")[0]?.dryRun).toBe(true)
  })

  test("несколько коммитов в одной строке", () => {
    const parsed = parse("git commit -m one && git commit -m two")
    expect(parsed.map((command) => command.messages[0])).toEqual(["one", "two"])
  })

  test("сообщение с разделителями не рвётся", () => {
    const [command] = parse('git commit -m "fix: a; git push"')
    expect(command?.messages).toEqual(["fix: a; git push"])
    expect(parse('git commit -m "fix: a; git push"')).toHaveLength(1)
  })

  test("PowerShell-перенос строки", () => {
    const parsed = parse("cd repo`\ngit commit -m x")
    expect(parsed[0]?.subcommand).toBe("commit")
  })
})

describe("parseGitCommands: push", () => {
  test("remote и refspec", () => {
    const [command] = parse("git push -u origin main")
    expect(command?.subcommand).toBe("push")
    expect(command?.remote).toBe("origin")
    expect(command?.refspecs).toEqual(["main"])
  })

  test("origin main:main", () => {
    const [command] = parse("git push origin main:main")
    expect(command?.refspecs).toEqual(["main:main"])
  })

  test("--dry-run", () => {
    expect(parse("git push --dry-run")[0]?.dryRun).toBe(true)
    expect(parse("git push -n")[0]?.dryRun).toBe(true)
  })

  test("удаление ветки", () => {
    const [command] = parse("git push origin :old-branch")
    expect(command?.refspecs).toEqual([":old-branch"])
  })

  test("--delete и -d", () => {
    expect(parse("git push --delete origin old")[0]?.delete).toBe(true)
    expect(parse("git push -d origin old")[0]?.delete).toBe(true)
  })
})

describe("parseGitCommands: ложные срабатывания", () => {
  test("упоминание в echo не считается командой", () => {
    expect(parse('echo "git commit -m x"')).toEqual([])
  })

  test("git log с текстом в аргументе не считается коммитом", () => {
    expect(parse('git log --grep "git commit"')).toEqual([])
  })

  test("обычная команда", () => {
    expect(parse("npm test -- --watch=false")).toEqual([])
  })
})

describe("parseGitCommands: обёртки", () => {
  test("bash -c", () => {
    const [command] = parse(`bash -lc 'git commit -m "x"'`)
    expect(command?.subcommand).toBe("commit")
  })

  test("pwsh -Command", () => {
    expect(parse('pwsh -Command "git commit -m x"')[0]?.subcommand).toBe("commit")
  })

  test("cmd /c", () => {
    expect(parse('cmd /c "git push origin main"')[0]?.subcommand).toBe("push")
  })
})

describe("stagesFiles", () => {
  test("git add перед коммитом", () => {
    expect(stagesFiles("git add -A && git commit -m x")).toBe(true)
    expect(stagesFiles("git -C repo add . && git commit -m x")).toBe(true)
    expect(stagesFiles("git --no-pager add -A && git commit -m x")).toBe(true)
    expect(parse("git add -A && git commit -m x")[0]?.mayStage).toBe(true)
  })

  test("обычный коммит не считается git add", () => {
    expect(stagesFiles('git commit -m "fix"')).toBe(false)
    expect(parse('git commit -m "fix"')[0]?.mayStage).toBe(false)
  })
})
