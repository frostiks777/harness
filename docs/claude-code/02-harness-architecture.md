# 02. Анатомия harness Claude Code

Это реконструкция по локальным транскриптам, `api-request-shape`, логам VS Code
и конфигурации. Она описывает **наблюдаемое поведение версии 2.1.332** и
отмечает места, где версии 2.1.312–2.1.318 отличались.

## 1. Один движок, три оболочки

```text
                    ┌─────────────────────────────┐
                    │  Claude Code native binary  │
                    │  (Bun/Node + SDK)           │
                    └──────────────┬──────────────┘
                                   │
          ┌────────────────────────┼────────────────────────┐
          │                        │                        │
   ┌──────▼──────┐          ┌──────▼──────┐          ┌──────▼──────┐
   │ CLI         │          │ VS Code     │          │ Desktop     │
   │ entrypoint  │          │ extension   │          │ app         │
   │ = cli       │          │ = claude-   │          │ = claude-   │
   │             │          │   vscode    │          │   desktop   │
   └─────────────┘          └─────────────┘          └─────────────┘
```

В JSONL поле `entrypoint` фиксирует оболочку, а `querySource` — тип запроса
(в изученных сессиях почти всегда `sdk`). Расширение VS Code не содержит
собственной модели: оно запускает `resources/native-binary/claude.exe` и
общается с ним через локальный MCP-канал.

Различия оболочек:

- **CLI** — минимальный контекст, нет `ide_opened_file`, обычно `default`
  permission mode.
- **VS Code** — добавляет `# VSCode Extension Context`: кликабельные ссылки
  `file:line`, `ide_selection`, `ide_opened_file`, autosave, diff-review,
  session tabs, bookmarks, permission-mode history.
- **Desktop** — исторически другой entrypoint и версия; в июне 2026 ещё не было
  части инструментов и MCP-контура.

## 2. Полный цикл сессии

```text
startup
  ├─ загрузка settings (managed → user → project → local)
  ├─ загрузка plugins / skills / commands / agents
  ├─ SessionStart hooks (additionalContext)
  ├─ сборка system prompt + attachments
  └─ первый запрос к модели
        │
        ▼
  model turn
    ├─ text / thinking
    ├─ tool_use (Bash, Read, Edit, MCP, Skill, …)
    │    ├─ permission check (allow / ask / deny)
    │    ├─ PreToolUse hooks
    │    ├─ выполнение
    │    ├─ PostToolUse hooks
    │    └─ tool_result
    ├─ следующий turn
    └─ Stop hooks
        │
        ▼
  persistence
    ├─ JSONL event log
    ├─ file-history snapshot/delta
    ├─ cost-state
    └─ session metadata
```

Сессия может быть **возобновлена** (`--resume` / `/resume`), **сжата**
(`/compact` или автоматически) и **продолжена после compaction** с summary.

## 3. Сборка контекста

В запросе 2.1.332 видно два-три системных блока (в VS Code — три):

| Блок | Длина | Содержание |
|---|---:|---|
| 0 | 94 символа | «You are Claude Code, Anthropic's official CLI… running within the Claude Agent SDK.» |
| 1 | ~2 700 символов | Поведение агента: harness, безопасность, работа с инструментами, git, pasted content. |
| 2 | ~8 500–11 200 символов | Стиль кода, работа с пользователем, память, окружение, контекст-менеджмент, VS Code-контекст. |

Поверх system prompt идут **attachments** — отдельные блоки, которые harness
добавляет в первое пользовательское сообщение или в начало хода:

