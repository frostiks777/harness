#!/usr/bin/env bash
# Переносит доработки интерфейса DSH Desktop на Linux (проверено на Fedora).
#
# Копирует плагины в ~/.dsh/local-plugins, подключает их в профиле desktop,
# ставит зависимости встроенным pnpm из DSH runtime и копирует настройки
# профиля и home-патч. Все заменяемые файлы сохраняются с суффиксом
# .bak-<дата-время>.
#
# Переменные окружения:
#   DSH_HOME            каталог DSH (по умолчанию ~/.dsh)
#   PLUGINS_DIR         куда копировать плагины (по умолчанию <DSH_HOME>/local-plugins)
#   SKIP_PROFILE_FILES  =1 — не трогать cordis.patch.yml профиля и home-файлы
#   KEEP_HOME_AGENTS    =1 — не перезаписывать ~/.dsh/AGENTS.md
#
# Запуск: bash dsh-desktop-addons/install.sh

set -euo pipefail

DSH_HOME="${DSH_HOME:-$HOME/.dsh}"
PLUGINS_DIR="${PLUGINS_DIR:-$DSH_HOME/local-plugins}"
PROFILE_DIR="$DSH_HOME/profiles/desktop"
PROFILE_PKG="$PROFILE_DIR/package.json"
REPO_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
SOURCE_PLUGINS="$REPO_DIR/plugins"

log() { printf '\n==> %s\n' "$*"; }
warn() { printf 'WARN: %s\n' "$*" >&2; }
die() { printf 'ОШИБКА: %s\n' "$*" >&2; exit 1; }

backup_file() {
    local path="$1"
    if [ -e "$path" ]; then
        local stamp
        stamp="$(date +%Y%m%d-%H%M%S)"
        cp -a "$path" "$path.bak-$stamp"
        printf '    бэкап: %s.bak-%s\n' "$path" "$stamp"
    fi
}

# node и pnpm живут внутри runtime DSH; PATH — запасной вариант.
find_node() {
    if [ -n "${DSH_NODE:-}" ] && [ -x "$DSH_NODE" ]; then
        printf '%s\n' "$DSH_NODE"
        return
    fi
    local candidate
    candidate="$(find -L "$DSH_HOME/dsh-runtimes" -path '*/dependencies/node/bin/node' -type f -print -quit 2>/dev/null || true)"
    if [ -n "$candidate" ]; then
        printf '%s\n' "$candidate"
        return
    fi
    command -v node || true
}

find_pnpm() {
    if [ -n "${DSH_PNPM:-}" ] && [ -f "$DSH_PNPM" ]; then
        printf '%s\n' "$DSH_PNPM"
        return
    fi
    local candidate
    candidate="$(find -L "$DSH_HOME/dsh-runtimes" -path '*/dependencies/pnpm/bin/pnpm.mjs' -type f -print -quit 2>/dev/null || true)"
    if [ -n "$candidate" ]; then
        printf '%s\n' "$candidate"
        return
    fi
    command -v pnpm || true
}

[ -d "$SOURCE_PLUGINS" ] || die "нет папки plugins рядом со скриптом: $SOURCE_PLUGINS"
[ -f "$PROFILE_PKG" ] || die "нет профиля desktop: $PROFILE_PKG. Запусти DSH Desktop хотя бы раз и повтори."

NODE_BIN="$(find_node)"
PNPM_BIN="$(find_pnpm)"
[ -n "$NODE_BIN" ] || die "не найден node ни в runtime DSH, ни в PATH."

log "Копирую плагины в $PLUGINS_DIR"
mkdir -p "$PLUGINS_DIR"
for name in dsh-session-cost dsh-git-panel dsh-chat-rail; do
    src="$SOURCE_PLUGINS/$name"
    dst="$PLUGINS_DIR/$name"
    [ -d "$src" ] || die "нет исходного плагина: $src"
    if [ -e "$dst" ]; then
        stamp="$(date +%Y%m%d-%H%M%S)"
        mv "$dst" "$dst.old-$stamp"
        printf '    прежняя версия %s -> %s.old-%s\n' "$name" "$dst" "$stamp"
    fi
    cp -a "$src" "$dst"
    printf '    %s\n' "$name"
