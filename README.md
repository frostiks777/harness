# Agent Harness

Готовый набор правил и навыков для AI-агентов. Подключите репозиторий к проекту — и агент
получит понятные правила работы, проверки перед коммитом, память между сессиями и 90 готовых
навыков на типовые задачи.

## Кому подходит

Командам и одиночным разработчикам, которые работают с AI-агентами в проектах любого стека —
от веба до Java, Python и Go. Ядро не предполагает ни языка, ни фреймворка: команды проверок
и конвенции заполняются под конкретный проект при установке.

## Как начать

Откройте этот репозиторий в целевом проекте и скажите агенту:

> Прочитай INSTALL.md и накати харнесс на этот проект.

Агент проведёт разведку, задаст обязательные вопросы (модель и профиль скиллов —
компактный **Core (14)** + стековые пакеты или **Full (90)**), скопирует ядро, адаптирует
шаблоны под проект и отчитается по чек-листу с доказательствами. Существующие инструкции
проекта он не перезаписывает.

## Что внутри

- `AGENTS.md` — шаблон правил: процесс работы, проверки, безопасность, память, отчётность.
- `.agents/skills/` — 90 навыков в репозитории: процессное ядро (**Core**, 14 базовых
  навыков) и опциональные пакеты (Spec/Review, DDD/архитектура, безопасность, стековые,
  fusion-harness).
- `.agents/shared/checks.md` — шаблон чек-чейна: линт, типы, сборка, тесты.
- `opencode.jsonc` — конфиг OpenCode: модель и read-only субагент-исследователь.
- `adapters/security/` — опциональный Secret Guard: блокирует `git commit` и
  `git push` с токенами, ключами и паролями. Без gitleaks и других зависимостей.
- `adapters/claude-code/`, `adapters/opencode/`, `adapters/codex/`, `adapters/kilo/` —
  эталонные настройки, permissions, hooks и глобальные инструкции для четырёх оболочек.
- `adapters/external/` — EGM, `migrate-to-rust`, `reframe`: что подключать и как.
- `docs/claude-code/` — разбор локального Claude Code, анатомия harness и переносимый
  контракт.
- `docs/agents/` — работа с issue-трекером, метками и комментариями в коде.
- `scripts/notify.ps1` — уведомление на Windows.
- `adapters/fusion-harness/` — порт [disler/fusion-harness](https://github.com/disler/fusion-harness)
  во все харнесы (Pi, OpenCode, DSH, Kilo Code, Antigravity): общий CLI `fh`, нативные
  команды `/fh-*`, MCP-сервер и скилл `fusion-harness`. Подробности —
  [adapters/fusion-harness/README.md](adapters/fusion-harness/README.md).
- `adapters/context-mode/` — установщик [mksglu/context-mode](https://github.com/mksglu/context-mode)
  во все харнесы (OpenCode, Pi, VS Code, Kilo Code, Antigravity, DSH и Claude Code при
  наличии): MCP-инструменты `ctx_*`, hooks и навыки; подробности —
  [adapters/context-mode/README.md](adapters/context-mode/README.md).

## DSH add-ons

`dsh-desktop-addons/` — доработки интерфейса **DeepSeek Harness (DSH)**: рейка недавних
чатов, карточка Git в правой панели и счётчик расходов сессии. Ставятся в профили
`desktop` (DSH Desktop) и `web` (`dsh web`): установщики `install.sh` (Linux) и
`install.ps1` (Windows) находят профили сами и делают бэкапы заменяемых файлов.
Подробности — [dsh-desktop-addons/README.md](dsh-desktop-addons/README.md).

## Требования

- OpenCode v2.
- `git`.
- Заполненные команды проверок в `.agents/shared/checks.md` (агент сделает это при установке).
- Опционально: адаптеры для Claude Code, OpenCode, Codex CLI, Kilo Code и fusion-harness — в `adapters/`.

## Обновление

Как переносить изменения из проекта-источника — `docs/updating.md`.

## Лицензия

MIT. Сторонние навыки и их лицензии — `THIRD-PARTY-NOTICES.md`.

## Чего здесь нет

Память и деплой конкретного проекта (`MEMORY.md`, `CONTEXT.md`, ADR, CI сборки) — это
переносится отдельно и в ядро не входит.
