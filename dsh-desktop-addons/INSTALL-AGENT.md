# Перенос доработок DSH (Desktop и Web) — инструкция для агента

Ты — AI-агент на новой машине. Владелец переносит сюда доработки интерфейса
**DeepSeek Harness (DSH)** из этого репозитория: рейку чатов, Git-панель и счётчик
расходов сессии. Установи их в профили DSH — `desktop` (DSH Desktop) и/или `web`
(`dsh web`), — не потеряв того, что уже настроено, и докажи результат проверками.

Работай по шагам. Не перезаписывай чужие настройки молча: у установщика есть бэкапы и
флаги, а в конце — обязательный отчёт PASS/FAIL с выводом команд.

## Что переносится

- `plugins/dsh-chat-rail` — рейка недавних чатов у свёрнутого левого меню.
- `plugins/dsh-git-panel` — карточка Git в правой панели: ветка, изменения, коммиты.
- `plugins/dsh-session-cost` — оценка расходов сессии под композером.
- `profile/desktop/cordis.patch.yml` — настройки профиля `desktop` (UI, модели, разрешения).
- `profile/web/cordis.patch.yml` — настройки профиля `web` (модели, модель по умолчанию).
- `home/cordis.patch.yml` — машинный патч `~/.dsh/cordis.patch.yml` (пресет Explore,
  выключенный MCP `shadcn`).
- `home/AGENTS.md` — личные инструкции агента (`~/.dsh/AGENTS.md`).

## Предусловия

1. **DSH установлен и хотя бы раз запускался.** Проверь оба профиля:

   ```bash
   for p in desktop web; do
     if [ -f "$HOME/.dsh/profiles/$p/package.json" ]; then echo "PROFILE_$p=OK"; else echo "PROFILE_$p=MISSING"; fi
   done
   ```

   Хотя бы один должен быть `OK`.
   - `desktop` создаётся при первом запуске **DSH Desktop**.
   - `web` создаётся при первом запуске **`dsh web`**.
   Если оба `MISSING` — остановись: профиль создаётся при первом старте DSH. Попроси
   владельца запустить DSH Desktop или `dsh web` и повторить. Установка самого DSH в
   эту задачу не входит.

2. В системе есть `bash` и `git`.

3. **pnpm.** Для DSH Desktop установщик берёт встроенный pnpm из
   `~/.dsh/dsh-runtimes/...`. У npm-установки (`dsh web`) этого каталога нет, поэтому
   проверь `command -v pnpm`; если пусто — поставь `npm install -g pnpm` (или
   `corepack enable pnpm`) и сообщи владельцу.

4. Репозиторий склонирован, и ты находишься в его корне (рядом лежит
   `dsh-desktop-addons/`).

## Шаг 0 — разведка (только чтение)

Выполни и сохрани вывод:

```bash
cd /path/to/harness            # корень клона репозитория
git rev-parse --short HEAD
ls -la "$HOME/.dsh"
for p in desktop web; do
  echo "--- $p ---"
  [ -f "$HOME/.dsh/profiles/$p/package.json" ] && cat "$HOME/.dsh/profiles/$p/package.json" || echo "NO_PROFILE"
  grep -n '@local/dsh-' "$HOME/.dsh/profiles/$p/package.json" 2>/dev/null || true
done
ls -la "$HOME/.dsh/local-plugins" 2>/dev/null || echo "NO_LOCAL_PLUGINS"
```

- Если плагинов нет ни в одном профиле — переходи к шагу 1.
- Если уже стоят — **не дублируй**: сравни версии (`git log --oneline -- dsh-desktop-addons/plugins`)
  и покажи владельцу, что отличается. Решение об обновлении — за ним.
- Выпиши, какие профили есть: от этого зависит, куда ставить. По умолчанию установщик
  ставит во все найденные.

## Шаг 1 — установка