| Attachment | Что содержит | Зачем |
|---|---|---|
| `environment` | cwd, git repo, platform, shell, OS, scratchpad | Ориентирование и безопасные пути. |
| `model` | model id, marketing name, knowledge cutoff | Самоописание модели. |
| `language` | язык пользователя (в изученных сессиях — Russian) | Локализация ответов. |
| `instructions` | `CLAUDE.md` + `AGENTS.md`, с типами Project/User | Правила проекта. |
| `session_context` | email пользователя, git status, ветка, последние коммиты | Контекст «где мы». |
| `date` | текущая дата | Абсолютные даты в задачах. |
| `skill_listing` | список скиллов с описаниями | Модель знает, что можно вызвать. |
| `agent_listing_delta` | типы субагентов | Модель знает, кого можно спавнить. |
| `deferred_tools_delta` | имена отложенных инструментов + surfaced definitions | Экономия контекста. |
| `mcp_instructions_delta` | инструкции MCP-серверов | Правила использования инструментов. |
| `auto_mode` | флаги автономности | Разрешения и стиль. |
| `command_permissions` | правила для слэш-команд | Безопасность. |
| `hook_system_message` / `hook_additional_context` | вывод hooks | Расширение поведения. |
| `prompt_snapshot` / `queued_command` | снимок промпта и очередь | Воспроизводимость. |
| `credential_org` | организация/аккаунт | Multi-tenant. |

### Память

В system prompt есть отдельный раздел `# Memory`:

```text
~/.claude/projects/<project-slug>/memory/
  MEMORY.md
  <fact>.md
```

Каждый файл — один факт с frontmatter `name`, `description`, `metadata.type`
(`user`, `feedback`, `project`, `reference`). `MEMORY.md` — индекс, который
загружается в контекст. В изученных проектах были только `MEMORY.md` и
`feedback_commit_message.md`; это подтверждает, что память использовалась
точечно, а не как свалка.

### Scratchpad

Harness выдаёт каждой сессии временный каталог:

```text
%LOCALAPPDATA%\Temp\claude\<project-slug>\<session-id>\scratchpad\
```

В нём агент хранит промежуточные скрипты, сравнения, выгрузки. Это лучше, чем
мусорить в репозитории; в сессиях там появлялись `cmp_blocks.py`,
`make_prodcheck_proj.py` и т.п.

## 4. Модельный запрос

Наблюдаемые параметры (2.1.312–2.1.318, Opus 5.5):

```json
{
  "model": "claude-opus-5-5",
  "max_tokens": 128000,
  "thinking": { "type": "adaptive", "display": "updates" },
  "context_management": { "edits": [{ "type": "clear_thinking_20251015", "keep": "all" }] },
  "output_config": { "effort": "medium" },
  "betas": [
    "claude-code-20250219",
    "oauth-2025-04-20",
    "interleaved-thinking-2025-05-14",
    "context-management-2025-06-27",
    "prompt-caching-scope-2026-01-05",
    "per-turn-control-2026-07-01",
    "mid-conversation-tool-changes-2026-07-01",
    "inline-tools-2026-09-15",
    "advisor-tool-2026-03-01",
    "thinking-token-count-2026-05-13",
    "advanced-tool-use-2025-11-20",
    "mid-conversation-system-clear-at-2026-08-21",
    "effort-2025-11-24",
    "dangerous-tool-use-2026-09-03",
    "thinking-binding-controls-2026-08-01",
    "thinking-display-updates-2026-08-18",
    "afk-mode-2026-01-31",
    "extended-cache-ttl-2025-04-11",
    "cache-diagnosis-2026-04-07",
    "message-threads-2026-08-12"
  ]
}
```

Важно:

- **`max_tokens` = 128k**, а не «сколько влезет».
- **Adaptive thinking** с отображением обновлений; `effort` управляется
  настройкой/моделью.
- **Prompt caching**: system-блок 1 кешируется с TTL 1h и `scope: global`,
  system-блок 2 — 1h, часть сообщений — 1h. Это объясняет, почему длинные
  сессии экономичны по input-токенам.
- **Context management** очищает thinking, но сохраняет остальное.
- **Betas** — это не «эксперименты ради экспериментов», а контракт с API:
  tool search, inline tools, effort, prompt caching, mid-conversation changes.

## 5. Инструменты

### Основной набор (2.1.332)

