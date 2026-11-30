/**
 * Secret Guard — встроенный сканер секретов.
 *
 * Правила намеренно повторяют высоконадёжную часть gitleaks: известные форматы
 * токенов + generic-правило с проверкой энтропии. Сканер не печатает и не
 * возвращает найденные значения: только правило, файл и строку. Иначе сообщение
 * об ошибке само стало бы каналом утечки — оно уходит модели и в логи.
 */

export type Finding = {
  rule: string
  file: string
  line: number
}

type Rule = {
  id: string
  regex: RegExp
  /** Группа с секретом. По умолчанию 0 — всё совпадение. */
  group?: number
  minLength?: number
  /** Порог энтропии Шеннона для значений, которые иначе дают много ложных срабатываний. */
  minEntropy?: number
}

const ALLOW_MARKER = /secret-guard:allow|gitleaks:allow/i

const PLACEHOLDER = new RegExp(
  "^(?:" +
    [
      "x+",
      "\\*+",
      "\\.+",
      "-+",
      "_+",
      "test",
      "tests?",
      "example",
      "sample",
      "dummy",
      "fake",
      "changeme",
      "change[_-]?me",
      "password",
      "passwd",
      "secret",
      "token",
      "api[_-]?key",
      "apikey",
      "your[_-].*",
      ".*[_-]here",
      "replace[_-]?me",
      "insert[_-].*",
      "<.*>",
      "\\$\\{.*\\}",
      "\\{\\{.*\\}\\}",
      "%.*%",
      "null",
      "undefined",
      "true",
      "false",
      "none",
      "redacted",
      "masked",
      "todo",
    ].join("|") +
    ")$",
  "i",
)

