# Установка харнесса

Ты — AI-агент в целевом проекте. Перед тобой репозиторий `agent-harness` — переиспользуемое
ядро харнесса для OpenCode. Твоя задача: накатить его на текущий проект, **не потеряв того,
что уже настроено**, и доказать результат проверками.

Работай по шагам. Если репозиторий доступен по URL — склонируй во временный каталог; если
локальным путём — используй напрямую.

## Предусловия

- OpenCode v2.
- `git` в целевом проекте.
- Репозиторий харнесса доступен по URL или локальным путём.

## Шаг 0 — разведка целевого проекта

1. Проверь, что уже есть: `AGENTS.md`, `CLAUDE.md`, `.agents/`, `.opencode/`, `opencode.jsonc`,
   `ai/`, `.github/workflows/opencode*.yml`.
2. **Не перезаписывай существующие инструкции владельца.** Правила владельца приоритетны.
   Если секция конфликтует с шаблоном — покажи конфликт в отчёте и спроси, а не заменяй молча.
3. Определи стек проекта по манифесту зависимостей и существующим командам; ничего не
   предполагай по памяти.

## Шаг 1 — вопросы до установки

Спроси владельца до копирования файлов (через `question(...)` или в чате):

1. **Модель для `opencode.jsonc`** — оставить `opencode/mimo-v2.6-flash-free` или указать другую? Шаблон валиден с дефолтом, но подтверждение обязательно.
2. **Набор скиллов:**
   - **Core (14 базовых) + нужные пакеты** *(рекомендуется)* — в целевой проект копируется минимум без шума в системном контексте и конкуренции триггеров;
   - **Full (все 90)** — полный набор без фильтрации.
3. **Адаптер `security`** (Secret Guard): ставить ли защиту от коммита секретов?
   Он блокирует `git commit` и `git push`, если в изменениях есть токен, ключ или
   пароль. Без согласия владельца не ставится: без него коммиты агента не
   проверяются.

### Пакеты скиллов (для режима Core + пакеты)

- **Core (14, по умолчанию):** `interview`, `plan`, `ponytail`, `tdd`, `verify`, `commit-push`, `process-inbox`, `perform-task`, `continue`, `research`, `diagnosing-bugs`, `code-review`, `resolving-merge-conflicts`, `writing-for-agents`.
- **Spec / Discovery / Review (41):** `grill-me`, `grilling`, `grill-with-docs`, `to-questionnaire`, `to-spec`, `to-tickets`, `implement`, `implement-spec`, `loop-me`, `pr`, `prototype`, `handoff`, `claude-handoff`, `retro`, `triage`, `wayfinder`, `wizard`, `teach`, `wait-what`, `ask-matt`, `setup-matt-pocock-skills`, `setup-pre-commit`, `git-guardrails-claude-code`, `open-code-review`, `gh-address-comments`, `docs-writer`, `archify-review`, `coding-guidelines`, `not-your-babysitter`, `tlc-discover`, `tlc-plan`, `tlc-implement`, `tlc-spec-driven`, `tlc-spec-lean`, `spec-driven-eval`, `elephant-goldfish-model`, `harness-eval`, `writing-beats`, `writing-fragments`, `writing-shape`, `reframe`.
- **Архитектура / DDD / Рефакторинг (16):** `codenavi`, `codebase-design`, `improve-codebase-architecture`, `domain-modeling`, `domain-analysis`, `domain-identification-grouping`, `tactical-ddd`, `modular-design-principles`, `modular-decomposition`, `coupling-analysis`, `component-identification-sizing`, `component-common-domain-detection`, `component-flattening-analysis`, `decomposition-planning-roadmap`, `legacy-migration-planner`, `evolutionary-modular-architecture`.
- **Безопасность (2):** `security-audit`, `senior-secops` *(у `senior-secops` лицензия MIT + Commons Clause: нельзя продавать или хостить как платный сервис)*.
- **Стеки и инструменты (16, только при совпадении стека):**
  - *Frontend / React / TS:* `frontend-blueprint`, `react-composition-patterns`, `react-native-expert`, `setup-ts-deep-modules`, `migrate-to-shoehorn`, `liquid-glass`
  - *Backend / Frameworks:* `nestjs-modular-monolith`, `rails-dev`, `shopify-developer`
  - *Rust / Migration:* `migrate-to-rust`
  - *Прочее:* `browser-skill`, `jira-assistant`, `confluence-assistant`, `scaffold-exercises`, `i-have-adhd`, `telegram-bridge` *(только если в проекте есть `telegram-bot/`)*
- **Fusion / мульти-модельные обёртки (1):** `fusion-harness` — порт `disler/fusion-harness`; ставится вместе с `adapters/fusion-harness/` (см. его README).

## Шаг 2 — копирование ядра

Скопируй в целевой проект, сохраняя dotfiles:

- `AGENTS.md`
- `.agents/` (выбранный набор скиллов в `.agents/skills/` и шаблон `.agents/shared/checks.md`)
- `opencode.jsonc`
- `docs/agents/` (`issue-tracker.md`, `triage-labels.md`, `code-comments.md`)
- `scripts/notify.ps1` (если используется Windows; сохраняй UTF-8 с BOM)
- `skills-lock.json`
- `THIRD-PARTY-NOTICES.md` — **обязательно**: MIT и Apache-2.0 требуют сохранять атрибуцию
  в копиях.

