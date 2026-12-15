# Установка DSH UI Add-ons

Переносит доработки интерфейса **DSH Desktop** и **`dsh web`** на другую машину:
рейку чатов, Git-панель и счётчик расходов сессии.

Если установку выполняет **агент**, ему предназначена отдельная пошаговая инструкция:
[INSTALL-AGENT.md](INSTALL-AGENT.md) — с разведкой, проверками PASS/FAIL и откатом.

## Предусловия

- **DSH Desktop** или CLI `dsh` с командой `dsh web`, хотя бы раз запущенный: при первом
  старте создаётся профиль `~/.dsh/profiles/desktop` или `~/.dsh/profiles/web`.
  Проверено на DSH Desktop **44.7.0** (Windows) и на `dsh web` **0.2.2-rc.5** (Linux).
- ОС: **Windows** (PowerShell 5.1+) или **Linux** (Fedora, `bash`).
- Репозиторий склонирован целиком (нужна только папка `dsh-desktop-addons`).
- `pnpm` в `PATH`, если DSH поставлен из npm (`dsh web`): у него нет каталога
  `~/.dsh/dsh-runtimes`, откуда установщик берёт встроенный pnpm. Ставится командой
  `npm install -g pnpm`. Для DSH Desktop pnpm не нужен — он лежит в runtime.

## Быстрый путь

### Windows

