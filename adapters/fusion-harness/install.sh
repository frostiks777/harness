#!/usr/bin/env bash
# Устанавливает порт fusion-harness во все найденные харнесы на этой машине:
#   Pi (upstream extension + toolchain), OpenCode, DSH (web/desktop профили),
#   Kilo Code, Antigravity и репозиторий agent-harness.
#
# Скрипт идемпотентный: существующие файлы сохраняются как <name>.bak-<stamp>,
# каталоги плагинов — как <name>.old-<stamp>. Секреты не печатаются.
set -euo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "$HERE/../.." && pwd)"
HOME_DIR="${HOME:-$(getent passwd "$(id -u)" | cut -d: -f6)}"
STAMP="$(date +%Y%m%d-%H%M%S)"
PATH="$HOME_DIR/.local/bin:$HOME_DIR/.bun/bin:$PATH"
export PATH

log() { printf '\n==> %s\n' "$*"; }
warn() { printf 'WARN: %s\n' "$*" >&2; }
die() { printf 'ОШИБКА: %s\n' "$*" >&2; exit 1; }

require() {
  command -v "$1" >/dev/null 2>&1 || die "не найдена команда $1 (установите вручную или повторите установку после установки зависимости)"
}

backup_file() {
  local target="$1"
  if [ -e "$target" ] || [ -L "$target" ]; then
    cp -a "$target" "$target.bak-$STAMP"
    printf '    бэкап: %s.bak-%s\n' "$target" "$STAMP"
  fi
}

backup_dir() {
  local target="$1"
  if [ -e "$target" ] || [ -L "$target" ]; then
    mv "$target" "$target.old-$STAMP"
    printf '    прежний каталог: %s.old-%s\n' "$target" "$STAMP"
  fi
}

copy_tree_or_file() {
  local src="$1" dst="$2"
  mkdir -p "$(dirname "$dst")"
  if [ -d "$src" ]; then
    backup_dir "$dst"
    cp -a "$src" "$dst"
  else
    if [ -e "$dst" ] && ! cmp -s "$src" "$dst"; then backup_file "$dst"; fi
    cp -a "$src" "$dst"
  fi
  printf '    %s\n' "$dst"
}

ensure_toolchain() {
  log "Проверяю инструменты (pi, just, uv, bun, node, jq)"
  if ! command -v bun >/dev/null 2>&1; then die "нет bun — установите https://bun.sh"; fi
  if ! command -v node >/dev/null 2>&1; then die "нет node — установите Node.js 20+"; fi
  if ! command -v jq >/dev/null 2>&1; then die "нет jq — установите jq"; fi
  if ! command -v pi >/dev/null 2>&1; then
    local npm_bin
    npm_bin="$(command -v npm || true)"
    [ -n "$npm_bin" ] || die "нет pi и npm — установите @earendil-works/pi-coding-agent"
    log "Устанавливаю pi"
    "$npm_bin" install -g --prefix "$HOME_DIR/.local" --no-audit --no-fund @earendil-works/pi-coding-agent
  fi
  if ! command -v just >/dev/null 2>&1; then
    log "Скачиваю just в ~/.local/bin"
    mkdir -p /tmp/opencode/fusion-harness-install "$HOME_DIR/.local/bin"
    curl -fsSL --max-time 90 -o /tmp/opencode/fusion-harness-install/just.tar.gz \
      https://github.com/casey/just/releases/download/1.59.0/just-1.59.0-x86_64-unknown-linux-musl.tar.gz
    tar -xzf /tmp/opencode/fusion-harness-install/just.tar.gz -C /tmp/opencode/fusion-harness-install just
    install -m 755 /tmp/opencode/fusion-harness-install/just "$HOME_DIR/.local/bin/just"
  fi
  if ! command -v uv >/dev/null 2>&1; then
    log "Скачиваю uv в ~/.local/bin"
    mkdir -p /tmp/opencode/fusion-harness-install "$HOME_DIR/.local/bin"
    curl -fsSL --max-time 180 -o /tmp/opencode/fusion-harness-install/uv.tar.gz \
      https://github.com/astral-sh/uv/releases/download/0.13.15/uv-x86_64-unknown-linux-gnu.tar.gz
    tar -xzf /tmp/opencode/fusion-harness-install/uv.tar.gz -C /tmp/opencode/fusion-harness-install
    install -m 755 /tmp/opencode/fusion-harness-install/uv-x86_64-unknown-linux-gnu/uv "$HOME_DIR/.local/bin/uv"
    install -m 755 /tmp/opencode/fusion-harness-install/uv-x86_64-unknown-linux-gnu/uvx "$HOME_DIR/.local/bin/uvx"
  fi
  printf '    pi=%s just=%s uv=%s bun=%s\n' "$(pi --version 2>/dev/null | head -1)" "$(just --version 2>/dev/null | head -1)" "$(uv --version 2>/dev/null | head -1)" "$(bun --version 2>/dev/null)"
}

