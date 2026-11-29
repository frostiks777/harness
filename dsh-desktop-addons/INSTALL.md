# Установка DSH Desktop Add-ons

Перенос доработок интерфейса DSH Desktop на другой ноутбук.

Если установку выполняет **агент**, ему предназначена отдельная пошаговая инструкция:
[INSTALL-AGENT.md](INSTALL-AGENT.md) — с разведкой, проверками PASS/FAIL и откатом.

## Предусловия

- **DSH Desktop** установлен и хотя бы раз запущен. Проверено на версии **44.7.0**.
- ОС: **Windows** (PowerShell 5.1+) или **Linux** (Fedora, `bash`).
- Репозиторий склонирован целиком (нужна только папка `dsh-desktop-addons`).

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
2. добавляют три `link:`-зависимости и три bundle в `~/.dsh/profiles/desktop/package.json`;
3. заменяют `cordis.patch.yml` профиля `desktop`, `~/.dsh/cordis.patch.yml` и
   `~/.dsh/AGENTS.md` — с бэкапами;
4. запускают встроенный pnpm из DSH runtime, чтобы появились симлинки
   `node_modules/@local/*`.

После успеха перезапустите DSH Desktop.

Полезные параметры:

| Windows | Linux (переменная) | Назначение |
|---|---|---|
| `-DshHome <путь>` | `DSH_HOME=<путь>` | Другой каталог DSH (по умолчанию `~/.dsh`). |
| `-PluginsDir <путь>` | `PLUGINS_DIR=<путь>` | Куда копировать плагины (по умолчанию `<DSH_HOME>/local-plugins`). |
| `-SkipProfileFiles` | `SKIP_PROFILE_FILES=1` | Не трогать `cordis.patch.yml` профиля и home-файлы: только плагины и `package.json`. |
| `-KeepHomeAgents` | `KEEP_HOME_AGENTS=1` | Не перезаписывать `~/.dsh/AGENTS.md`. |

## Ручная установка

Если скрипт не подходит или профиль уже сильно настроен.

### Windows

1. Скопируйте папки из `plugins/` в `%USERPROFILE%\.dsh\local-plugins\`.
2. В `%USERPROFILE%\.dsh\profiles\desktop\package.json` добавьте зависимости:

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

   Готовый пример — `profile/desktop/package.template.json`.
3. Поставьте зависимости профиля. Встроенный pnpm лежит в
   `%USERPROFILE%\.dsh\dsh-runtimes\<runtime>\dependencies\pnpm\bin\pnpm.mjs`,
   node — рядом в `...\dependencies\node\bin\node.exe`:

   ```powershell
   & "$env:USERPROFILE\.dsh\dsh-runtimes\dsh-primary-runtime\dependencies\node\bin\node.exe" `
     "$env:USERPROFILE\.dsh\dsh-runtimes\dsh-primary-runtime\dependencies\pnpm\bin\pnpm.mjs" `
     install --dir "$env:USERPROFILE\.dsh\profiles\desktop"
   ```

   Если каталог runtime называется иначе, подставьте свой.
4. Скопируйте `profile/desktop/cordis.patch.yml` в
   `%USERPROFILE%\.dsh\profiles\desktop\cordis.patch.yml` (предварительно сохраните
   старый файл). То же — для `home/cordis.patch.yml` и `home/AGENTS.md`, если они нужны.
5. Перезапустите DSH Desktop.

### Linux (Fedora)

1. Скопируйте плагины:

   ```bash
   mkdir -p ~/.dsh/local-plugins
   cp -a dsh-desktop-addons/plugins/* ~/.dsh/local-plugins/
   ```

2. Добавьте зависимости и bundles в `~/.dsh/profiles/desktop/package.json` — те же
   три `link:../../local-plugins/...` и три bundle, что и в Windows-варианте.
   Готовый пример: `profile/desktop/package.template.json`.
3. Поставьте зависимости профиля встроенным pnpm:

   ```bash
   NODE_BIN="$(find ~/.dsh/dsh-runtimes -path '*/dependencies/node/bin/node' -type f -print -quit)"
   PNPM_BIN="$(find ~/.dsh/dsh-runtimes -path '*/dependencies/pnpm/bin/pnpm.mjs' -type f -print -quit)"
   "$NODE_BIN" "$PNPM_BIN" install --dir ~/.dsh/profiles/desktop
   ```

   Если runtime называется иначе, подставьте свой путь.
4. Скопируйте `profile/desktop/cordis.patch.yml` в
   `~/.dsh/profiles/desktop/cordis.patch.yml` (предварительно сохраните старый), затем
   `home/cordis.patch.yml` → `~/.dsh/cordis.patch.yml` и `home/AGENTS.md` →
   `~/.dsh/AGENTS.md`, если они нужны.
5. Перезапустите DSH Desktop.

## Как это устроено

DSH собирает профиль из bundle-плагинов, перечисленных в `dsh.profile.bundles`.
Каждый локальный плагин — обычный пакет с `dsh.bundle.patch`, который вставляет себя
в дерево через `cordis.patch.yml`. Клиентская половина (`client.js`) регистрируется
через `window.__ModuleLoader__` и цепляется к точкам расширения:

- `dsh-chat-rail` → `@deepseek-ai/dsh-client-ui-layout` и
  `@deepseek-ai/dsh-client-ui-workspace` (оверлей у левой панели);
- `dsh-git-panel` → `@deepseek-ai/dsh-client-ui-sidebar-right` (карточка Start-guide
  и вкладка);
- `dsh-session-cost` → `@deepseek-ai/dsh-client-ui-conversation` (док композера).

## Проверка после установки

1. DSH перезапущен, ошибок загрузки плагинов нет.
2. Сверните левую панель — появилась вертикальная рейка последних чатов.
3. В правой панели на экране «Start» видна карточка **Git**; в Git-репозитории она
   показывает ветку, изменения и коммиты.
4. Под композером видна оценка расходов вида `≈ $0.0042`.
5. В `~/.dsh/profiles/desktop/node_modules/@local/` есть три симлинка.

## Откат

Все заменяемые файлы сохраняются как `<имя>.bak-<yyyyMMdd-HHmmss>` рядом с оригиналом.
Верните нужный бэкап, удалите плагины из `~/.dsh/local-plugins` и перезапустите DSH.
`install.ps1` и `install.sh` создают одинаковые бэкапы, поэтому шаги отката совпадают
для Windows и Fedora.