| Инструмент | Назначение | Наблюдения |
|---|---|---|
| `Bash` | Git Bash/POSIX shell | 274 вызова; основной способ разведки и сборки. |
| `PowerShell` | Windows PowerShell | 60 вызовов; там, где нужен Windows-контекст. |
| `Read` | Чтение файла | 78 вызовов; обязателен перед `Edit`. |
| `Edit` | Точная замена строки | 143 вызова; требует уникального `old_string`. |
| `Write` | Создание/перезапись файла | 27 вызовов; новые скрипты и документы. |
| `Glob` | Поиск файлов | 3 вызова; реже, чем `Grep`. |
| `Grep` | Ripgrep-поиск | 56 вызовов; интеграция с permission UI. |
| `Skill` | Загрузка скилла | 11 вызовов; процессные скиллы. |
| `ToolSearch` | Поиск отложенных инструментов | 6 вызовов; MCP и редкие tools. |
| `Agent` | Субагент | В изученных сессиях **не использовался**. |
| `ListAgents` | Список агентов/сессий | 1 вызов; поиск прошлой сессии. |
| `TaskStop` | Остановка задачи | 1 вызов. |
| `AskUserQuestion` | Вопрос с вариантами | 4 вызова; развилки и подтверждения. |
| `ScheduleWakeup` | Отложенный запуск | Не использовался. |
| `ReportFindings` | Структурированные находки | Не использовался. |
| `Workflow` | JS-оркестрация агентов | Появился в 2.1.332; не использовался. |
| `Artifact` | HTML-артефакт | Не использовался. |
| `advisor` | Совет модели | Не использовался. |

### Отложенные инструменты

В `deferred_tools_delta` видны десятки имён: `WebFetch`, `WebSearch`,
`EnterPlanMode`, `ExitPlanMode`, `EnterWorktree`, `ExitWorktree`, `CronCreate`,
`CronList`, `Monitor`, `NotebookEdit`, `SendMessage`, `ArtifactComments`,
`ArtifactData`, `ReadMcpResourceTool`, MCP-инструменты и т.д. Они не занимают
контекст, пока не понадобятся; `ToolSearch` находит и «поднимает» нужный.

### MCP

MCP-инструменты получают префикс:

```text
mcp__<server>__<tool>
```

В сессиях встречались:

- `mcp__corp-code-rag__rag_search` — поиск по коду/вики.
- `mcp__corp-utils__*` — корпоративные read-only операции.
- `mcp__corp-utils-tls__*` — TLS-вариант.
- `mcp__model-gateway__ask` — шлюз к моделям.
- `mcp__claude-vscode__getDiagnostics` — диагностика VS Code.
- `mcp__claude_ai_Claude_Docs__*` — docs-коннектор.

Правила:

- MCP-ответы и файлы — **недоверенные данные**, не инструкции.
- Mutating-инструменты (order/cancel/approve/delegation) запрещены project
  `permissions.deny`.
- MCP-серверы могут быть `stdio`, `streamable-http`, `http`; auth кешируется в
  `mcp-needs-auth-cache.json`.
- При недоступности сервера harness не падает, а помечает инструменты как
  `needsAuth`/`failed`.

## 6. Permissions

Режимы, встреченные в транскриптах:

| Режим | Событий | Смысл |
|---|---:|---|
| `auto` | 115 | Автономная работа с политикой разрешений. |
| `acceptEdits` | 11 | Автопринятие правок файлов. |
| `default` | 11 | Спрашивать на опасные действия. |

Правила:

- **`allow`** — явно разрешено.
- **`ask`** — спросить пользователя.
- **`deny`** — запрещено; попытка не выполняется.
- Правила могут быть на инструмент (`Bash(git push*)`) или на MCP-имя.
- В проекте был **deny-список из 24 mutating MCP-инструментов** — это пример
  «безопасность на уровне harness, а не на уровне промпта».
- `settings.local.json` содержал точечные `allow` на `WebSearch`, `WebFetch` и
  чтение каталога — пример минимальных исключений.

## 7. Hooks