install_pi_stack() {
  log "Pi + upstream fusion-harness"
  local upstream="$HOME_DIR/github/fusion-harness"
  if [ ! -d "$upstream/.git" ]; then
    git clone --depth 1 https://github.com/disler/fusion-harness "$upstream"
  fi
  (cd "$upstream" && npm install --no-audit --no-fund >/dev/null)
  if [ ! -f "$upstream/.env" ]; then
    cp "$upstream/.env.example" "$upstream/.env"
    chmod 600 "$upstream/.env"
    printf '    создан %s/.env (пустой; ключи подтянутся из opencode auth при наличии)\n' "$upstream"
  fi
  mkdir -p "$HOME_DIR/.pi/fusion-harness" "$HOME_DIR/.pi/agent"
  copy_tree_or_file "$HERE/stacks/system_prompt_fixing_opus_5_great_communication.md" "$HOME_DIR/.pi/fusion-harness/system_prompt_fixing_opus_5_great_communication.md"
  copy_tree_or_file "$HERE/stacks/model-stack-local.yaml" "$HOME_DIR/.pi/fusion-harness/model-stack-local.yaml"
  copy_tree_or_file "$HERE/stacks/model-stack-smoke.yaml" "$HOME_DIR/.pi/fusion-harness/model-stack-smoke.yaml"
  mkdir -p "$upstream/.pi/fusion-harness"
  sed 's#^    - system_prompt_fixing_opus_5_great_communication\.md#    - ../../system_prompt_fixing_opus_5_great_communication.md#' \
    "$HERE/stacks/model-stack-local.yaml" > "$upstream/.pi/fusion-harness/model-stack-local.yaml"
  cp "$HERE/stacks/model-stack-smoke.yaml" "$upstream/.pi/fusion-harness/model-stack-smoke.yaml"
  printf '    стеки: ~/.pi/fusion-harness и %s/.pi/fusion-harness\n' "$upstream"

  if [ ! -f "$HOME_DIR/.pi/fusion-harness/.env" ]; then
    cp "$upstream/.env" "$HOME_DIR/.pi/fusion-harness/.env"
    chmod 600 "$HOME_DIR/.pi/fusion-harness/.env"
  fi

  # Ключи из уже сохранённой авторизации OpenCode — без вывода значений.
  if command -v opencode >/dev/null 2>&1; then
    node - "$upstream/.env" "$HOME_DIR/.pi/fusion-harness/.env" "$HOME_DIR/.pi/agent/auth.json" <<'NODE'
const fs = require('node:fs');
const { execFileSync } = require('node:child_process');
const [envA, envB, authPath] = process.argv.slice(2);
let exported;
try {
  exported = JSON.parse(execFileSync('opencode', ['auth', 'export'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }));
} catch {
  process.exit(0);
}
const vals = {};
for (const item of Array.isArray(exported) ? exported : []) {
  if (!item || !item.value || typeof item.value.key !== 'string') continue;
  if (item.integrationID === 'opencode') vals.OPENCODE_API_KEY = item.value.key;
  if (item.integrationID === 'minimax') vals.MINIMAX_API_KEY = item.value.key;
}
function upsertEnv(file, allowed) {
  if (!fs.existsSync(file)) return;
  const lines = fs.readFileSync(file, 'utf8').split(/\r?\n/);
  const seen = new Set();
  const out = lines.map((line) => {
    const key = line.split('=', 1)[0].trim();
    if (key in vals && (allowed ? allowed.includes(key) : true) && (line.trim() === `${key}=` || line.trim() === key)) {
      seen.add(key);
      return `${key}=${vals[key]}`;
    }
    if (key in vals) seen.add(key);
    return line;
  });
  for (const key of Object.keys(vals)) {
    if (!seen.has(key)) {
      out.push(`${key}=${vals[key]}`);
      seen.add(key);
    }
  }
  fs.writeFileSync(file, out.join('\n').replace(/\n*$/, '\n'), { mode: 0o600 });
  fs.chmodSync(file, 0o600);
}
upsertEnv(envA, ['OPENCODE_API_KEY', 'MINIMAX_API_KEY']);
if (!fs.existsSync(envB)) fs.copyFileSync(envA, envB);
upsertEnv(envB, ['OPENCODE_API_KEY', 'MINIMAX_API_KEY']);
let auth = {};
try {
  if (fs.existsSync(authPath)) auth = JSON.parse(fs.readFileSync(authPath, 'utf8'));
} catch {
  auth = {};
}
if (vals.OPENCODE_API_KEY) {
  auth['opencode-go'] = { type: 'api_key', key: vals.OPENCODE_API_KEY };
  auth['opencode'] = { type: 'api_key', key: vals.OPENCODE_API_KEY };
}
if (vals.MINIMAX_API_KEY) auth['minimax'] = { type: 'api_key', key: vals.MINIMAX_API_KEY };
fs.writeFileSync(authPath, JSON.stringify(auth, null, 2) + '\n', { mode: 0o600 });
fs.chmodSync(authPath, 0o600);
NODE
    printf '    ключи синхронизированы в .env и ~/.pi/agent/auth.json (chmod 600)\n'
  fi

  cat > "$HOME_DIR/.local/bin/fh-pi" <<'EOF'
#!/usr/bin/env bash
set -euo pipefail
CONFIG="${FH_CONFIG:-$HOME/.pi/fusion-harness/model-stack-local.yaml}"
exec pi -e "$HOME/github/fusion-harness/extensions/fusion-harness/fusion-harness.ts" --fh-config "$CONFIG" "$@"
EOF
  chmod +x "$HOME_DIR/.local/bin/fh-pi"
  printf '    %s/.local/bin/fh-pi — запуск Pi с upstream-расширением и локальным стеком\n' "$HOME_DIR"
}

