# Fusion Harness adapter (все харнесы)

Порт [disler/fusion-harness](https://github.com/disler/fusion-harness) (MIT) на
все установленные на этой машине оболочки: **Pi**, **OpenCode**, **DSH**,
**Kilo Code**, **Antigravity** и сам репозиторий `agent-harness`.

Upstream-расширение для Pi остаётся оригинальным и не патчится. Для остальных
оболочек собран один общий headless-движок `fh` (Bun/TypeScript), который
переиспользует upstream-модули (`model-stack`, `prompt-library`,
`child-runner`, `collaboration-graph`, `writer-lease`) и промпт-контракты
из `prompts/`, а дочерние агенты запускает через чистые
`pi --mode json -p` подпроцессы.

## Состав

```text
adapters/fusion-harness/
├── core/                  # headless-движок: model-stack, prompts, runner, engine, CLI, MCP, сессии
├── prompts/               # 22 upstream-контракта SYSTEM_PROMPT_*/USER_PROMPT_*
├── skill/fusion-harness/  # общий SKILL.md для OpenCode/DSH/Kilo/Pi/Antigravity
├── stacks/                # локальные стеки: local (opencode-go + minimax) и smoke
├── harnesses/
│   ├── opencode/          # server-плагин (10 tools) + TUI-плагин (/fh-*)
│   ├── dsh/plugin/        # Cordis-плагин: команды /fh-* через ctx.commands
│   ├── kilo/command/      # 10 markdown-команд + skill + MCP
│   └── antigravity/plugin/ # plugin.json, rules, skill, MCP-сервер fh
├── bin/fh                 # launcher (симлинк ~/.local/bin/fh)
├── tests/                 # 14 детерминированных тестов (без платных вызовов)
└── install.sh             # идемпотентный установщик во все харнесы
```

## Установка

```bash
bash adapters/fusion-harness/install.sh
```

Скрипт:

1. Проверяет/ставит инструменты: `pi`, `just`, `uv`, `bun`, `node`, `jq`.
2. Клонирует `disler/fusion-harness` в `~/github/fusion-harness`, ставит `npm install`,
   раскладывает стеки в `~/.pi/fusion-harness/` и `~/github/fusion-harness/.pi/fusion-harness/`,
   синхронизирует ключи из `opencode auth export` в `.env` и `~/.pi/agent/auth.json`
   (chmod 600, значения не печатаются), создаёт `~/.local/bin/fh-pi`.
3. Ставит `~/.local/bin/fh -> adapters/fusion-harness/bin/fh` и кладёт
   `SKILL.md` в `~/.config/opencode/skills`, `~/.agents/skills`,
   `~/.config/kilo/skills` и `.agents/skills/` репозитория.
4. **OpenCode:** копирует плагин в `~/.config/opencode/plugins/fusion-harness`
   и добавляет `./plugins/fusion-harness` в `plugins` в
   `~/.config/opencode/opencode.jsonc`; вызывает `opencode reload`.
   Даёт 10 tools (`fusion-harness_fh_*`) и команды `/fh-*` в TUI.
5. **DSH:** копирует `@local/dsh-fusion-harness` в `~/.dsh/local-plugins/`,
   добавляет `link:`-зависимость и bundle в профили `web`/`desktop`, делает
   `pnpm install`. Регистрирует человеческие команды `/fh`, `/fh-opinion`,
   `/fh-debate`, `/fh-fusion`, `/fh-collaborate`, `/fh-auto-validate`,
   `/fh-only`, `/fh-model`, `/fh-system-prompt`, `/fh-reset`.
6. **Kilo Code:** копирует skill, markdown-команды в `~/.config/kilo/command/`
   и добавляет MCP-сервер `fusion-harness` (`fh mcp`) в `kilo.jsonc`.
7. **Antigravity:** ставит plugin в `~/.gemini/config/plugins/fh` (skill, rules,
   logo, MCP-сервер `fh` → `fh mcp`) и валидирует `agy plugin validate --strict`.
8. **Pi:** создаёт `~/.local/bin/fh-pi`:
   `pi -e ~/github/fusion-harness/extensions/fusion-harness/fusion-harness.ts
   --fh-config ~/.pi/fusion-harness/model-stack-local.yaml`.

Все заменяемые файлы сохраняются как `<name>.bak-<stamp>`, каталоги — как
`<name>.old-<stamp>`.

## Команды

| Команда `fh` | Поведение |
| --- | --- |
| `fh status` | Стек, готовность ключей провайдеров, версии инструментов, индекс команд. |
| `fh opinion <prompt>` | Каждый слот отвечает независимо, только чтение. |
| `fh debate [--rounds N] <prompt>` | N-way дебаты read-only (по умолчанию 3 раунда), без судьи. |
| `fh fusion "<prompt>" ["<instruction>"]` / `fh fusion <prompt> :: <instruction>` | Read-only research → один sole-writer FUSION → ACK по SHA-256. |
| `fh collaborate <prompt>` | Планы read-only → DAG архитектора → исполнение по готовности зависимостей, ровно один writer → финальная интеграция. |
| `fh auto-validate [--max-validations N] <prompt>` | VALIDATOR пишет `uv`-гейт заранее, baseline красный, BUILDER чинит до зелёного. |
| `fh only <slot> <prompt>` | Один слот напрямую, полные инструменты, writer lease. |
| `fh model [slot] [provider/model] [thinking]` | Session-only overrides; YAML не переписывается. `fh model reset` очищает. |
| `fh system-prompt` | Эффективные системные промпты слотов (база + appends). |
| `fh reset` | Сброс сессий слотов и overrides для текущего проекта. |
| `fh mcp` | Stdio MCP-сервер с теми же командами как tools. |

Нативные обёртки:

- **OpenCode:** слэш-команды `/fh`, `/fh-opinion`, … в TUI + tools
  `fusion-harness_fh_*` для модели.
- **DSH:** слэш-команды `/fh*` через `ctx.commands.register`.
- **Kilo Code:** `/fh*` из `~/.config/kilo/command/`, MCP-сервер `fusion-harness`.
- **Antigravity:** скилл `fusion-harness`, правила, MCP-сервер `fh`.
- **Pi:** upstream `/fh-*` через `fh-pi` или `just fh-stack ...`.

## Стек и ключи

- По умолчанию `~/.pi/fusion-harness/model-stack-local.yaml`:
  `rune` = `opencode-go/deepseek-v4-pro` (ARCHITECT),
  `flux` = `opencode-go/deepseek-v4.1-flash` (Main BUILDER),
  `drift` = `minimax/MiniMax-M4` (BUILDER).
- `--config <path>` или `FH_CONFIG` задаёт другой YAML (2–5 слотов, ровно один
  `architect: true` и один не-архитектор `primary: true`).
- Ключи читаются из shell, затем `~/.pi/fusion-harness/.env` и
  `~/github/fusion-harness/.env`. В репозитории секретов нет: `.env`
  gitignored, файлы с ключами имеют режим 600.
- Smoke-стек для дешёвой проверки: `~/.pi/fusion-harness/model-stack-smoke.yaml`.

## Проверка

```bash
fh --version
fh status
fh system-prompt --config ~/.pi/fusion-harness/model-stack-smoke.yaml
cd adapters/fusion-harness && bun test tests       # 14 pass
cd ~/github/fusion-harness && npm test             # 34 pass (upstream)

opencode plugin list | grep fusion-harness
cd ~/.dsh && dsh --profile web --dump-config | grep -A2 fusion-harness
cd /tmp && /home/andrew/.vscode/extensions/kilocode.kilo-code-7.8.40-linux-x64/bin/kilo debug config | jq .mcp
agy plugin validate ~/.gemini/config/plugins/fh --strict --json
fh-pi --version
```

Живой smoke (платные вызовы, ~$0.003):

```bash
fh --config ~/.pi/fusion-harness/model-stack-smoke.yaml opinion "Reply with exactly: PONG"
```

## Инварианты безопасности

- `opinion`/`debate`/источники `fusion`/планирование `collaborate` — только
  `read,grep,find,ls`.
- Мутирующие команды держат атомарный writer lease в
  `/tmp/fusion-harness-writer-locks/`; в `collaborate` одновременно не более
  одного write-enabled ребёнка, `git worktree` запрещён и детектируется.
- Артефакты каждого запуска — `/tmp/fusion-harness-*` (`stack.json`,
  `prompt.md`, ответы слотов, `summary.json`).
- `auto-validate` пишет гейт в `artifacts/gate.py` до начала сборки; baseline
  обязан быть красным; исправление гейта разрешено один раз.

## Откат

Верните файлы из `*.bak-<stamp>` / каталоги из `*.old-<stamp>`, удалите
`~/.local/bin/fh`, `~/.local/bin/fh-pi`, `~/.config/opencode/plugins/fusion-harness`
(и строку из `opencode.jsonc`), `~/.dsh/local-plugins/dsh-fusion-harness` (и
запись из `package.json` профиля), `~/.config/kilo/skills/fusion-harness`,
`~/.config/kilo/command/fh*.md`, MCP-запись в `kilo.jsonc`,
`~/.gemini/config/plugins/fh`, `~/.agents/skills/fusion-harness` и
`~/.config/opencode/skills/fusion-harness/SKILL.md`.

## Лицензия upstream

`disler/fusion-harness` — MIT. Промпт-контракты и производные модули в
`core/` и `prompts/` сохраняют атрибуцию upstream; см.
`THIRD-PARTY-NOTICES.md` в корне репозитория.