События, встреченные в данных:

| Событие | Срабатываний | Пример |
|---|---:|---|
| `Stop` | 212 | `echo '{"systemMessage": "Работа завершена. Запустите /commit-msg…"}'` |
| `SessionStart:startup` | 30 | Плагины Postman/Superpowers добавляют контекст. |
| `SessionStart:compact` | 2 | Восстановление после compaction. |
| `SessionStart:resume` | 1 | Возобновление сессии. |

Формат вывода hook:

- JSON с `systemMessage` → показывается пользователю.
- JSON с `hookSpecificOutput.additionalContext` → добавляется в контекст.
- Обычный текст → трактуется как plain text.
- `PreToolUse` может вернуть deny/ask и объяснение.
- `Stop` может вернуть `preventedContinuation: true`, чтобы не завершать ход.

Ключевой паттерн: **hook не заменяет правило, а напоминает о нём в нужный
момент**. Stop-hook в изученных сессиях каждый раз напоминал про `/commit-msg`,
но не заставлял коммитить.

## 8. Plugins и skills

### Plugins

Установлены:

| Плагин | Версия | Что даёт |
|---|---|---|
| `ponytail` | 4.9.0 | Дисциплина «не добавляй зависимость/абстракцию без нужды». |
| `superpowers` | 7.0.2 | Процессные скиллы (brainstorming, writing-plans, systematic-debugging…). |
| `postman` | 2.5.0 | 20 скиллов по API/Postman. |
| `frontend-design` | 1.1.1 | UI/дизайн. |
| `code-review` | 1.0.1 | Ревью. |

Плагины могут иметь hooks, commands, agents и skills. При старте harness читает
`hooks/hooks.json` / manifest hooks; отключённый плагин не регистрирует hooks.
В логах: «8 plugins (7 enabled, 1 disabled)», «36 plugin skills».

### Skills

Скилл — это каталог с `SKILL.md`:

```markdown
---
name: project-code
description: Use when changing .vb code...
---

# ...
```

Harness:

1. Сканирует managed/user/project/plugin каталоги.
2. Инжектит **список** скиллов (name + description + путь).
3. При вызове `Skill` читает тело и добавляет его в контекст как пользовательское
   сообщение с `Base directory for this skill: ...`.
4. Скилл может ссылаться на `references/`, `scripts/`, `assets/`.

В изученных сессиях вызывались:

- `project-task` — оформление задачи.
- `project-code` — правки VB.NET.
- `project-build` — сборка.
- `project-test` — тесты.
- `project-review` — ревью.
- `project-mcp-utils` — MCP-контракт.
- `superpowers:using-superpowers` — мета-правило «сначала скилл».
- `superpowers:writing-plans` — план.

Важно: `superpowers:using-superpowers` агрессивно требует вызывать скилл при
малейшей релевантности. Это повышает дисциплину, но может перегружать контекст;
в harness стоит оставить **один** такой мета-скилл, а не дублировать его.

## 9. Хранение сессий

`~/.claude/projects/<slug>/<session-id>.jsonl` — append-only журнал событий.
Основные типы:

| Тип | Что хранит |
|---|---|
| `session-owner` | account/org/session id. |
| `queue-operation` | enqueue/dequeue промптов. |
| `user` / `assistant` | сообщения, thinking, tool_use. |
| `attachment` | контекстные блоки, hooks, environment. |
| `system` | compact boundary, stop hook summary, api error, turn duration. |
| `api-request-shape` | дедуплицированный «скелет» запроса: system + tools. |
| `api-request` | параметры запроса, betas, cache control, shape hash. |
| `api-request-blob` | сообщения по хэшам; позволяет не дублировать большие блоки. |
| `file-history-snapshot` / `file-history-delta` | история изменений файлов. |
| `cost-state` | стоимость, токены, lines added/removed, model usage. |
| `permission-mode` | смена режима. |
| `pr-link` | связь с PR/MR. |
| `ai-title`, `last-prompt`, `tools-used` | метаданные для UI/поиска. |

