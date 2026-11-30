import { describe, expect, test } from "bun:test"
import { readFileSync } from "node:fs"
import { join } from "node:path"
import {
  formatFindings,
  mergeFindings,
  scanContent,
  scanDiff,
  scanLine,
} from "../.opencode/plugins/secret-guard/scanner"

const AWS_KEY = "AKIA" + "QWERTYUIOPASDFGH"
const GITHUB_TOKEN = "ghp" + "_" + "a".repeat(36)
const OPENAI_KEY = "sk-" + "proj-" + "b".repeat(24)
const STRIPE_KEY = "sk_" + "live_" + "c".repeat(24)
const GOOGLE_KEY = "AIza" + "d".repeat(35)
const PRIVATE_KEY = "-----BEGIN " + "RSA PRIVATE KEY-----"
const JWT = "eyJ" + "e".repeat(20) + "." + "f".repeat(20) + "." + "g".repeat(20)
const GENERIC_PASSWORD = ["Zx9Qm2", "Lp7Rt4", "Vb8N"].join("")

describe("scanLine", () => {
  test("находит известные форматы токенов", () => {
    expect(scanLine(`const key = "${AWS_KEY}"`, "a.ts", 1)[0]?.rule).toBe("aws-access-key-id")
    expect(scanLine(`token: ${GITHUB_TOKEN}`, "a.ts", 1)[0]?.rule).toBe("github-token")
    expect(scanLine(`OPENAI=${OPENAI_KEY}`, "a.ts", 1)[0]?.rule).toBe("openai-key")
    expect(scanLine(`stripe = "${STRIPE_KEY}"`, "a.ts", 1)[0]?.rule).toBe("stripe-key")
    expect(scanLine(`google: ${GOOGLE_KEY}`, "a.ts", 1)[0]?.rule).toBe("google-api-key")
    expect(scanLine(`jwt=${JWT}`, "a.ts", 1)[0]?.rule).toBe("jwt")
  })

  test("находит приватный ключ, не печатая его", () => {
    const findings = scanLine(PRIVATE_KEY, "id_rsa", 1)
    expect(findings[0]?.rule).toBe("private-key")
    expect(JSON.stringify(findings)).not.toContain("PRIVATE")
  })

  test("находит пароль в generic-правиле", () => {
    expect(scanLine(`DB_PASSWORD=${GENERIC_PASSWORD}`, ".env", 3)[0]?.rule).toBe("generic-secret")
  })

  test("не считает секретом заглушки и ссылки на env", () => {
    const lines = [
      "API_KEY=your-key-here",
      "password: changeme",
      "token = process.env.API_TOKEN",
      "secret: '{{ vault_secret }}'",
      'clientSecret: "${CLIENT_SECRET}"',
      "apiKey = null",
      "password: '********'",
    ]
    for (const line of lines) {
      expect(scanLine(line, ".env.example", 1)).toEqual([])
    }
  })

  test("пропускает строку с маркером allow", () => {
    expect(scanLine(`const key = "${AWS_KEY}" // secret-guard:allow`, "a.ts", 1)).toEqual([])
  })

  test("не находит секрет в обычном коде", () => {
    expect(scanLine("const token = await getToken()", "a.ts", 1)).toEqual([])
    expect(scanLine("password.length > 8", "a.ts", 1)).toEqual([])
    expect(scanLine("secret-guard:allow", "README.md", 1)).toEqual([])
  })
})

describe("scanDiff", () => {
  test("сканирует только добавленные строки и считает номера", () => {
    const diff = [
      "diff --git a/app.ts b/app.ts",
      "--- a/app.ts",
      "+++ b/app.ts",
      "@@ -1,3 +1,4 @@",
      " const a = 1",
      " const b = 2",
      `+const key = "${AWS_KEY}"`,
      " const c = 3",
    ].join("\n")

    const findings = scanDiff(diff)
    expect(findings).toHaveLength(1)
    expect(findings[0]).toEqual({ rule: "aws-access-key-id", file: "app.ts", line: 3 })
  })

  test("не блокирует удаление секрета", () => {
    const diff = [
      "diff --git a/.env b/.env",
      "--- a/.env",
      "+++ b/.env",
      "@@ -1,2 +1,1 @@",
      `-API_KEY=${AWS_KEY}`,
      " SAFE=1",
    ].join("\n")

    expect(scanDiff(diff)).toEqual([])
  })

  test("разбирает несколько файлов и hunk-заголовков", () => {
    const diff = [
      "diff --git a/a.ts b/a.ts",
      "--- a/a.ts",
      "+++ b/a.ts",
      "@@ -10,0 +11,2 @@",
      "+const x = 1",
      `+const key = "${GITHUB_TOKEN}"`,
      "diff --git a/b.ts b/b.ts",
      "--- a/b.ts",
      "+++ b/b.ts",
      "@@ -1,0 +1,1 @@",
      `+const stripe = "${STRIPE_KEY}"`,
    ].join("\n")

    const findings = scanDiff(diff)
    expect(findings).toEqual([
      { rule: "github-token", file: "a.ts", line: 12 },
      { rule: "stripe-key", file: "b.ts", line: 1 },
    ])
  })

  test("не сканирует строки вне hunk", () => {
    const diff = ["+++ b/a.ts", `+const key = "${AWS_KEY}"`].join("\n")
    expect(scanDiff(diff)).toEqual([])
  })

  test("строка содержимого, начинающаяся с ++, не путается с заголовком файла", () => {
    const diff = ["+++ b/a.ts", "@@ -0,0 +1,1 @@", `+++ ${AWS_KEY}`].join("\n")
    expect(scanDiff(diff)).toEqual([{ rule: "aws-access-key-id", file: "a.ts", line: 1 }])
  })
})

describe("scanContent", () => {
  test("сканирует многострочный текст", () => {
    const findings = scanContent(`первая строка\nAPI_KEY=${AWS_KEY}\n`, "message")
    expect(findings).toEqual([{ rule: "aws-access-key-id", file: "message", line: 2 }])
  })

  test("исходник сканера не содержит собственных срабатываний", () => {
    const source = readFileSync(
      join(import.meta.dir, "..", ".opencode", "plugins", "secret-guard", "scanner.ts"),
      "utf8",
    )
    expect(scanContent(source, "scanner.ts")).toEqual([])
  })
})

describe("formatFindings", () => {
  test("не повторяет значения секретов в сообщении", () => {
    const findings = scanLine(`const key = "${AWS_KEY}"`, "app.ts", 7)
    const message = formatFindings(findings, "commit")
    expect(message).toContain("app.ts:7")
    expect(message).toContain("aws-access-key-id")
    expect(message).not.toContain(AWS_KEY)
  })

  test("ограничивает список и сообщает об остатке", () => {
    const findings = Array.from({ length: 25 }, (_, index) => ({
      rule: "github-token",
      file: `file-${index}.ts`,
      line: index + 1,
    }))
    const message = formatFindings(findings, "push")
    expect(message).toContain("найдено совпадений: 25")
    expect(message).toContain("… и ещё 5")
  })

  test("дедуплицирует одно правило на одной строке", () => {
    const finding = { rule: "jwt", file: "a.ts", line: 1 }
    expect(mergeFindings([finding, finding])).toEqual([finding])
  })
})