**Не копируй** `LICENSE` харнесса: это лицензия репозитория-источника, а не целевого проекта;
копирование ложно перелицензировало бы проект.

### Адаптеры

Адаптеры не входят в ядро и копируются только по ответу владельца.

- **`security`** — скопируй содержимое `adapters/security/.opencode/` в `.opencode/`
  целевого проекта. Если `.opencode/plugins/` уже существует, не перезаписывай
  чужие плагины: добавь только `secret-guard/`. Что делает и чего не делает —
  `adapters/security/README.md`.
- **`claude-code` / `opencode` / `codex` / `kilo`** — переносимые настройки для
  других оболочек. Ставятся по выбору владельца; ядро от них не зависит.
  Инструкции — `adapters/<name>/README.md`.
- **`fusion-harness`** — порт `disler/fusion-harness` на Pi, OpenCode, DSH,
  Kilo Code и Antigravity: CLI `fh`, команды `/fh-*`, MCP-сервер и навык.
  Ставится через `adapters/fusion-harness/install.sh`; подробности —
  `adapters/fusion-harness/README.md`.
- **`context-mode`** — локальный плагин `mksglu/context-mode` (SQLite FTS5-индекс
  вывода инструментов): ставится во все харнесы через
  `adapters/context-mode/install.sh`; подробности —
  `adapters/context-mode/README.md`.

## Шаг 3 — адаптация

1. Заполни плейсхолдеры `<!-- заполни: ... -->` в `AGENTS.md`: описание проекта, команды,
   layout, конвенции, язык UI, worktrees (или удали секцию), Known baseline.
2. Заполни реальными командами `.agents/shared/checks.md`: установка, линт, типы, сборка,
   тесты. Не оставляй плейсхолдеры.
3. В `opencode.jsonc` поставь выбранную модель.
4. Если worktrees не используются — удали секцию, а не оставляй пустую.
5. Уточни ссылки на опциональные контуры: если проект не использует `ai/inbox.md` +
   `ai/tasks/`, `MEMORY.md`, `CONTEXT.md`, `docs/adr/` или `telegram-bot/` — удали или
   пометь эти ссылки в `AGENTS.md` (а `setup-matt-pocock-skills` при установке пусть
   опирается на `CONTEXT.md` вместо отсутствующего `docs/agents/domain.md`).
6. Дополни `.gitignore` целевого проекта, если в нём нет `.env*` и `.agents-runs/`
   (артефакты проверок `perform-task`).

## Шаг 4 — гигиена секретов

- Не копируй `.env` и state-файлы; токены не должны попасть в git.
- Проверь `git diff`/`git status`: в новых файлах не должно быть токенов, паролей,
  приватных ключей.
- Если выбран адаптер `security`, убедись, что `.opencode/plugins/secret-guard/`
  лежит в проекте, а плагин активен (проверка — шаг 5, пункт 9).

## Шаг 5 — верификация

Выполни каждый пункт и приложи доказательство (команда + вывод). Пункт без доказательства
не считается выполненным.

1. **Файлы на месте**: ядро; состав `.agents/skills` точно соответствует выбранному профилю
   (`14 + выбранные пакеты` или `90` для Full); лишнего нет.
2. **Плейсхолдеры закрыты**: `grep` по `<!-- заполни`/`{{` в `AGENTS.md` и
   `.agents/shared/checks.md` не находит их (кроме сознательно пустых секций).
3. **`opencode.jsonc` валиден**, модель — из ответа владельца. Если OpenCode установлен,
   проверь `opencode debug config`: `explore` должен содержать массив `permissions`, а не `{}`.
4. **Скиллы видны OpenCode**: `skill`-инструмент находит `interview`, `plan`, `ponytail`,
   `tdd`, `verify`, `commit-push` (доказательство — фактический вызов/листинг).
5. **`checks.md` реален**: каждая команда запущена, коды возврата в отчёте; незаполненное
   помечается «требует владельца», а не PASS.
6. **Секретов нет**: `grep` по `api[_-]?key|token|password|BEGIN.*PRIVATE KEY`; `.env`
   отсутствует и не закоммичен.
7. **Личных данных нет**: `grep` по известным маркерам (IP, домены, ники, SSH) = 0.
8. **Интеграция**: прежние инструкции владельца сохранены; покажи дифф, а не «всё ок».
9. **Secret Guard (если выбран `security`)**: плагин активен —
   `opencode api get "/api/plugin?location[directory]=<абсолютный путь>"`
   содержит `"id":"secret-guard"` со статусом `active` (первый вызов может
   вернуть пустой список, повтори). Негативный тест: staged-файл с тестовым
   ключом → коммит заблокирован; после удаления ключа → коммит проходит. Оба
   вывода — в отчёт.
10. **Отчёт с доказательствами**: PASS/FAIL по каждому пункту + вывод команд. Любой FAIL
    блокирует «готово».

## Шаг 6 — отчёт

В чат владельцу: что скопировано, что адаптировано, что пропущено и почему; таблица
PASS/FAIL; открытые пункты «требует владельца».

## Повторная установка

Обновление — **диффом**, а не слепым копированием: сравни файлы харнесса с целевыми,
покажи расхождения и спроси, что применять. Локальные правки владельца не затирай вслепую.