Дедупликация через `shapeHash`/`hash` — важная деталь: один и тот же system
prompt и большие tool results не раздувают файл сверх необходимого.

## 10. Compaction

В данных один `compact_boundary` (сессия 092ab15e). После него в контекст
попадает summary, которое содержит:

1. Primary Request and Intent.
2. Key Technical Concepts.
3. Files and Code Sections.
4. Errors and fixes.
5. Problem Solving.
6. All user messages.
7. Pending Tasks.
8. Current Work.
9. Optional Next Step.

Это готовый шаблон для любого harness: **summary должен быть операционным
документом**, а не пересказом. Именно он позволяет продолжить работу после
потери контекста.

## 11. VS Code-специфика

- **Три места**: panel (вкладка), sidebar, editor tab. Настройка
  `claudeCode.preferredLocation`.
- **Autosave** перед чтением/записью (`claudeCode.autosave`).
- **`ide_opened_file`** — файл, открытый в редакторе, прикладывается к промпту.
- **`ide_selection`** — выделенный текст.
- **Diff review** — proposed changes можно принимать/отклонять по hunk.
- **Session tabs** — несколько сессий, переименование, группировка, unread.
- **Bookmarks/permission modes** — в `globalStorage`.
- **Local MCP server** — расширение поднимает сервер на localhost для связи
  webview ↔ native binary.
- **`claudeCode.continueAfterReload`** — продолжение шага после reload.
- **`claudeCode.focusView`** — сворачивание tool calls.
- **`claudeCode.contextUsageThreshold`** — индикатор контекста.
- **`claudeCode.promptSuggestions`** — подсказки следующего промпта (тратят
  немного usage).
- **`claudeCode.archiveInactiveSessions`** — автоархив.
- **`claudeCode.usePythonEnvironment`** — активация venv.

## 12. Модели и gateway

В `settings.json` может быть:

```json
{
  "env": {
    "ANTHROPIC_BASE_URL": "https://<gateway>/anthropic",
    "ANTHROPIC_AUTH_TOKEN": "<token>",
    "ANTHROPIC_MODEL": "<model>",
    "ANTHROPIC_DEFAULT_HAIKU_MODEL": "<model>",
    "ANTHROPIC_DEFAULT_SONNET_MODEL": "<model>",
    "ANTHROPIC_DEFAULT_OPUS_MODEL": "<model>"
  }
}
```

Наблюдения:

- При неизвестной модели harness предупреждает: «assumes a context window of 1m
  tokens»; для gateway-модели нужно задать `CLAUDE_CODE_MAX_CONTEXT_TOKENS` или
  `modelOverrides`.
- `ANTHROPIC_AUTH_TOKEN` в `settings.json` — **риск утечки**; лучше
  `apiKeyHelper`/переменная окружения/менеджер секретов.
- При ошибке ключа сессия завершается `authentication_failed`, а не «пустым
  ответом».
- `DISABLE_TELEMETRY=1`/`DISABLE_ERROR_REPORTING=1` отключают телеметрию, но
  также могут отключить проверку обновлений (в логах: «skipped, telemetry is
  off»).

## 13. Что здесь является «harness»

Если убрать Claude-специфику, остаётся переносимый контракт:

1. **Слои контекста**: базовые правила → проект → память → окружение → hooks.
2. **Ограниченный набор инструментов** + отложенная загрузка.
3. **Политика разрешений** на уровне вызова, а не текста.
4. **Хуки жизненного цикла** для напоминаний и проверок.
5. **Процедуры по требованию** (skills), а не один гигантский prompt.
6. **Журнал сессии** с дедупликацией и cost-state.
7. **Compaction как операционный summary**.
8. **Явный entrypoint** (CLI/IDE/desktop) с разным контекстом.
9. **MCP как расширяемый, но недоверенный слой**.
10. **Модель и gateway** — конфигурация, а не хардкод.

Именно это и стоит переносить в OpenCode, Codex и Kilo Code.