install_core() {
  log "Ядро fh и навык fusion-harness"
  (cd "$HERE" && npm install --no-audit --no-fund >/dev/null 2>&1 || true)
  mkdir -p "$HOME_DIR/.local/bin"
  ln -sfn "$HERE/bin/fh" "$HOME_DIR/.local/bin/fh"
  printf '    %s/.local/bin/fh -> %s/bin/fh\n' "$HOME_DIR" "$HERE"
  local skill_src="$HERE/skill/fusion-harness/SKILL.md"
  copy_tree_or_file "$skill_src" "$HOME_DIR/.config/opencode/skills/fusion-harness/SKILL.md"
  copy_tree_or_file "$skill_src" "$HOME_DIR/.agents/skills/fusion-harness/SKILL.md"
  copy_tree_or_file "$skill_src" "$HOME_DIR/.config/kilo/skills/fusion-harness/SKILL.md"
  if [ -d "$REPO_ROOT/.agents/skills" ]; then
    copy_tree_or_file "$skill_src" "$REPO_ROOT/.agents/skills/fusion-harness/SKILL.md"
  fi
}

install_opencode() {
  log "OpenCode (server tools + TUI /fh-*)"
  local cfg_dir="$HOME_DIR/.config/opencode"
  if [ ! -d "$cfg_dir" ]; then warn "нет $cfg_dir — пропускаю OpenCode"; return; fi
  copy_tree_or_file "$HERE/harnesses/opencode" "$cfg_dir/plugins/fusion-harness"
  local cfg="$cfg_dir/opencode.jsonc"
  if [ -f "$cfg" ]; then
    backup_file "$cfg"
    node - "$cfg" <<'NODE'
const fs = require('node:fs');
const file = process.argv[2];
let text = fs.readFileSync(file, 'utf8');
const entry = '"./plugins/fusion-harness"';
const m = text.match(/"plugins"\s*:\s*\[([\s\S]*?)\]/);
if (m) {
  if (!m[1].includes(entry)) {
    const inner = m[1].trim();
    const replacement = inner.length ? `"plugins": [${inner},\n    ${entry}\n  ]` : `"plugins": [${entry}]`;
    text = text.slice(0, m.index) + replacement + text.slice(m.index + m[0].length);
    fs.writeFileSync(file, text);
    console.log('    opencode.jsonc: добавлен ./plugins/fusion-harness');
  } else {
    console.log('    opencode.jsonc: ./plugins/fusion-harness уже есть');
  }
} else {
  const idx = text.indexOf('{');
  if (idx === -1) throw new Error('opencode.jsonc: не найден объект конфигурации');
  text = text.slice(0, idx + 1) + `\n  "plugins": [${entry}],` + text.slice(idx + 1);
  fs.writeFileSync(file, text);
  console.log('    opencode.jsonc: создан массив plugins с ./plugins/fusion-harness');
}
NODE
  else
    warn "нет $cfg — плагин скопирован, но не прописан в opencode.jsonc"
  fi
  if command -v opencode >/dev/null 2>&1; then
    timeout 30 opencode reload >/dev/null 2>&1 || true
  fi
}

