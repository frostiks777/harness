#!/usr/bin/env bash
# Устанавливает context-mode (mksglu/context-mode) во все харнесы на машине:
#   OpenCode, Pi, VS Code (Copilot), Kilo Code, Antigravity, DSH и глобальные
#   ~/.agents/skills. Claude Code ставится нативными командами marketplace,
#   если его CLI найден в PATH.
#
# Официально context-mode v2 поддерживает OpenCode, Pi, VS Code, Claude Code
# и ещё несколько агентов. Kilo Code ставится через его OpenCode-совместимый
# plugin CLI, Antigravity — как MCP+skills plugin, DSH — как MCP-сервер в
# patch-слое профиля (без перехвата hooks).
#
# Скрипт идемпотентный: заменяемые файлы сохраняются как <name>.bak-<stamp>,
# каталоги — как <name>.old-<stamp>.
set -euo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
HOME_DIR="${HOME:-$(getent passwd "$(id -u)" | cut -d: -f6)}"
STAMP="$(date +%Y%m%d-%H%M%S)"
BACKUP_ROOT="$HOME_DIR/.context-mode/manual-backups/$STAMP"
PATH="$HOME_DIR/.local/bin:$HOME_DIR/.bun/bin:$PATH"
export PATH

say() { printf '\n==> %s\n' "$*"; }
warn() { printf 'WARN: %s\n' "$*" >&2; }
die() { printf 'ОШИБКА: %s\n' "$*" >&2; exit 1; }

backup_file() {
  local target="$1"
  if [ -e "$target" ] || [ -L "$target" ]; then
    cp -a "$target" "$target.bak-$STAMP"
    printf '    бэкап: %s.bak-%s\n' "$target" "$STAMP"
  fi
}

backup_dir() {
  local target="$1" rel
  if [ -e "$target" ] || [ -L "$target" ]; then
    rel="${target#"$HOME_DIR"/}"
    rel="${rel//\//__}"
    mkdir -p "$BACKUP_ROOT"
    mv "$target" "$BACKUP_ROOT/$rel"
    printf '    прежний каталог: %s (сохранён в %s)\n' "$target" "$BACKUP_ROOT/$rel"
  fi
}

copy_skill() {
  local src="$1" dst="$2"
  if [ -d "$dst" ] && diff -qr "$src" "$dst" >/dev/null 2>&1; then return; fi
  backup_dir "$dst"
  mkdir -p "$(dirname "$dst")"
  cp -a "$src" "$dst"
}

find_kilo() {
  if command -v kilo >/dev/null 2>&1; then command -v kilo; return 0; fi
  local p
  for p in "$HOME_DIR"/.vscode/extensions/kilocode.kilo-code-*/bin/kilo; do
    if [ -x "$p" ]; then printf '%s\n' "$p"; return 0; fi
  done
  return 1
}

find_agy() {
  if command -v agy >/dev/null 2>&1; then command -v agy; return 0; fi
  if [ -x "$HOME_DIR/.gemini/bin/agy" ]; then printf '%s\n' "$HOME_DIR/.gemini/bin/agy"; return 0; fi
  return 1
}

main() {
  command -v npm >/dev/null 2>&1 || die "не найден npm (нужен Node 24.15+)"
  command -v node >/dev/null 2>&1 || die "не найден node (нужен Node 24.15+)"
  command -v python3 >/dev/null 2>&1 || die "не найден python3"

  local node_bin npm_bin prefix pkg_dir pkg_version
  node_bin="$(readlink -f "$(command -v node)")"
  npm_bin="$(command -v npm)"

  say "npm-пакет context-mode"
  "$npm_bin" i -g context-mode --no-audit --no-fund
  prefix="$("$npm_bin" prefix -g)"
  pkg_dir="$prefix/lib/node_modules/context-mode"
  [ -d "$pkg_dir" ] || die "пакет не найден в $pkg_dir"
  pkg_version="$(python3 - "$pkg_dir/package.json" <<'PY'
import json, sys
print(json.load(open(sys.argv[1], encoding="utf-8"))["version"])
PY
)"
  printf '    context-mode %s (%s)\n' "$pkg_version" "$pkg_dir"

  local setup_agents=()

  if command -v opencode >/dev/null 2>&1; then
    say "OpenCode"
    local oc_major
    oc_major="$(opencode --version 2>/dev/null | head -1 | grep -oE '[0-9]+' | head -1 || true)"
    if opencode plugin list 2>/dev/null | grep -q '^context-mode'; then
      printf '    плагин context-mode уже установлен\n'
    elif [ "${oc_major:-0}" -ge 2 ]; then
      opencode plugin add context-mode
    else
      opencode plugin context-mode --global || warn "opencode plugin context-mode --global завершился ошибкой"
    fi
    setup_agents+=("opencode")
  fi

  if command -v pi >/dev/null 2>&1; then
    say "Pi"
    if pi list 2>/dev/null | grep -q 'npm:context-mode'; then
      printf '    пакет npm:context-mode уже установлен\n'
    else
      pi install npm:context-mode
    fi
    setup_agents+=("pi")
  fi

  if command -v code >/dev/null 2>&1; then
    setup_agents+=("vscode")
  fi

  if command -v claude >/dev/null 2>&1; then
    say "Claude Code"
    claude plugin marketplace add mksglu/context-mode || warn "claude plugin marketplace add завершился ошибкой"
    claude plugin install context-mode@context-mode || warn "claude plugin install завершился ошибкой"
  else
    warn "claude не найден в PATH — пропускаю Claude Code (нативные команды marketplace)"
  fi

  if [ "${#setup_agents[@]}" -gt 0 ]; then
    local agents_csv
    agents_csv="$(IFS=,; printf '%s' "${setup_agents[*]}")"
    say "context-mode setup --agents $agents_csv"
    context-mode setup --yes --agents "$agents_csv"
  fi

  local skill

  local kilo_bin
  if kilo_bin="$(find_kilo)"; then
    say "Kilo Code ($kilo_bin)"
    local kilo_cfg="$HOME_DIR/.config/kilo/opencode.json"
    if [ -f "$kilo_cfg" ] && grep -q '"context-mode"' "$kilo_cfg"; then
      printf '    плагин context-mode уже в %s\n' "$kilo_cfg"
    else
      if [ -f "$kilo_cfg" ]; then backup_file "$kilo_cfg"; fi
      (cd /tmp && "$kilo_bin" plugin context-mode --global) || warn "kilo plugin context-mode --global завершился ошибкой"
    fi
    for skill in ctx-doctor ctx-stats ctx-upgrade; do
      copy_skill "$pkg_dir/skills/$skill" "$HOME_DIR/.config/kilo/skills/$skill"
    done
  fi

  local agy_bin=""
  agy_bin="$(find_agy || true)"
  if [ -n "$agy_bin" ] || [ -d "$HOME_DIR/.gemini" ]; then
    say "Antigravity"
    local agy_dir="$HOME_DIR/.gemini/config/plugins/context-mode"
    backup_dir "$agy_dir"
    mkdir -p "$agy_dir/skills"
    python3 - "$pkg_dir/package.json" "$agy_dir/plugin.json" <<'PY'