done

log "Подключаю плагины в профиле desktop"
backup_file "$PROFILE_PKG"
"$NODE_BIN" - "$PROFILE_PKG" "$PLUGINS_DIR" <<'NODE'
const fs = require('node:fs');
const path = require('node:path');

const [pkgPath, pluginsDir] = process.argv.slice(2);
const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
const names = ['dsh-session-cost', 'dsh-git-panel', 'dsh-chat-rail'];

pkg.dependencies = pkg.dependencies ?? {};
for (const name of names) {
  const id = '@local/' + name;
  const target = path.join(pluginsDir, name).replace(/\\/g, '/');
  pkg.dependencies[id] = 'link:' + target;
  console.log('    зависимость ' + id);
}

pkg.dsh = pkg.dsh ?? {};
pkg.dsh.profile = pkg.dsh.profile ?? {};
const bundles = Array.isArray(pkg.dsh.profile.bundles) ? pkg.dsh.profile.bundles : [];
for (const name of names) {
  const id = '@local/' + name;
  if (!bundles.includes(id)) {
    bundles.push(id);
    console.log('    bundle ' + id);
  }
}
pkg.dsh.profile.bundles = bundles;

fs.writeFileSync(pkgPath, JSON.stringify(pkg, null, 2) + '\n');
NODE

if [ "${SKIP_PROFILE_FILES:-0}" != "1" ]; then
    log "Копирую настройки профиля и home-патч"
    backup_file "$PROFILE_DIR/cordis.patch.yml"
    cp -a "$REPO_DIR/profile/desktop/cordis.patch.yml" "$PROFILE_DIR/cordis.patch.yml"
    printf '    profile/desktop/cordis.patch.yml\n'

    backup_file "$DSH_HOME/cordis.patch.yml"
    cp -a "$REPO_DIR/home/cordis.patch.yml" "$DSH_HOME/cordis.patch.yml"
    printf '    ~/.dsh/cordis.patch.yml\n'

    if [ "${KEEP_HOME_AGENTS:-0}" != "1" ]; then
        backup_file "$DSH_HOME/AGENTS.md"
        cp -a "$REPO_DIR/home/AGENTS.md" "$DSH_HOME/AGENTS.md"
        printf '    ~/.dsh/AGENTS.md\n'
    fi
fi

log "Ставлю зависимости профиля (встроенный pnpm)"
if [ -n "$PNPM_BIN" ]; then
    if [[ "$PNPM_BIN" == *.mjs ]]; then
        "$NODE_BIN" "$PNPM_BIN" install --dir "$PROFILE_DIR"
    else
        "$PNPM_BIN" install --dir "$PROFILE_DIR"
    fi
else
    warn "pnpm из runtime DSH не найден. Перезапусти DSH Desktop — он доустановит зависимости профиля сам."
    warn "Если плагины не появились, выполни pnpm install в: $PROFILE_DIR"
fi

log "Проверка"
missing=0
for name in dsh-session-cost dsh-git-panel dsh-chat-rail; do
    link="$PROFILE_DIR/node_modules/@local/$name"
    if [ -e "$link" ]; then
        printf '    @local/%s на месте\n' "$name"
    else
        warn "нет ссылки: $link"
        missing=1
    fi
done

if [ "$missing" -eq 0 ]; then
    printf '\nГотово. Перезапусти DSH Desktop.\n'
    printf 'Ожидаемо: рейка чатов у свёрнутого левого меню, карточка Git справа,\n'
    printf 'оценка расходов под композером.\n'
else
    printf '\nУстановка завершена с предупреждениями: перезапусти DSH и проверь ссылки.\n'
    exit 1
fi