install_dsh() {
  log "DSH (локальный плагин команд /fh-*)"
  local dsh_home="$HOME_DIR/.dsh"
  if [ ! -d "$dsh_home" ]; then warn "нет $dsh_home — пропускаю DSH"; return; fi
  local plugins_dir="$dsh_home/local-plugins"
  mkdir -p "$plugins_dir" "$HOME_DIR/.agents/skills/fusion-harness"
  copy_tree_or_file "$HERE/harnesses/dsh/plugin" "$plugins_dir/dsh-fusion-harness"
  local profile found=0
  for profile in web desktop; do
    local dir="$dsh_home/profiles/$profile"
    [ -f "$dir/package.json" ] || continue
    found=1
    backup_file "$dir/package.json"
    node - "$dir/package.json" "$plugins_dir/dsh-fusion-harness" <<'NODE'
const fs = require('node:fs');
const path = require('node:path');
const [pkgPath, pluginDir] = process.argv.slice(2);
const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
pkg.dependencies = pkg.dependencies ?? {};
pkg.dependencies['@local/dsh-fusion-harness'] = 'link:' + pluginDir.replace(/\\/g, '/');
pkg.dsh = pkg.dsh ?? {};
pkg.dsh.profile = pkg.dsh.profile ?? {};
const bundles = Array.isArray(pkg.dsh.profile.bundles) ? pkg.dsh.profile.bundles : [];
if (!bundles.includes('@local/dsh-fusion-harness')) bundles.push('@local/dsh-fusion-harness');
pkg.dsh.profile.bundles = bundles;
fs.writeFileSync(pkgPath, JSON.stringify(pkg, null, 2) + '\n');
NODE
    printf '    профиль %s: зависимость и bundle обновлены\n' "$profile"
    if command -v pnpm >/dev/null 2>&1; then
      (cd "$dir" && pnpm install --ignore-scripts --reporter=silent >/dev/null 2>&1 || pnpm install --ignore-scripts >/dev/null 2>&1) || warn "pnpm install в профиле $profile завершился ошибкой — перезапусти DSH, он доустановит"
    else
      warn "pnpm не найден — запусти pnpm install в $dir"
    fi
  done
  if [ "$found" -eq 0 ]; then
    warn "не найдено профилей DSH (web/desktop) — плагин лежит в $plugins_dir/dsh-fusion-harness"
  fi
}