Перед запуском спроси у владельца, нужны ли только UI-плагины или также персональные патчи
профилей (`profile/*/cordis.patch.yml` со списком моделей `opencode-go`) и `~/.dsh/AGENTS.md`.
Если у владельца уже настроен свой провайдер/модели — используй `SKIP_PROFILE_FILES=1`.

Из корня репозитория:

```bash
bash dsh-desktop-addons/install.sh
```

Скрипт:

1. копирует `plugins/*` в `~/.dsh/local-plugins`;
2. добавляет `link:`-зависимости и три bundle в `package.json` каждого выбранного
   профиля (по умолчанию — все найденные среди `desktop` и `web`);
3. копирует `cordis.patch.yml` профилей, `~/.dsh/cordis.patch.yml` и `~/.dsh/AGENTS.md` —
   с бэкапами `.bak-<дата-время>`;
4. запускает pnpm для каждого профиля, чтобы появились симлинки `node_modules/@local/*`.

Полезные варианты:

| Команда | Когда нужна |
|---|---|
| `PROFILES=web bash dsh-desktop-addons/install.sh` | Только web-профиль (например, сервер без DSH Desktop). |
| `PROFILES=desktop bash dsh-desktop-addons/install.sh` | Только DSH Desktop. |
| `SKIP_PROFILE_FILES=1 bash dsh-desktop-addons/install.sh` | На машине уже есть свои `cordis.patch.yml`: не трогать их, поставить только плагины. |
| `KEEP_HOME_AGENTS=1 bash dsh-desktop-addons/install.sh` | Сохранить существующий `~/.dsh/AGENTS.md`. |
| `DSH_HOME=/path/to/.dsh bash dsh-desktop-addons/install.sh` | Нестандартный каталог DSH. |
| `PLUGINS_DIR=/path/to/plugins bash dsh-desktop-addons/install.sh` | Плагины в другом месте. |

Ожидаемый успешный хвост вывода: `Готово. Профили: desktop web` (или один профиль).

Если скрипт упал с ошибкой pnpm — перезапусти DSH: при старте он доустанавливает
зависимости профиля. Если и это не помогло, установи pnpm (см. предусловия) и сообщи
владельцу.

## Шаг 2 — проверка

Выполни каждую команду для **каждого** установленного профиля `<p>` и приложи
фактический вывод. Пункт без доказательства — не PASS.

1. **Симлинки на месте:**

   ```bash
   ls -l "$HOME/.dsh/profiles/<p>/node_modules/@local/"
   ```

   Ожидание: три записи — `dsh-chat-rail`, `dsh-git-panel`, `dsh-session-cost`.

2. **Профиль подключает плагины:**

   ```bash
   grep -n '@local/dsh-' "$HOME/.dsh/profiles/<p>/package.json"
   ```

   Ожидание: шесть совпадений — три `link:`-зависимости и три bundle
   (`dsh-session-cost`, `dsh-git-panel`, `dsh-chat-rail`).

3. **Патч профиля содержит наши настройки** *(пропусти при `SKIP_PROFILE_FILES=1`)*:

   - для `desktop`:

     ```bash
     grep -n 'ui-chat\|agent-default-model\|permission' "$HOME/.dsh/profiles/desktop/cordis.patch.yml"
     ```

     Ожидание: строки `ui-chat`, `agent-default-model`, `permission` и `defaultPreset: workspace-write`.

   - для `web`:

     ```bash
     grep -n 'agent-default-model\|llm-pi-ai' "$HOME/.dsh/profiles/web/cordis.patch.yml"
     ```

     Ожидание: строки `agent-default-model` и `llm-pi-ai`.

4. **Home-патч на месте** *(пропусти при `SKIP_PROFILE_FILES=1`)*:

   ```bash
   grep -n 'preset-explore\|mcp-shadcn' "$HOME/.dsh/cordis.patch.yml"
   ```

   Ожидание: обе секции.

