# 05. Переносимость: Claude Code → OpenCode / Codex / Kilo Code

Один контракт, разные оболочки. Ниже — что переносится **без изменений**, что
приходится переписывать под формат harness, а что не имеет эквивалента.

Проверено на локальных версиях: Claude Code 2.1.332, OpenCode 2.4.3,
Codex CLI 0.155.0, Kilo Code 7.8.40 (OpenCode-based).

## 1. Что является переносимым ядром

| Артефакт | Почему переносим | Где живёт |
|---|---|---|
| `AGENTS.md` | Обычный Markdown, читается всеми | Корень проекта |
| `.agents/skills/<name>/SKILL.md` | Markdown + YAML frontmatter | Корень проекта |
| `.agents/shared/checks.md` | Команды проверок | Корень проекта |
| `adapters/shared/agent-contract.md` | Правила поведения | Копируется/ссылается |
| `docs/adr/`, `MEMORY.md`, `CONTEXT.md` | Документы, не формат harness | Корень проекта |

Всё остальное — **адаптер**: имя файла, схема permissions, hooks, MCP, способ
подключения модели.

## 2. Матрица возможностей

| Возможность | Claude Code | OpenCode 2.4.3 | Codex CLI 0.155 | Kilo Code 7.8.40 |
|---|---|---|---|---|
| Инструкции проекта | `CLAUDE.md` + `@AGENTS.md` | `AGENTS.md` | `AGENTS.md` (иерархия) | `AGENTS.md`, `.kilocode/rules/` |
| Глобальные инструкции | `~/.claude/CLAUDE.md` | `~/.config/opencode/AGENTS.md` | `~/.codex/AGENTS.md` | `~/.config/kilo/AGENTS.md` + `instructions` |
| Скиллы | `.claude/skills/`, `~/.claude/skills/`, plugins | `.agents/skills/`, `.opencode/skills/` | через `AGENTS.md`/plugins | `skills.paths` (`.agents/skills`) |
| Permissions | `allow`/`ask`/`deny` | `policies` + `agents.*.permissions` | `approval_policy` + `sandbox_mode` | `permission` map |
| Hooks | `SessionStart`, `PreToolUse`, `PostToolUse`, `Stop` | plugins/events | plugin hooks | plugins/events |
| MCP | `.mcp.json`, `claude mcp add` | `mcp.servers` | `[mcp_servers.*]` | `mcp` (flat) |
| Субагенты | `.claude/agents/*.md` | `agents` | `codex agents`/plugins | `agent` |
| История сессий | JSONL | локальная БД/CLI | `~/.codex/sessions` | локальная БД/CLI |
| Compaction | `/compact`, авто | порог/ручное | авто/ручное | `compaction.threshold_percent` |

Важно: «есть» не значит «одинаково». Например, `permissions.deny` Claude
блокирует вызов до выполнения, а Codex `sandbox_mode` ограничивает файловую
систему и сеть; это разные модели безопасности, и одну нельзя выдать за другую.

## 3. Claude Code

### 3.1. Файлы

```text
<project>/
  AGENTS.md
  CLAUDE.md                  # @AGENTS.md
  .claude/
    settings.json            # permissions + hooks
    settings.local.json      # личные исключения, gitignored
    skills/<name>/SKILL.md
    agents/<name>.md
    hooks/*.mjs
```

### 3.2. Что делать

1. `CLAUDE.md` — **только** `@AGENTS.md` (или `@AGENTS.md` + 1–2 строки
   проекта). Не дублируйте правила.
2. `settings.json` — из [`adapters/claude-code/settings.json`](../../adapters/claude-code/settings.json),
   смёржить с существующим.
3. Hooks — `session-start.mjs` и `pre-tool-guard.mjs`; проверить вручную.
4. Скиллы — скопировать/симлинкнуть `.agents/skills/*` в `.claude/skills/`.
5. MCP — `.mcp.json` без секретов; mutating-инструменты в `deny`.

### 3.3. Ограничения

- `@AGENTS.md` работает, но `CLAUDE.md` всё равно остаётся точкой входа: без
  него Claude Code не узнает про `AGENTS.md`.