Из корня репозитория:

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\dsh-desktop-addons\install.ps1
```

### Fedora / Linux

Из корня репозитория:

```bash
bash dsh-desktop-addons/install.sh
```

Оба скрипта:

1. копируют `plugins/*` в `~/.dsh/local-plugins`;
2. подключают три `link:`-зависимости и три bundle в `package.json` **каждого
   выбранного профиля** — по умолчанию во все найденные среди `desktop` и `web`;
3. заменяют `cordis.patch.yml` выбранных профилей, `~/.dsh/cordis.patch.yml` и
   `~/.dsh/AGENTS.md` — с бэкапами (для установки **только UI-плагинов** без персональных
   моделей и правил используйте `SKIP_PROFILE_FILES=1` / `-SkipProfileFiles`; в
   `profile/desktop/cordis.patch.yml` по умолчанию активен безопасный пресет
   `workspace-write` с подтверждением команд);
4. запускают pnpm для каждого профиля, чтобы появились симлинки `node_modules/@local/*`.

После успеха перезапустите DSH Desktop; для `dsh web` обновите страницу в браузере.

Полезные параметры:

| Windows | Linux (переменная) | Назначение |
|---|---|---|
| `-DshHome <путь>` | `DSH_HOME=<путь>` | Другой каталог DSH (по умолчанию `~/.dsh`). |
| `-Profiles desktop,web` | `PROFILES=desktop,web` | Профили для установки. По умолчанию — все найденные. |
| `-PluginsDir <путь>` | `PLUGINS_DIR=<путь>` | Куда копировать плагины (по умолчанию `<DSH_HOME>/local-plugins`). |
| `-SkipProfileFiles` | `SKIP_PROFILE_FILES=1` | Не трогать `cordis.patch.yml` профилей и home-файлы: только плагины и `package.json`. |
| `-KeepHomeAgents` | `KEEP_HOME_AGENTS=1` | Не перезаписывать `~/.dsh/AGENTS.md`. |

Примеры:

```bash
# только профиль web (например, на сервере без DSH Desktop)
PROFILES=web bash dsh-desktop-addons/install.sh

# оба профиля, свои настройки не трогать
PROFILES="desktop web" SKIP_PROFILE_FILES=1 KEEP_HOME_AGENTS=1 bash dsh-desktop-addons/install.sh
```

```powershell
# только web-профиль
.\dsh-desktop-addons\install.ps1 -Profiles web

# свой каталог DSH
.\dsh-desktop-addons\install.ps1 -DshHome D:\dsh -Profiles desktop,web
```

## Ручная установка

Если скрипт не подходит или профиль уже сильно настроен. Ниже `<профиль>` — это
`desktop` (DSH Desktop) или `web` (`dsh web`).

### Windows

1. Скопируйте папки из `plugins/` в `%USERPROFILE%\.dsh\local-plugins\`.
2. В `%USERPROFILE%\.dsh\profiles\<профиль>\package.json` добавьте зависимости:

   ```json
   "@local/dsh-chat-rail": "link:../../local-plugins/dsh-chat-rail",
   "@local/dsh-git-panel": "link:../../local-plugins/dsh-git-panel",
   "@local/dsh-session-cost": "link:../../local-plugins/dsh-session-cost"
   ```

   и bundles (порядок важен: после базовых):

   ```json
   "bundles": [
     "@deepseek-ai/dsh-base",
     "@deepseek-ai/dsh-web-app",
     "@local/dsh-session-cost",
     "@local/dsh-git-panel",
     "@local/dsh-chat-rail"
   ]
   ```

   Готовый пример — `profile/<профиль>/package.template.json`.
3. Поставьте зависимости профиля. Встроенный pnpm лежит в
   `%USERPROFILE%\.dsh\dsh-runtimes\<runtime>\dependencies\pnpm\bin\pnpm.mjs`,
   node — рядом в `...\dependencies\node\bin\node.exe`:

   ```powershell
   & "$env:USERPROFILE\.dsh\dsh-runtimes\dsh-primary-runtime\dependencies\node\bin\node.exe" `
     "$env:USERPROFILE\.dsh\dsh-runtimes\dsh-primary-runtime\dependencies\pnpm\bin\pnpm.mjs" `
     install --dir "$env:USERPROFILE\.dsh\profiles\<профиль>"
   ```

   Если runtime называется иначе, подставьте свой путь. Для профиля `web` на
   npm-установке каталога runtime нет — используйте pnpm из `PATH`:

   ```powershell
   pnpm install --dir "$env:USERPROFILE\.dsh\profiles\web"
   ```

4. Скопируйте `profile/<профиль>/cordis.patch.yml` в
   `%USERPROFILE%\.dsh\profiles\<профиль>\cordis.patch.yml` (предварительно сохраните
   старый). Затем `home/cordis.patch.yml` → `~/.dsh/cordis.patch.yml` и
   `home/AGENTS.md` → `~/.dsh/AGENTS.md`, если они нужны.
5. Перезапустите DSH Desktop или обновите страницу `dsh web`.

### Linux (Fedora)

1. Скопируйте плагины:

   ```bash
   mkdir -p ~/.dsh/local-plugins
   cp -a dsh-desktop-addons/plugins/* ~/.dsh/local-plugins/
   ```

2. Добавьте зависимости и bundles в `~/.dsh/profiles/<профиль>/package.json` — те же
   три `link:../../local-plugins/...` и три bundle, что и в Windows-варианте.
   Готовый пример: `profile/<профиль>/package.template.json`.
3. Поставьте зависимости профиля. Для DSH Desktop — встроенным pnpm:

   ```bash
   NODE_BIN="$(find ~/.dsh/dsh-runtimes -path '*/dependencies/node/bin/node' -type f -print -quit)"
   PNPM_BIN="$(find ~/.dsh/dsh-runtimes -path '*/dependencies/pnpm/bin/pnpm.mjs' -type f -print -quit)"
   "$NODE_BIN" "$PNPM_BIN" install --dir ~/.dsh/profiles/desktop
   ```

   Для профиля `web` на npm-установке runtime нет — pnpm из `PATH`:

   ```bash
   pnpm install --dir ~/.dsh/profiles/web
   ```

4. Скопируйте `profile/<профиль>/cordis.patch.yml` в
   `~/.dsh/profiles/<профиль>/cordis.patch.yml` (предварительно сохраните старый), затем
   `home/cordis.patch.yml` → `~/.dsh/cordis.patch.yml` и `home/AGENTS.md` →
   `~/.dsh/AGENTS.md`, если они нужны.
5. Перезапустите DSH Desktop или обновите страницу `dsh web`.

## Как это устроено

DSH собирает профиль из bundle-плагинов, перечисленных в `dsh.profile.bundles`.
Профили `desktop` и `web` используют один и тот же стек клиентских пакетов
(`@deepseek-ai/dsh-web-app`), поэтому плагины работают в обоих: у пакетов в манифесте
стоит `"client": { "platform": "web" }`. Каждый локальный плагин — обычный пакет
с `dsh.bundle.patch`, который вставляет себя в дерево через `cordis.patch.yml`.
Клиентская половина (`client.js`) регистрируется через `window.__ModuleLoader__`
и цепляется к точкам расширения:

- `dsh-chat-rail` → `@deepseek-ai/dsh-client-ui-layout` и
  `@deepseek-ai/dsh-client-ui-workspace` (оверлей у левой панели);
- `dsh-git-panel` → `@deepseek-ai/dsh-client-ui-sidebar-right` (карточка Start-guide
  и вкладка);
- `dsh-session-cost` → `@deepseek-ai/dsh-client-ui-conversation` (док композера).

## Проверка после установки

Для DSH Desktop и для `dsh web` признаки одинаковые:

1. DSH запущен, ошибок загрузки плагинов нет.
2. Сверните левую панель — появилась вертикальная рейка последних чатов.
3. В правой панели на экране «Start» видна карточка **Git**; в Git-репозитории она
   показывает ветку, изменения и коммиты.
4. Под композером видна оценка расходов вида `≈ $0.0042`.
5. В `~/.dsh/profiles/<профиль>/node_modules/@local/` есть три симлинка.

## Откат

Все заменяемые файлы сохраняются как `<имя>.bak-<yyyyMMdd-HHmmss>` рядом с оригиналом.
Верните нужный бэкап, удалите плагины из `~/.dsh/local-plugins` и перезапустите DSH
(для web — обновите страницу). `install.ps1` и `install.sh` создают одинаковые бэкапы,
поэтому шаги отката совпадают для Windows и Fedora.
