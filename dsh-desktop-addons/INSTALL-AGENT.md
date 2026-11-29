# Перенос доработок DSH Desktop на Fedora — инструкция для агента

Ты — AI-агент на новом ноутбуке с **Fedora**. Владелец переносит сюда доработки интерфейса
**DeepSeek Harness (DSH) Desktop** из этого репозитория. Установи их, не потеряв того, что
уже настроено, и докажи результат проверками.

Работай по шагам. Не перезаписывай чужие настройки молча: у установщика есть бэкапы и
флаги, а в конце — обязательный отчёт PASS/FAIL с выводом команд.

## Что переносится

- `plugins/dsh-chat-rail` — рейка недавних чатов у свёрнутого левого меню.
- `plugins/dsh-git-panel` — карточка Git в правой панели: ветка, изменения, коммиты.
- `plugins/dsh-session-cost` — оценка расходов сессии под композером.
- `profile/desktop/cordis.patch.yml` — настройки профиля `desktop` (UI, модели, разрешения).
- `home/cordis.patch.yml` — машинный патч `~/.dsh/cordis.patch.yml` (пресет Explore,
  выключенный MCP `shadcn`).
- `home/AGENTS.md` — личные инструкции агента (`~/.dsh/AGENTS.md`).

## Предусловия

1. **DSH Desktop установлен и хотя бы раз запускался.** Проверь:

   ```bash
   test -f "$HOME/.dsh/profiles/desktop/package.json" && echo PROFILE_OK || echo PROFILE_MISSING
   ```

   Если `PROFILE_MISSING` — остановись: профиль создаётся при первом старте DSH. Попроси
   владельца запустить DSH Desktop и повторить. Установка самого DSH в эту задачу не входит.

2. В системе есть `bash` и `git`. Node и pnpm искать не нужно — установщик берёт их из
   runtime DSH (`~/.dsh/dsh-runtimes/...`), а PATH использует только как запасной вариант.

3. Репозиторий склонирован, и ты находишься в его корне (рядом лежит `dsh-desktop-addons/`).

## Шаг 0 — разведка (только чтение)

Выполни и сохрани вывод:

```bash
cd /path/to/harness            # корень клона репозитория
git rev-parse --short HEAD
ls -la "$HOME/.dsh"
cat "$HOME/.dsh/profiles/desktop/package.json"
ls -la "$HOME/.dsh/local-plugins" 2>/dev/null || echo "NO_LOCAL_PLUGINS"
```

Проверь, не стоят ли плагины уже:

```bash
grep -n '@local/dsh-' "$HOME/.dsh/profiles/desktop/package.json" || true
```

- Если плагинов нет — переходи к шагу 1.
- Если уже стоят — **не дублируй**: сравни версии (`git log --oneline -- dsh-desktop-addons/plugins`)
  и покажи владельцу, что отличается. Решение об обновлении — за ним.

## Шаг 1 — установка

Из корня репозитория:

```bash
bash dsh-desktop-addons/install.sh
```

Скрипт:

1. копирует `plugins/*` в `~/.dsh/local-plugins`;
2. добавляет `link:`-зависимости и три bundle в `~/.dsh/profiles/desktop/package.json`;
3. копирует `cordis.patch.yml` профиля, `~/.dsh/cordis.patch.yml` и `~/.dsh/AGENTS.md` —
   с бэкапами `.bak-<дата-время>`;
4. запускает встроенный pnpm, чтобы появились симлинки `node_modules/@local/*`.

Полезные варианты:

| Команда | Когда нужна |
|---|---|
| `SKIP_PROFILE_FILES=1 bash dsh-desktop-addons/install.sh` | На ноуте уже есть свои `cordis.patch.yml`: не трогать их, поставить только плагины. |
| `KEEP_HOME_AGENTS=1 bash dsh-desktop-addons/install.sh` | Сохранить существующий `~/.dsh/AGENTS.md`. |
| `DSH_HOME=/path/to/.dsh bash dsh-desktop-addons/install.sh` | Нестандартный каталог DSH. |
| `PLUGINS_DIR=/path/to/plugins bash dsh-desktop-addons/install.sh` | Плагины в другом месте. |

