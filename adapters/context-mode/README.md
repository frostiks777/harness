# context-mode adapter (все харнесы)

Установщик [mksglu/context-mode](https://github.com/mksglu/context-mode) — локального
плагина, который уводит вывод инструментов в SQLite FTS5-индекс (`~/.context-mode`) и
оставляет в контексте только нужные фрагменты — на все установленные в системе харнесы.

## Установка

```bash
bash adapters/context-mode/install.sh
```

Скрипт идемпотентный: заменяемые файлы сохраняются как `<name>.bak-<stamp>`,
каталоги плагинов — как `<name>.old-<stamp>`.

Что делает:

1. Ставит npm-пакет глобально: `npm i -g context-mode` (в `~/.local`, Node 24.15+).
2. **OpenCode** — `opencode plugin add context-mode` (OpenCode 2) или
   `opencode plugin context-mode --global` (1.19), затем
   `context-mode setup --yes --agents opencode` (MCP-запись, навыки, проверка).
3. **Pi** — `pi install npm:context-mode`, затем setup/doctor для `pi`.
4. **VS Code (Copilot)** — `context-mode setup --yes --agents vscode` (MCP + hooks +
   навыки в `~/.agents/skills`).
5. **Claude Code** — если `claude` найден в PATH:
   `claude plugin marketplace add mksglu/context-mode` и
   `claude plugin install context-mode@context-mode`.
6. **Kilo Code** — `kilo plugin context-mode --global` (OpenCode-совместимый plugin
   CLI кладёт запись в `~/.config/kilo/opencode.json`) и навыки `ctx-*` в
   `~/.config/kilo/skills`.
7. **Antigravity** — минимальный plugin `~/.gemini/config/plugins/context-mode`
   (`plugin.json`, `mcp_config.json` с MCP-сервером, навыки `ctx-*`), проверка
   `agy plugin validate --strict`.
8. **DSH** — MCP-сервер `context-mode` в `mcp-manager.config.servers` patch-слоя
   каждого профиля (`~/.dsh/profiles/*/cordis.patch.yml`); навыки доступны через
   `~/.dsh/skills` → `~/.config/opencode/skills`.
9. Общие навыки `ctx-doctor`, `ctx-stats`, `ctx-upgrade` в `~/.agents/skills`.

## Уровень поддержки

| Харнес | Что работает |
| --- | --- |
| OpenCode, Pi, VS Code (Copilot) | Официальная поддержка v2: hooks перехватывают крупный вывод, MCP-инструменты `ctx_*`, навыки |
| Claude Code | Официальные команды marketplace (если CLI установлен) |
| Kilo Code | OpenCode-совместимый plugin (`server` target) + навыки; CLI Kilo 7.8.40 принимает `context-mode` |
| Antigravity | MCP-сервер `context-mode` и навыки; hooks отключены (у Antigravity другой набор событий) |
| DSH | MCP-сервер в профиле; автоматического перехвата hooks нет |

Upstream v2 официально помечает Antigravity и Kilo Code как неподдерживаемые, поэтому
для них скрипт ставит максимум доступного через MCP/plugin API, а не патчит чужие
бинарники.

## Проверка

```bash
context-mode --version
context-mode setup --list
context-mode doctor --agents opencode,pi,vscode
opencode plugin list | grep context-mode
pi list | grep context-mode
~/.gemini/bin/agy plugin validate ~/.gemini/config/plugins/context-mode --strict --json
dsh --profile web --dump-config | grep -A8 context-mode
```

После установки перезапустите агентов. В OpenCode/Pi/VS Code проверьте
`/ctx-doctor` или `Call ctx_doctor and show me the report.`.

## Обновление и удаление

Обновление: `context-mode upgrade` (или `npm i -g context-mode` + повторный запуск
`install.sh`). Удаление: `context-mode setup --remove --yes` для официальных агентов,
затем `npm rm -g context-mode` и удаление plugin-каталогов/записей, перечисленных в
скрипте.

## Лицензия upstream

`mksglu/context-mode` — Elastic License 2.0 (ELv2), Copyright (c) Mert Koseoglu.
Пакет ставится из npm и в репозиторий не вендорится; см. `THIRD-PARTY-NOTICES.md`.