install_kilo() {
  log "Kilo Code (skills + команды + MCP)"
  local cfg_dir="$HOME_DIR/.config/kilo"
  if [ ! -d "$cfg_dir" ]; then warn "нет $cfg_dir — пропускаю Kilo Code"; return; fi
  mkdir -p "$cfg_dir/skills/fusion-harness" "$cfg_dir/command"
  copy_tree_or_file "$HERE/skill/fusion-harness/SKILL.md" "$cfg_dir/skills/fusion-harness/SKILL.md"
  for f in "$HERE"/harnesses/kilo/command/*.md; do
    copy_tree_or_file "$f" "$cfg_dir/command/$(basename "$f")"
  done
  local cfg="$cfg_dir/kilo.jsonc"
  [ -f "$cfg" ] || cfg="$cfg_dir/kilo.json"
  if [ -f "$cfg" ]; then
    backup_file "$cfg"
    node - "$cfg" "$HOME_DIR/.local/bin/fh" <<'NODE'
const fs = require('node:fs');
const [file, fhBin] = process.argv.slice(2);
let cfg;
try {
  cfg = JSON.parse(fs.readFileSync(file, 'utf8'));
} catch (error) {
  console.error('    kilo config не является чистым JSON — пропускаю правку MCP:', error.message);
  process.exit(0);
}
cfg.mcp = cfg.mcp ?? {};
cfg.mcp['fusion-harness'] = {
  type: 'local',
  command: [fhBin, 'mcp'],
  enabled: true,
};
fs.writeFileSync(file, JSON.stringify(cfg, null, 2) + '\n');
console.log('    kilo config: добавлен MCP-сервер fusion-harness');
NODE
  else
    warn "не найден kilo.json(c) — skill/команды скопированы, MCP не добавлен"
  fi
}

install_antigravity() {
  log "Antigravity (plugin: skill + rules + MCP)"
  local plugins_dir="$HOME_DIR/.gemini/config/plugins"
  if [ ! -d "$HOME_DIR/.gemini" ]; then warn "нет ~/.gemini — пропускаю Antigravity"; return; fi
  mkdir -p "$plugins_dir"
  local dst="$plugins_dir/fh"
  backup_dir "$dst"
  cp -a "$HERE/harnesses/antigravity/plugin" "$dst"
  cp "$HERE/skill/fusion-harness/SKILL.md" "$dst/skills/fusion-harness/SKILL.md"
  sed -i "s#__FH_BIN__#$HOME_DIR/.local/bin/fh#g" "$dst/mcp_config.json"
  printf '    %s\n' "$dst"
  if command -v agy >/dev/null 2>&1; then
    agy plugin validate "$dst" >/dev/null 2>&1 && printf '    agy plugin validate: OK\n' || warn "agy plugin validate сообщил предупреждения — проверьте вручную"
  fi
}

main() {
  ensure_toolchain
  install_pi_stack
  install_core
  install_opencode
  install_dsh
  install_kilo
  install_antigravity
  log "Проверка"
  fh --version
  fh status | sed -n '1,18p'
  printf '\nГотово. Перезапустите/обновите харнесы, чтобы они подхватили плагины: OpenCode (reload/restart), DSH (restart web/Desktop), Kilo/Antigravity (reload window/CLI), Pi (fh-pi или pi -e ...).\n'
}

main "$@"