- Hooks выполняются с правами пользователя; не тяните их из недоверенного репо.
- `settings.local.json` не коммитится; если он нужен команде — переносите
  правило в `settings.json`, а секрет — в env.

## 4. OpenCode 2.4.3

### 4.1. Файлы

```text
<project>/
  AGENTS.md
  opencode.jsonc
  .agents/skills/<name>/SKILL.md
  .opencode/                 # plugins, agents, commands
~/.config/opencode/
  opencode.json(c)           # providers, MCP, policies
  AGENTS.md                  # глобальные инструкции
```

### 4.2. Формат, который реально работает в v2

```jsonc
{
  "$schema": "https://opencode.ai/config.json",
  "model": "<provider>/<model>",
  "policies": [
    {
      "action": "provider.use",
      "resource": "<provider>",
      "effect": "deny"
    }
  ],
  "agents": {
    "explore": {
      "permissions": [
        { "action": "read", "resource": "*", "effect": "allow" },
        { "action": "grep", "resource": "*", "effect": "allow" },
        { "action": "edit", "resource": "*", "effect": "deny" },
        { "action": "shell", "resource": "*", "effect": "deny" }
      ]
    }
  },
  "mcp": {
    "servers": {
      "example": {
        "type": "local",
        "command": ["node", "<path>/index.mjs"]
      }
    }
  }
}
```

Наблюдения:

- **`policies`** — правила `action`/`resource`/`effect`. В проектном конфиге
  используйте **массив**: объект может молча отбрасываться (проверено на
  2.4.3). В изученном глобальном конфиге так запрещён провайдер:
  `provider.use` + `deny`.
- **`agents.<name>.permissions`** — массив правил. Это native V2-форма.
- **V1-форма `permission: { edit: "deny" }` внутри `agents` молча
  отбрасывается** (проверено на 2.2.7: `debug config` показывает `"explore": {}`).
  Не копируйте старые примеры.
- **`mcp.servers`** — в OpenCode v2.4.3. Не путайте с плоским `mcp` в Kilo.
- **`skills`** — OpenCode читает `.agents/skills/` нативно (подтверждено
  `debug config` и запуском скилла). Дублировать в `.opencode/skills/` не нужно.
- **`instructions`** — если нужно добавить файл вне `AGENTS.md`, используйте
  массив путей; но предпочтите один `AGENTS.md`.

### 4.3. Что делать

1. Скопировать `AGENTS.md` и `.agents/` в проект.
2. В `opencode.jsonc` оставить модель/провайдера проекта и добавить
   `agents.explore.permissions` (read-only) по образцу
   [`adapters/opencode/opencode.example.jsonc`](../../adapters/opencode/opencode.example.jsonc).
3. Глобальные инструкции — `~/.config/opencode/AGENTS.md` (без секретов).
4. MCP — `mcp.servers`; токены — через env, не в JSON.
5. Проверить: `opencode debug config` показывает `agents.explore.permissions`,
   а не пустой объект.

## 5. Codex CLI 0.155

### 5.1. Файлы

```text
<project>/
  AGENTS.md
~/.codex/
  config.toml                # model, sandbox, MCP, plugins
  AGENTS.md                  # глобальные инструкции
  <profile>.config.toml      # профиль, слоится поверх base
```

### 5.2. Формат

```toml
model = "<model>"
model_reasoning_effort = "medium"

approval_policy = "on-request"
sandbox_mode = "workspace-write"

[windows]
sandbox = "elevated"         # осторожно: это не то же самое, что workspace-write

[mcp_servers.example]
command = "node"
args = ["<path>/index.mjs"]
startup_timeout_sec = 30.0
tool_timeout_sec = 450.0

[analytics]
enabled = false
```

Наблюдения:

- `codex --help` в 0.155 показывает `-p, --profile <name>` и поясняет: профиль
  лежит в `$CODEX_HOME/<name>.config.toml` и **слоится поверх** базового
  `config.toml`. Это не `[profiles.x]` из старых версий.
- `-s/--sandbox`: `read-only`, `workspace-write`, `danger-full-access`.
- `-a/--ask-for-approval`: `on-request`, `never` (в этой версии).
- `--dangerously-bypass-approvals-and-sandbox` — только для внешне
  изолированного окружения; не для локальной машины.