const ENV_REFERENCE = /^(?:process\.env|import\.meta\.env|os\.environ|env\(|env:|<%)/

function shannon(value: string): number {
  const counts = new Map<string, number>()
  for (const char of value) counts.set(char, (counts.get(char) ?? 0) + 1)
  let entropy = 0
  for (const count of counts.values()) {
    const probability = count / value.length
    entropy -= probability * Math.log2(probability)
  }
  return entropy
}

/**
 * Отсекает заглушки, ссылки на переменные окружения и код, которые не являются
 * утёкшим секретом. Ошибка в сторону пропуска здесь дешевле, чем постоянные
 * блокировки легитимных коммитов: реальные токены отсеиваются плохо.
 */
function looksReal(value: string, rule: Rule): boolean {
  const normalized = value.replace(/[.,;]+$/, "")
  const minLength = rule.minLength ?? 8
  if (normalized.length < minLength) return false
  if (PLACEHOLDER.test(normalized)) return false
  if (ENV_REFERENCE.test(normalized)) return false
  if (new Set(normalized).size === 1) return false
  if (/[(){}[\]]/.test(normalized)) return false
  if (rule.minEntropy !== undefined && shannon(normalized) < rule.minEntropy) return false
  return true
}

// Строка собирается из частей, чтобы исходник самого сканера не совпадал
// с правилом private-key при коммите этого файла.
const PRIVATE_KEY_PATTERN = "-----BEGIN " + "(?:[A-Z0-9]+ )?" + "PRIVATE KEY" + "(?: BLOCK)?-----"

const RULES: Rule[] = [
  { id: "private-key", regex: new RegExp(`(${PRIVATE_KEY_PATTERN})`, "g"), group: 1 },
  {
    id: "aws-access-key-id",
    regex: /(?<![A-Z0-9])((?:AKIA|ASIA|ABIA|ACCA)[0-9A-Z]{16})(?![A-Z0-9])/g,
    group: 1,
  },
  {
    id: "aws-secret-access-key",
    regex: /aws_?secret_?access_?key["']?\s*[:=]\s*["']?([A-Za-z0-9/+=]{40})/gi,
    group: 1,
  },
  {
    id: "github-token",
    regex: /(?<![A-Za-z0-9_])((?:gh[pousr]_[A-Za-z0-9]{36,}|github_pat_[A-Za-z0-9_]{22,}))/g,
    group: 1,
  },
  { id: "gitlab-pat", regex: /(?<![A-Za-z0-9_-])(glpat-[0-9A-Za-z_-]{20,})/g, group: 1 },
  { id: "slack-token", regex: /(?<![A-Za-z0-9-])(xox[baprs]-[0-9A-Za-z-]{10,})/g, group: 1 },
  { id: "stripe-key", regex: /(?<![A-Za-z0-9_])((?:sk|rk)_live_[0-9A-Za-z]{20,})/g, group: 1 },
  { id: "stripe-webhook-secret", regex: /(?<![A-Za-z0-9_])(whsec_[A-Za-z0-9+/=]{20,})/g, group: 1 },
  {
    id: "openai-key",
    regex: /(?<![A-Za-z0-9_-])(sk-(?:proj|svcacct|admin)-[A-Za-z0-9_-]{20,})/g,
    group: 1,
  },
  {
    id: "openai-legacy-key",
    regex: /(?<![A-Za-z0-9_-])(sk-[A-Za-z0-9]{48})(?![A-Za-z0-9])/g,
    group: 1,
  },
  { id: "openrouter-key", regex: /(?<![A-Za-z0-9_-])(sk-or-v1-[a-f0-9]{64})/g, group: 1 },
  { id: "anthropic-key", regex: /(?<![A-Za-z0-9_-])(sk-ant-[A-Za-z0-9_-]{20,})/g, group: 1 },
  {
    id: "google-api-key",
    regex: /(?<![A-Za-z0-9_-])(AIza[0-9A-Za-z_-]{35})(?![A-Za-z0-9_-])/g,
    group: 1,
  },
  { id: "npm-token", regex: /(?<![A-Za-z0-9_])(npm_[A-Za-z0-9]{36})(?![A-Za-z0-9])/g, group: 1 },
  { id: "pypi-token", regex: /(?<![A-Za-z0-9_-])(pypi-[A-Za-z0-9_-]{50,})/g, group: 1 },
  {
    id: "sendgrid-key",
    regex: /(?<![A-Za-z0-9_])(SG\.[A-Za-z0-9_-]{22}\.[A-Za-z0-9_-]{43})/g,
    group: 1,
  },
  { id: "huggingface-token", regex: /(?<![A-Za-z0-9_])(hf_[A-Za-z0-9]{30,})/g, group: 1 },
  { id: "digitalocean-token", regex: /(?<![A-Za-z0-9_])(dop_v1_[a-f0-9]{64})/g, group: 1 },
  {
    id: "shopify-token",
    regex: /(?<![A-Za-z0-9_])(shp(?:at|ca|pa)_[a-fA-F0-9]{32})(?![a-fA-F0-9])/g,
    group: 1,
  },
  { id: "telegram-bot-token", regex: /(?<![0-9])(\d{8,10}:[A-Za-z0-9_-]{35})(?![A-Za-z0-9_-])/g, group: 1 },
  {
    id: "discord-token",
    regex: /(?<![A-Za-z0-9])([MN][A-Za-z\d]{23,}\.[\w-]{6}\.[\w-]{27,})/g,
    group: 1,
  },
  {
    id: "jwt",
    regex: /(?<![A-Za-z0-9_-])(eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,})/g,
    group: 1,
  },
  {
    id: "db-url-credentials",
    regex: /(?:postgres(?:ql)?|mysql|mariadb|mongodb(?:\+srv)?|redis|amqp|mssql):\/\/[^:\s/@]+:([^@\s/]+)@/gi,
    group: 1,
  },
  { id: "url-basic-auth", regex: /(?:https?|ftp):\/\/[^:\s/@]+:([^@\s/]+)@/gi, group: 1 },
  { id: "azure-storage-key", regex: /AccountKey\s*=\s*([A-Za-z0-9+/=]{40,})/gi, group: 1 },
  { id: "vault-token", regex: /(?<![A-Za-z0-9_])(hvs\.[A-Za-z0-9_-]{20,})/g, group: 1 },
  { id: "groq-key", regex: /(?<![A-Za-z0-9_])(gsk_[A-Za-z0-9]{40,})/g, group: 1 },
  { id: "perplexity-key", regex: /(?<![A-Za-z0-9_])(pplx-[A-Za-z0-9]{40,})/g, group: 1 },
  {
    id: "generic-secret",
    regex:
      /(?<![A-Za-z0-9])(?:password|passwd|pwd|secret|client[_-]?secret|api[_-]?key|apikey|access[_-]?key|auth[_-]?token|private[_-]?key)[A-Za-z0-9_]*\s*[:=]\s*["'`]?([^\s"'`,;]{10,})/gi,
    group: 1,
    minLength: 10,
    minEntropy: 3.5,
  },
]

/** Сканирует одну строку. Возвращает только идентификаторы правил, без значений. */
export function scanLine(text: string, file: string, line: number): Finding[] {
  if (ALLOW_MARKER.test(text)) return []

  const matches: { finding: Finding; value: string }[] = []
  for (const rule of RULES) {
    rule.regex.lastIndex = 0
    let match: RegExpExecArray | null
    while ((match = rule.regex.exec(text)) !== null) {
      if (match[0].length === 0) {
        rule.regex.lastIndex++
        continue
      }
      const value = match[rule.group ?? 0] ?? match[0]
      if (looksReal(value, rule)) {
        matches.push({ finding: { rule: rule.id, file, line }, value })
      }
    }
  }

  // Generic-правило не должно дублировать специфичное: `API_KEY=AKIA...`
  // даёт одно срабатывание aws-access-key-id, а не два разных.
  const specific = matches.filter((match) => match.finding.rule !== "generic-secret")
  const seen = new Set<string>()
  const result: Finding[] = []

  for (const match of matches) {
    if (match.finding.rule === "generic-secret") {
      const duplicated = specific.some(
        (candidate) =>
          candidate.value.includes(match.value) || match.value.includes(candidate.value),
      )
      if (duplicated) continue
    }
    if (seen.has(match.finding.rule)) continue
    seen.add(match.finding.rule)
    result.push(match.finding)
  }

  return result
}

/** Построчный скан готового текста (сообщения коммита, файлы). */
export function scanContent(text: string, file: string): Finding[] {
  const findings: Finding[] = []
  const lines = text.split(/\r?\n/)
  for (let index = 0; index < lines.length; index++) {
    const line = lines[index] ?? ""
    findings.push(...scanLine(line, file, index + 1))
  }
  return findings
}

/**
 * Скан unified diff. Учитываются только добавленные строки: удаляемый секрет
 * не должен блокировать коммит. Номера строк — в новой версии файла.
 */
export function scanDiff(diff: string): Finding[] {
  const findings: Finding[] = []
  let file = ""
  let line = 0
  let inHunk = false
  let oldRemaining = 0
  let newRemaining = 0

  for (const raw of diff.split(/\r?\n/)) {
    if (inHunk && oldRemaining <= 0 && newRemaining <= 0) inHunk = false

    if (!inHunk && raw.startsWith("+++ ")) {
      const path = raw.slice(4).trim()
      file = path === "/dev/null" ? "" : path.replace(/^b\//, "").replace(/^"|"$/g, "")
      continue
    }

    const hunk = /^@@ -\d+(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/.exec(raw)
    if (hunk) {
      oldRemaining = hunk[1] === undefined ? 1 : Number(hunk[1])
      line = Number(hunk[2])
      newRemaining = hunk[3] === undefined ? 1 : Number(hunk[3])
      inHunk = true
      continue
    }

    if (!inHunk) continue

    if (raw.startsWith("+")) {
      const text = raw.slice(1)
      if (file) findings.push(...scanLine(text, file, line))
      line++
      newRemaining--
      continue
    }

    if (raw.startsWith("-")) {
      oldRemaining--
      continue
    }

    if (raw.startsWith(" ")) {
      line++
      oldRemaining--
      newRemaining--
    }
  }

  return mergeFindings(findings)
}

/** Убирает повторы «одно правило на одной строке». */
export function mergeFindings(findings: Finding[]): Finding[] {
  const seen = new Set<string>()
  const result: Finding[] = []
  for (const finding of findings) {
    const key = `${finding.rule}\u0000${finding.file}\u0000${finding.line}`
    if (seen.has(key)) continue
    seen.add(key)
    result.push(finding)
  }
  return result
}

export function formatFindings(findings: Finding[], action: "commit" | "push"): string {
  const unique = mergeFindings(findings)
  const shown = unique.slice(0, 20)
  const title = action === "commit" ? "коммит заблокирован" : "push заблокирован"
  const more = unique.length > shown.length ? `\n  … и ещё ${unique.length - shown.length}` : ""
  const list = shown.map((finding) => `  ${finding.file}:${finding.line} — ${finding.rule}`).join("\n")

  return [
    `Secret Guard: ${title} — найдено совпадений: ${unique.length}.`,
    list + more,
    "Значения секретов намеренно не показываются, чтобы не повторить утечку.",
    "Уберите секрет из изменений (git restore --staged <файл>) и повторите.",
    "Если это ложное срабатывание — добавьте в строку комментарий secret-guard:allow.",
  ].join("\n")
}
