# Claude Code adapter

Эталонный адаптер для проекта, который хочет перенести контракт из
`docs/claude-code/` в Claude Code.

## Что копировать

```text
<project>/
  CLAUDE.md                         # содержит @AGENTS.md
  AGENTS.md                         # ваш проектный контракт (дополните)
  .claude/
    settings.json                   # из adapters/claude-code/settings.json
    hooks/
      session-start.mjs
      pre-tool-guard.mjs
```

Не копируйте `settings.json` слепо: если в проекте уже есть `.claude/settings.json`,
**смёржьте** `permissions` и `hooks`, сохранив существующие правила. Не
перезаписывайте `settings.local.json`.

## Установка

1. Скопируйте `settings.json` в `<project>/.claude/settings.json` или перенесите
   секции `permissions`/`hooks`.
2. Скопируйте `hooks/*.mjs` в `<project>/.claude/hooks/`.
3. Создайте `CLAUDE.md` с содержимым `@AGENTS.md` (или добавьте `@AGENTS.md` в
   существующий файл).
4. Добавьте проектные правила в `AGENTS.md`; не дублируйте их в `CLAUDE.md`.
5. Проверьте hooks вручную:

```bash
echo '{"tool_name":"Bash","tool_input":{"command":"git status"}}' \
  | node .claude/hooks/pre-tool-guard.mjs
echo '{"tool_name":"Bash","tool_input":{"command":"git push --force"}}' \
  | node .claude/hooks/pre-tool-guard.mjs; echo "exit=$?"
```

Второй вызов должен завершиться с кодом `2` и объяснением в stderr.

6. Запустите `claude` в проекте и проверьте `/permissions`, `/hooks`, `/mcp`.

## Что делает адаптер

- **`permissions.deny`** — высокая уверенность, что действие опасно: чтение
  секретов, force-push, hard reset, `rm -rf /`, `curl | bash`.
- **`permissions.ask`** — действия, которые иногда нужны, но требуют решения:
  push, rebase, установка пакетов, деплой, terraform/kubectl/helm.
- **`permissions.allow`** — только чтение внутри проекта. Не добавляйте сюда
  `Bash(*)`, `Write(*)` или `Edit(*)`.
- **`SessionStart`** — короткое напоминание о контракте и UTF-8.
- **`PreToolUse`** — блокирует опасные команды и высокоуверенные секреты в
  `Write`/`Edit`.
- **`cleanupPeriodDays: 30`** — не хранить старые сессии вечно.

## Чего здесь намеренно нет

- **Глобальных MCP-серверов.** MCP подключается отдельно через `.mcp.json` или
  `claude mcp add`; в адаптере нет адресов и токенов.
- **Модели и gateway.** Это environment-specific; задавайте через
  `settings.local.json`/переменные окружения, не в общем шаблоне.
- **Stop-hook с коммитом.** Напоминание о commit message полезно, но не должно
  заставлять коммитить. Если нужно — добавьте свой `Stop` hook.
- **Автоматического `git commit`.** Коммит — только по просьбе.

## Проверка после установки

- [ ] `claude` видит `AGENTS.md` (спросите: «какие правила проекта?»).
- [ ] `/permissions` показывает deny/ask.
- [ ] `PreToolUse` блокирует `git push --force` (тест выше).
- [ ] `PreToolUse` не блокирует `git status`.
- [ ] `SessionStart` не дублирует проектные инструкции.
- [ ] В `settings.json` нет токенов и внутренних URL.

## Ссылки

- [Эталонные настройки](../../docs/claude-code/04-harness-settings.md)
- [Паттерны](../../docs/claude-code/03-session-patterns.md)
- [Переносимость](../../docs/claude-code/05-portability.md)