5. **Личные инструкции** *(пропусти при `SKIP_PROFILE_FILES=1` или `KEEP_HOME_AGENTS=1`)*:

   ```bash
   grep -n 'Talk to me in Russian' "$HOME/.dsh/AGENTS.md"
   ```

   Ожидание: строка найдена (если не использовался `KEEP_HOME_AGENTS=1`).

6. **DSH запускается с плагинами.** Попроси владельца перезапустить DSH Desktop или
   обновить страницу `dsh web` (или сделай это сам, если у тебя есть такая возможность).
   Проверь, что приложение поднялось без ошибок загрузки плагинов, затем визуально:

   - свернуть левую панель → появилась вертикальная рейка последних чатов;
   - правая панель, экран «Start» → карточка **Git**; в git-репозитории видны ветка,
     изменения и коммиты;
   - под композером → оценка расходов `≈ $0.00xx`.

   Если визуально проверить нельзя, честно пометь пункт «требует владельца», а не PASS.

7. **Секретов нет** в добавленных файлах:

   ```bash
   grep -RInE 'api[_-]?key\s*[:=]\s*["'"'"']|sk-[a-z0-9]{20,}|BEGIN .*PRIVATE KEY' \
     "$HOME/.dsh/local-plugins" dsh-desktop-addons || echo "NO_SECRETS"
   ```

## Шаг 3 — отчёт владельцу

Коротко, в чат:

- какие профили найдены и в какие установлено, куда и с какими бэкапами (`*.bak-*`);
- таблица PASS/FAIL по пунктам шага 2 с выводом команд;
- что осталось на владельца: перезапуск DSH Desktop / обновление страницы `dsh web`,
  проверка визуальных признаков, ключ провайдера;
- если что-то пропущено — почему.

## Откат

Все заменённые файлы лежат рядом с оригиналом как `<имя>.bak-<дата-время>`.

```bash
# вернуть конкретный файл в профиле <p>
cp -a "$HOME/.dsh/profiles/<p>/package.json.bak-20261130-120000" \
      "$HOME/.dsh/profiles/<p>/package.json"

# убрать плагины
rm -rf "$HOME/.dsh/local-plugins/dsh-chat-rail" \
       "$HOME/.dsh/local-plugins/dsh-git-panel" \
       "$HOME/.dsh/local-plugins/dsh-session-cost"
```

Затем убери `@local/dsh-*` из `dependencies` и `dsh.profile.bundles` в
`~/.dsh/profiles/<p>/package.json` (во всех установленных профилях) и перезапусти DSH.
`rm -rf` — только по этим трём путям, которые создал установщик.

## Ограничения

- **Безопасный пресет по умолчанию в `desktop`:** в `profile/desktop/cordis.patch.yml`
  стоит `defaultPreset: workspace-write` (`approval: ask`). Режим `danger-full-access`
  оставлен в списке пресетов — при необходимости владелец может выбрать его в интерфейсе DSH.
- **Ключ провайдера не переносится.** В `profile/*/cordis.patch.yml` указана только
  переменная `OPENCODE_GO_API_KEY`. Если на новой машине другой провайдер или модели —
  поправь патч после установки и скажи владельцу.
- **pnpm для web.** DSH из npm не содержит runtime-каталога с pnpm; установщик ищет
  pnpm в `PATH`. Это единственное отличие web-профиля от desktop на уровне установки.
- **`gh` CLI опционален.** Без него Git-панель работает, но счётчики открытых issue/PR
  не показываются.
- **Плагины кроссплатформенные:** Git вызывается через `execFile('git', ...)`, Windows-команд
  в коде нет. Проверены на DSH Desktop 44.7.0 (Windows) и на `dsh web` 0.2.2-rc.5 (Linux).
- **`install.ps1` — только для Windows.** На Fedora используй `install.sh`. Windows
  поддерживает и `web`-профиль (`-Profiles web`), но связка Windows+web на живом
  окружении не проверялась.