import json, sys
pkg = json.load(open(sys.argv[1], encoding="utf-8"))
plugin = {
    "name": "context-mode",
    "version": pkg["version"],
    "description": pkg.get("description", "Context window saver"),
    "author": "Mert Koseoglu",
    "homepage": "https://github.com/mksglu/context-mode",
    "repository": "https://github.com/mksglu/context-mode",
}
json.dump(plugin, open(sys.argv[2], "w", encoding="utf-8"), ensure_ascii=False, indent=2)
open(sys.argv[2], "a", encoding="utf-8").write("\n")
PY
    python3 - "$node_bin" "$pkg_dir/server.mjs" "$agy_dir/mcp_config.json" <<'PY'
import json, sys
node, server, out = sys.argv[1:4]
cfg = {"mcpServers": {"context-mode": {"command": node, "args": [server, "--agent", "gemini"]}}}
json.dump(cfg, open(out, "w", encoding="utf-8"), ensure_ascii=False, indent=2)
open(out, "a", encoding="utf-8").write("\n")
PY
    chmod 600 "$agy_dir/mcp_config.json"
    for skill in ctx-doctor ctx-stats ctx-upgrade; do
      cp -a "$pkg_dir/skills/$skill" "$agy_dir/skills/$skill"
    done
    # У Antigravity нет событий Gemini BeforeTool/AfterTool: hooks не подключаем,
    # плагин даёт MCP-инструменты ctx_* и навыки.
    if [ -n "$agy_bin" ]; then
      if "$agy_bin" plugin validate "$agy_dir" --strict --json >/dev/null 2>&1; then
        printf '    agy plugin validate --strict: OK\n'
      else
        warn "agy plugin validate --strict нашёл замечания — проверьте: $agy_bin plugin validate '$agy_dir' --strict --json"
      fi
    fi
  fi

  if [ -d "$HOME_DIR/.dsh/profiles" ]; then
    say "DSH (MCP-сервер в patch-слое профиля)"
    local profile patch found=0
    for profile in "$HOME_DIR"/.dsh/profiles/*; do
      [ -d "$profile" ] || continue
      patch="$profile/cordis.patch.yml"
      [ -f "$patch" ] || continue
      found=1
      if grep -q 'context-mode' "$patch"; then
        printf '    %s: context-mode уже настроен\n' "$patch"
        continue
      fi
      if grep -q 'id: mcp-manager' "$patch"; then
        warn "$patch уже содержит запись id: mcp-manager — добавьте сервер context-mode вручную"
        continue
      fi
      backup_file "$patch"
      cat >>"$patch" <<YAML

- id: mcp-manager
  config:
    servers:
      context-mode:
        transport: stdio
        command: "$node_bin"
        args:
          - "$pkg_dir/server.mjs"
          - "--agent"
          - "gemini"
        enabled: true
YAML
      printf '    %s: добавлен MCP-сервер context-mode\n' "$patch"
    done
    if [ "$found" -eq 0 ]; then warn "patch-слои профилей DSH не найдены"; fi
    if [ -d "$HOME_DIR/.dsh/skills" ] && [ ! -L "$HOME_DIR/.dsh/skills" ]; then
      for skill in ctx-doctor ctx-stats ctx-upgrade; do
        copy_skill "$pkg_dir/skills/$skill" "$HOME_DIR/.dsh/skills/$skill"
      done
    fi
  fi

  say "Проверка"
  context-mode --version
  if [ "${#setup_agents[@]}" -gt 0 ]; then
    local agents_csv
    agents_csv="$(IFS=,; printf '%s' "${setup_agents[*]}")"
    context-mode doctor --agents "$agents_csv" || warn "context-mode doctor сообщил ошибки"
  fi
  printf '\nГотово. Перезапустите агентов. Для OpenCode/Pi/VS Code работает полный\n'
  printf 'режим с hooks; Kilo Code — через OpenCode-совместимый plugin, Antigravity\n'
  printf 'и DSH — MCP-инструменты ctx_* и навыки без автоматического перехвата output.\n'
}

main "$@"