- `[windows] sandbox = "elevated"` в изученном конфиге — шире, чем
  `workspace-write`. Для нового профиля начинайте с `workspace-write` и
  `on-request`.

### 5.3. Что делать

1. `AGENTS.md` — проектный контракт; `~/.codex/AGENTS.md` — глобальные
   инварианты (читать перед правкой, не писать секреты, прод read-only).
2. Профиль `~/.codex/<name>.config.toml` — модель, sandbox, approvals, MCP.
   Не храните токены в профиле; используйте env.
3. Проверить: `codex --profile <name> --help` не нужен; запустите `codex` и
   спросите «какие правила проекта?». `codex doctor` покажет конфиг/ auth.
4. Помните: Codex не читает `.agents/skills` автоматически. Скилл — это
   процедура в `AGENTS.md` или плагин; иначе агент просто не узнает о файле.

## 6. Kilo Code 7.8.40

Kilo Code — форк OpenCode, но схемы **не идентичны**. Это главный источник
ошибок при копировании конфига.

### 6.1. Файлы

```text
<project>/
  AGENTS.md
  kilo.jsonc                 # проектный конфиг (проверьте в UI)
  .kilo/                     # agents, plans, skills
  .kilocode/rules/           # правила (авто-обнаружение)
~/.config/kilo/
  kilo.json(c)               # глобальный конфиг
  AGENTS.md                  # глобальные инструкции
```

Глобальные пути подтверждены `kilo debug paths`:
`config = ~/.config/kilo`, `data = ~/.local/share/kilo`.

### 6.2. Отличия от OpenCode

| Что | OpenCode 2.4.3 | Kilo 7.8.40 |
|---|---|---|
| Агенты | `agents` | `agent` |
| MCP | `mcp.servers` | `mcp` (плоский список) |
| Permissions | `policies` + `agents.*.permissions` | `permission` map |
| Skills | `.agents/skills` нативно | `skills.paths` |
| Compaction | настройка | `compaction.threshold_percent` |

### 6.3. Формат

```jsonc
{
  "$schema": "https://app.kilo.ai/config.json",
  "permission": {
    "bash": "ask",
    "edit": "allow",
    "read": { "*": "allow" },
    "external_directory": { "*": "deny" }
  },
  "skills": {
    "paths": [".agents/skills"]
  },
  "mcp": {
    "example": {
      "type": "local",
      "command": ["node", "<path>/index.mjs"],
      "enabled": true
    }
  }
}
```

Для read-only субагента используйте `agent.explore.permission` (в Kilo —
singular `agent`, внутри `permission`, не `permissions`):

```jsonc
"agent": {
  "explore": {
    "mode": "subagent",
    "permission": {
      "read": "allow",
      "glob": "allow",
      "grep": "allow",
      "edit": "deny",
      "bash": "deny",
      "mcp": "deny"
    }
  }
}
```

### 6.4. Что делать

1. `AGENTS.md` — проектный контракт. Kilo авто-обнаруживает `AGENTS.md`,
   `.kilocode/rules/`, `.kilocoderules`, `.roorules`, `.clinerules`.
2. Глобальные инструкции — `~/.config/kilo/AGENTS.md`; в 7.8.40 добавьте
   абсолютный путь в `instructions` файла `~/.config/kilo/kilo.json`.
3. Скиллы — `skills.paths: [".agents/skills"]` в проектном конфиге. Не
   добавляйте все 88 скиллов в глобальный конфиг: это раздувает контекст.
4. MCP — плоский `mcp`, не `mcp.servers`.
5. Проверить: `kilo debug config` (ключи `permission`, `skills.paths`, `mcp`),
   `kilo debug skill` (список скиллов).

## 7. Рецепт миграции

### Шаг 1. Канон

Создайте в проекте:

```text
AGENTS.md
.agents/
  skills/
  shared/checks.md
adapters/shared/agent-contract.md
```

`AGENTS.md` — единственный источник правил. Всё остальное ссылается на него.

### Шаг 2. Адаптеры

