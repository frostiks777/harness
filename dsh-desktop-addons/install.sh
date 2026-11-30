#!/usr/bin/env bash
# Ставит UI-плагины DSH (рейка чатов, Git-панель, расход сессии) в профили DSH:
# desktop (DSH Desktop) и web (`dsh web`). По умолчанию — во все найденные.
#
# Копирует плагины в ~/.dsh/local-plugins, добавляет link:-зависимости и bundle
# в package.json каждого профиля, ставит зависимости встроенным pnpm из runtime
# DSH (или pnpm из PATH), копирует настройки профилей и home-патч. Все заменяемые
# файлы сохраняются с суффиксом .bak-<дата-время>.
#
# Переменные окружения:
#   DSH_HOME            каталог DSH (по умолчанию ~/.dsh)
#   PROFILES            профили через запятую или пробел: desktop, web.
#                       По умолчанию — все существующие среди desktop и web.
#   PLUGINS_DIR         куда копировать плагины (по умолчанию <DSH_HOME>/local-plugins)
#   SKIP_PROFILE_FILES  =1 — не трогать cordis.patch.yml профилей и home-файлы
#   KEEP_HOME_AGENTS    =1 — не перезаписывать ~/.dsh/AGENTS.md
#
# Запуск: bash dsh-desktop-addons/install.sh

set -euo pipefail

DSH_HOME="${DSH_HOME:-$HOME/.dsh}"
PLUGINS_DIR="${PLUGINS_DIR:-$DSH_HOME/local-plugins}"
REPO_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
SOURCE_PLUGINS="$REPO_DIR/plugins"
SUPPORTED_PROFILES="desktop web"
PLUGIN_NAMES="dsh-session-cost dsh-git-panel dsh-chat-rail"

log() { printf '\n==> %s\n' "$*"; }
warn() { printf 'WARN: %s\n' "$*" >&2; }
die() { printf 'ОШИБКА: %s\n' "$*" >&2; exit 1; }

profile_dir() { printf '%s/profiles/%s' "$DSH_HOME" "$1"; }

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

# Профили: явный список из PROFILES или все найденные среди поддерживаемых.
PROFILE_LIST=()
resolve_profiles() {
    local profile
    if [ -n "${PROFILES:-}" ]; then
        for profile in ${PROFILES//,/ }; do
            case " $SUPPORTED_PROFILES " in
                *" $profile "*) ;;
                *) die "неизвестный профиль «$profile»; поддерживаются: $SUPPORTED_PROFILES" ;;
            esac
            [ -f "$(profile_dir "$profile")/package.json" ] \
                || die "нет профиля $profile: $(profile_dir "$profile")/package.json — запусти DSH ($profile) хотя бы раз и повтори."
            PROFILE_LIST+=("$profile")
        done
    else
        for profile in $SUPPORTED_PROFILES; do
            if [ -f "$(profile_dir "$profile")/package.json" ]; then
                PROFILE_LIST+=("$profile")
            fi
        done
        if [ "${#PROFILE_LIST[@]}" -eq 0 ]; then
            die "не найден ни один профиль DSH (desktop/web) в $DSH_HOME/profiles — запусти DSH Desktop или \`dsh web\` хотя бы раз и повтори."
        fi
    fi
}

[ -d "$SOURCE_PLUGINS" ] || die "нет папки plugins рядом со скриптом: $SOURCE_PLUGINS"

resolve_profiles

NODE_BIN="$(find_node)"
PNPM_BIN="$(find_pnpm)"
[ -n "$NODE_BIN" ] || die "не найден node ни в runtime DSH, ни в PATH."

log "Профили: ${PROFILE_LIST[*]}"

log "Копирую плагины в $PLUGINS_DIR"
mkdir -p "$PLUGINS_DIR"
for name in $PLUGIN_NAMES; do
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

for profile in "${PROFILE_LIST[@]}"; do
    dir="$(profile_dir "$profile")"
    log "Подключаю плагины в профиле $profile"
    backup_file "$dir/package.json"
    "$NODE_BIN" - "$dir/package.json" "$PLUGINS_DIR" <<'NODE'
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
done

if [ "${SKIP_PROFILE_FILES:-0}" != "1" ]; then
    log "Копирую настройки профилей и home-патч"
    for profile in "${PROFILE_LIST[@]}"; do
        dir="$(profile_dir "$profile")"
        src="$REPO_DIR/profile/$profile/cordis.patch.yml"
        if [ -f "$src" ]; then
            backup_file "$dir/cordis.patch.yml"
            cp -a "$src" "$dir/cordis.patch.yml"
            printf '    profile/%s/cordis.patch.yml -> %s\n' "$profile" "$dir/cordis.patch.yml"
        else
            warn "в репозитории нет profile/$profile/cordis.patch.yml — патч профиля $profile не меняю"
        fi
    done

    backup_file "$DSH_HOME/cordis.patch.yml"
    cp -a "$REPO_DIR/home/cordis.patch.yml" "$DSH_HOME/cordis.patch.yml"
    printf '    ~/.dsh/cordis.patch.yml\n'

    if [ "${KEEP_HOME_AGENTS:-0}" != "1" ]; then
        backup_file "$DSH_HOME/AGENTS.md"
        cp -a "$REPO_DIR/home/AGENTS.md" "$DSH_HOME/AGENTS.md"
        printf '    ~/.dsh/AGENTS.md\n'
    fi
fi

log "Ставлю зависимости профилей (встроенный pnpm)"
if [ -n "$PNPM_BIN" ]; then
    for profile in "${PROFILE_LIST[@]}"; do
        dir="$(profile_dir "$profile")"
        if [[ "$PNPM_BIN" == *.mjs ]]; then
            "$NODE_BIN" "$PNPM_BIN" install --dir "$dir"
        else
            "$PNPM_BIN" install --dir "$dir"
        fi
    done
else
    warn "pnpm из runtime DSH не найден. Перезапусти DSH — он доустановит зависимости профиля сам."
    warn "Если плагины не появились, выполни pnpm install в: $DSH_HOME/profiles/<профиль>"
fi

log "Проверка"
missing=0
for profile in "${PROFILE_LIST[@]}"; do
    dir="$(profile_dir "$profile")"
    for name in $PLUGIN_NAMES; do
        link="$dir/node_modules/@local/$name"
        if [ -e "$link" ]; then
            printf '    [%s] @local/%s на месте\n' "$profile" "$name"
        else
            warn "нет ссылки: $link"
            missing=1
        fi
    done
done

if [ "$missing" -eq 0 ]; then
    printf '\nГотово. Профили: %s\n' "${PROFILE_LIST[*]}"
    printf 'DSH Desktop — перезапусти приложение; dsh web — обнови страницу в браузере.\n'
    printf 'Ожидаемо: рейка чатов у свёрнутого левого меню, карточка Git справа,\n'
    printf 'оценка расходов под композером.\n'
else
    printf '\nУстановка завершена с предупреждениями: перезапусти DSH и проверь ссылки.\n'
    exit 1
fi