Ожидаемый успешный хвост вывода: `Готово. Перезапусти DSH Desktop.`

Если скрипт упал с ошибкой pnpm — перезапусти DSH Desktop: при старте он доустанавливает
зависимости профиля. Если и это не помогло, установи pnpm вручную (см. `INSTALL.md`,
раздел «Ручная установка (Linux)») и сообщи владельцу.

## Шаг 2 — проверка

Выполни каждую команду и приложи фактический вывод. Пункт без доказательства — не PASS.

1. **Симлинки на месте:**

   ```bash
   ls -l "$HOME/.dsh/profiles/desktop/node_modules/@local/"
   ```

   Ожидание: три записи — `dsh-chat-rail`, `dsh-git-panel`, `dsh-session-cost`.

2. **Профиль подключает плагины:**

   ```bash
   grep -n '@local/dsh-' "$HOME/.dsh/profiles/desktop/package.json"
   ```

   Ожидание: шесть совпадений — три `link:`-зависимости и три bundle
   (`dsh-session-cost`, `dsh-git-panel`, `dsh-chat-rail`).

3. **Патч профиля содержит наши настройки:**

   ```bash
   grep -n 'ui-chat\|agent-default-model\|permission' "$HOME/.dsh/profiles/desktop/cordis.patch.yml"
   ```

   Ожидание: строки с `ui-chat`, `agent-default-model`, `permission` (если не использовался
   `SKIP_PROFILE_FILES=1`).

4. **Home-патч на месте:**

   ```bash
   grep -n 'preset-explore\|mcp-shadcn' "$HOME/.dsh/cordis.patch.yml"
   ```

   Ожидание: обе секции (если не использовался `SKIP_PROFILE_FILES=1`).

5. **Личные инструкции:**

   ```bash
   grep -n 'Talk to me in Russian' "$HOME/.dsh/AGENTS.md"
   ```

   Ожидание: строка найдена (если не использовался `KEEP_HOME_AGENTS=1`).

6. **DSH запускается с плагинами.** Попроси владельца перезапустить DSH Desktop (или
   перезапусти сам, если у тебя есть такая возможность). Проверь, что приложение поднялось
   без ошибок загрузки плагинов, затем визуально:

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

- что установлено, куда и с какими бэкапами (`*.bak-*`);
- таблица PASS/FAIL по пунктам шага 2 с выводом команд;
- что осталось на владельца: перезапуск DSH, проверка визуальных признаков, ключ
  провайдера;
- если что-то пропущено — почему.

## Откат

Все заменённые файлы лежат рядом с оригиналом как `<имя>.bak-<дата-время>`.

```bash
# вернуть конкретный файл
cp -a "$HOME/.dsh/profiles/desktop/package.json.bak-20261130-120000" \
      "$HOME/.dsh/profiles/desktop/package.json"

# убрать плагины
rm -rf "$HOME/.dsh/local-plugins/dsh-chat-rail" \
       "$HOME/.dsh/local-plugins/dsh-git-panel" \
       "$HOME/.dsh/local-plugins/dsh-session-cost"
```

Затем убери `@local/dsh-*` из `dependencies` и `dsh.profile.bundles` в
`~/.dsh/profiles/desktop/package.json` и перезапусти DSH. `rm -rf` — только по этим трём
путям, которые создал установщик.

## Ограничения

- **Ключ провайдера не переносится.** В `profile/desktop/cordis.patch.yml` указана только
  переменная `OPENCODE_GO_API_KEY`. Если на новом ноуте другой провайдер или модели —
  поправь патч после установки и скажи владельцу.
- **`gh` CLI опционален.** Без него Git-панель работает, но счётчики открытых issue/PR
  не показываются.
- **Плагины кроссплатформенные:** Git вызывается через `execFile('git', ...)`, Windows-команд
  в коде нет. Проверены на DSH Desktop 44.7.0 (Windows); на Fedora проверка — пункт 6.
- **`install.ps1` — только для Windows.** На Fedora используй `install.sh`.