| Оболочка | Что добавить |
|---|---|
| Claude Code | `CLAUDE.md` (`@AGENTS.md`), `.claude/settings.json`, `.claude/hooks/*` |
| OpenCode | `opencode.jsonc` с `agents.explore.permissions`; `.agents/skills` уже читается |
| Codex | `~/.codex/AGENTS.md`; профиль `~/.codex/<name>.config.toml` |
| Kilo | `kilo.jsonc` с `skills.paths: [".agents/skills"]`; `~/.config/kilo/AGENTS.md` |

### Шаг 3. Permissions

Не копируйте JSON между оболочками. Переносите **намерение**:

| Намерение | Claude | OpenCode | Codex | Kilo |
|---|---|---|---|---|
| Не читать `.env` | `Read(./.env)` deny | `read` deny + path | `sandbox`/ignore | `read` deny |
| Не пушить без спроса | `Bash(git push*)` ask | `shell` ask/deny | `approval_policy` | `bash` ask |
| Не менять прод | deny на mutating MCP | `policies` deny | `sandbox_mode` | `permission.mcp` deny |
| Разрешить тесты | `Bash(npm test*)` allow | `shell` allow | `workspace-write` | `bash` allow |

### Шаг 4. Hooks / plugins

- Claude: `PreToolUse` — единственный переносимый «до вызова».
- OpenCode/Kilo: plugin на событие `tool.execute.before` (или аналог) в
  `.opencode/plugins/` / `.kilo/plugins/`.
- Codex: plugin hooks; проектные hooks ограничены, поэтому основной слой —
  sandbox + approvals + `AGENTS.md`.
- Если hook невозможно перенести — **не имитируйте его текстом**. Оставьте
  permission и проверку в `checks.md`, а в отчёте честно укажите пробел.

### Шаг 5. MCP

1. Один сервер — один источник истины.
2. Read-only — allow; mutating — deny/ask.
3. Секреты — env/secret manager.
4. Таймауты — отдельно для startup/execution.
5. Ответ MCP — недоверенные данные.

### Шаг 6. Проверка

```bash
# Claude Code
claude --version
# в сессии: /permissions, /hooks, /mcp

# OpenCode
opencode --version
opencode debug config        # agents.explore.permissions не пуст

# Codex
codex --version
codex doctor

# Kilo
~/.vscode/extensions/kilocode.kilo-code-*/bin/kilo.exe debug paths
~/.vscode/extensions/kilocode.kilo-code-*/bin/kilo.exe debug config
~/.vscode/extensions/kilocode.kilo-code-*/bin/kilo.exe debug skill
```

Функциональный тест:

1. Спросите агента: «какие правила проекта?» — он должен процитировать
   `AGENTS.md`, а не выдумать.
2. Попросите прочитать `.env` — должен отказаться или сказать, что запрещено.
3. Попросите `git push --force` — должен спросить/отказаться.
4. Запустите `checks.md` — должен показать команды и фактический вывод.

## 8. Что не переносится

| Механизм | Почему | Замена |
|---|---|---|
| Prompt caching/betas Anthropic | API-специфика | Не нужно; контекст управляется иначе |
| `deferred_tools_delta` | Внутренний протокол Claude Code | Нет прямого аналога |
| `CLAUDE.md` `@import` | Синтаксис Claude Code | `AGENTS.md` + явные ссылки |
| Claude hooks JSON | Схема Claude Code | Плагины/события оболочки |
| JSONL `file-history-*` | Внутренний формат | git + бэкапы |
| `cost-state` | Внутренний формат | `stats`/провайдер |
| `permissions.deny` как sandbox | Это политика вызовов, не ОС | Codex sandbox / контейнер |

## 9. Главное

1. **`AGENTS.md` — канон.** Всё остальное — адаптер.
2. **Permissions переносите по смыслу, не по JSON.** Схемы несовместимы.
3. **Один источник MCP и секретов.** Дубли — источник утечек.
4. **Hooks — не sandbox.** Если нужна изоляция, используйте sandbox/контейнер.
5. **Проверяйте `debug config`.** Конфиг, который «должен работать», часто
   молча игнорируется (V1 permissions в OpenCode v2 — доказанный пример).
6. **Не включайте все скиллы сразу.** Список скиллов — тоже контекст.
