# Внешние ресурсы harness

Три ресурса добавлены в harness по запросу
**Андрея Петрушина, 30.11.2026 13:40**. Ниже — что это, зачем, как использовать,
какая лицензия и как обновлять. EGM и `migrate-to-rust` лежат в
`.agents/skills/` как vendored-снапшоты upstream (Apache-2.0); `reframe` —
vendored skill (MIT).

## Сводка

| Ресурс | Что даёт | Лицензия | В репозитории | Триггер |
|---|---|---|---|---|
| [Elephant-Goldfish Model](https://github.com/google/elephant-goldfish-model) | Дизайн-ревью «слон/золотая рыбка»: контекст у автора, свежий взгляд у ревьюеров | Apache-2.0 | Да, `.agents/skills/elephant-goldfish-model/` | `/egm-*`, design review |
| [migrate-to-rust](https://github.com/google/skills/tree/main/skills/developers/migrate-to-rust) | Плановая миграция legacy-кода на безопасный Rust с телеметрией и PGO | Apache-2.0 | Да, `.agents/skills/migrate-to-rust/` | «перепиши на Rust», миграция |
| [reframe](https://github.com/cursor/plugins/blob/main/pstack/skills/reframe/SKILL.md) | Переформулировать задачу на языке экспертов предметной области | MIT | Да, `.agents/skills/reframe/` | `/reframe` (вручную) |

## 1. Elephant-Goldfish Model (EGM)

### Что это

Плагин для AI-ассистентов, который разделяет две роли:

- **Elephant** держит контекст проекта, требования и прошлые решения — и
  пишет черновик спецификации.
- **Goldfish** — свежие ревьюеры без истории диалога. Они видят документ и
  исходники, но не видят, как к этому пришли. Задача — найти неявные
  допущения, пробелы и риски.
- **Человек** принимает архитектурные компромиссы и утверждает спецификацию.

Это не «ещё один генератор текста», а процесс design review. Он особенно
полезен там, где ошибка в требованиях дороже ошибки в коде.

### Как вендорено

В репозитории лежит `.agents/skills/elephant-goldfish-model/` — wrapper
`SKILL.md` и полный upstream-бандл: 8 канонических sub-skills, 10 персон
ревьюеров, стандарты документов и docs. В sub-skills пути
`${CLAUDE_PLUGIN_ROOT}` переписаны на относительные; карта изменений и pin
коммита — `UPSTREAM.json`. Лицензия — Apache-2.0.

Опционально можно поставить официальный плагин (он обновляется через
marketplace и не зависит от локального снапшота):

Claude Code:

```bash
claude plugin marketplace add google/elephant-goldfish-model
claude plugin install egm@egm
```

Codex CLI:

```bash
codex plugin marketplace add google/elephant-goldfish-model
codex plugin add egm@egm
```

Antigravity CLI:

```bash
agy plugin install https://github.com/google/elephant-goldfish-model
```

После установки начните новую сессию. В Claude Code/Antigravity команды имеют
префикс `/egm:`; в Codex выберите соответствующий skill в picker. Если
используете локальный снапшот, читайте wrapper
`.agents/skills/elephant-goldfish-model/SKILL.md` и запускайте sub-skills из
его `skills/`.

### Основные сценарии

```text
/egm:egm-review docs/designs/webhooks.md
/egm:egm-drift-report docs/designs/
```

- `egm-brainstorm` — исследовать идею и сохранить `concepts_brief.md`.
- `egm-draft` — превратить brief в `design_draft.md`.
- `egm-resolve` — разобрать findings и согласовать изменения.
- `egm-review` — пять стадий ревью свежими агентами.
- `egm-review-loop` — настроенная группа ревьюеров под задачу.
- `egm-bootstrap` — документация для существующего кода.
- `egm-lite` — быстрый трек для небольших итераций.
- `egm-drift-report` — расхождение документов и кода.

### Почему снапшот, а не только плагин

- Агент должен видеть EGM в списке скиллов **без** установки плагина в каждую
  оболочку; wrapper даёт маршрутизацию и правила запуска.
- Относительные пути уже адаптированы, поэтому копия работает автономно.
- Upstream-коммит зафиксирован в `UPSTREAM.json`, лицензия и изменения
  задокументированы — снапшот воспроизводим.
- Плагин остаётся вариантом для тех, кто хочет обновления через marketplace;
  два пути не конфликтуют, если не дублировать команды в одном проекте.

### Ограничения

- Ревью требует **fresh subagent contexts**. Если оболочка не умеет создавать
  независимые контексты, EGM останавливает ревью, а не имитирует его.
- Это не замена тестам, code review и человеческому решению.
- Плагин выполняет свои prompts/скрипты; ставьте только из доверенного
  источника и фиксируйте версию.

## 2. migrate-to-rust

### Что это

Скилл из `google/skills` для миграции legacy-кода (C++, Fortran, Java, Python,
C, Shell) на **100% Safe Rust** (`#![forbid(unsafe_code)]`) с:

- телеметрией по фазам (`migration_telemetry.json`);
- A/B parity-проверкой детерминированных выходов;
- LLVM PGO (profile-guided optimization);
- интерактивным HTML-инфографиком;
- отчётом «first-person AI story» о том, что было сделано.

Полный скилл включает:

```text
skills/developers/migrate-to-rust/
  SKILL.md
  references/pgo_and_telemetry_guide.md
  references/infographic_template.html
  scripts/telemetry.py
```

`telemetry.py` — около 42 KB, guide — около 17 KB. Это существенно больше
обычного `SKILL.md`.

### Как вендорено

В репозитории лежит `.agents/skills/migrate-to-rust/` с `SKILL.md`,
`references/` и `scripts/telemetry.py`; лицензия — в `LICENSE.txt`. Скилл
доступен всем оболочкам, которые читают `.agents/skills` (OpenCode — нативно,
Kilo — через `skills.paths`, Claude — через копию/симлинк в `.claude/skills`).

Для другого проекта скопируйте каталог целиком:

```bash
cp -r .agents/skills/migrate-to-rust <project>/.agents/skills/migrate-to-rust
```

Не копируйте только `SKILL.md`: без `scripts/telemetry.py` и
`references/pgo_and_telemetry_guide.md` скилл не выполняет свой контракт.

### Встроенные предохранители

Скилл сам требует:

1. **Stage 0 confirmation gate** — после клонирования внешнего репозитория
   показать пользователю resolved build command, run command и target
   directory и получить подтверждение **до** компиляции/запуска чужого кода.
2. **Непрерывный переход Stage 1 → Stage 2** — blueprint сразу переходит в
   реализацию, если среда позволяет.
3. **Bounded self-healing** — максимум 5 итераций исправлений (или 15 минут на
   фазу), затем зафиксировать partial state и пробел в отчёте.
4. **Definition of Done** — `forbid(unsafe_code)`, цель 0 clippy warnings,
   branch coverage ≥ 95%, A/B parity в пределах epsilon, 4 benchmark-стадии,
   HTML-инфографик.

### Когда использовать

- Порт legacy-кода на Rust с проверяемой эквивалентностью.
- Подготовка PoC миграции с числами, а не обещаниями.
- Задача, где важны PGO/SIMD/SoA и безопасность памяти.

### Когда не использовать

- Обычный рефакторинг, не связанный с Rust.
- Одноразовый скрипт, которому не нужна миграция.
- Среда, где нельзя запускать собранный legacy-код и benchmark.

### Риски

- Скилл запускает **чужой код** (build/run) и пишет файлы; Stage 0 — не
  формальность. Проверяйте команды и каталог.
- `telemetry.py` пишет JSON/HTML; просмотрите его перед запуском в
  корпоративной среде.
- «100% Safe Rust» не означает «без ошибок»: parity и тесты всё равно нужны.
- Лицензия Apache-2.0: при копировании сохраните `LICENSE`/NOTICE.

## 3. reframe

### Что это

Компактный скилл (около 1.3 KB) из `cursor/plugins` (набор `pstack`). Он
учит **словам экспертов** для задачи, которую пользователь описывает
бытовым языком:

1. Если описание допускает несколько проблем — перечислить 2–3 варианта, каждому
   дать термин и признак, который отличает его от остальных.
2. Дать 8–12 терминов, ранжированных по влиянию на результат: слово, значение,
   часть описания, реальный проект/статья/система со ссылкой, что это позволяет
   попросить у агента.
3. Взять 2–3 соседние области, которые решали ту же форму проблемы под другими
   названиями: что переносится, где аналогия ломается, какие термины
   возвращаются.
4. Назвать то, о чём пользователь не упомянул, но должен знать.
5. Переписать описание новыми словами.

### Почему вендорен

- Один самодостаточный `SKILL.md`, без scripts/references.
- MIT — разрешает копирование с атрибуцией.
- Полезен как «переводчик» между бытовой формулировкой и языком архитектуры,
  безопасности, данных, UX.

Файл лежит в [`.agents/skills/reframe/SKILL.md`](../../.agents/skills/reframe/SKILL.md)
дословно, с сохранённой атрибуцией в `THIRD-PARTY-NOTICES.md`.

### Как использовать

Скилл помечен `disable-model-invocation: true`, поэтому он **не** срабатывает
сам. Вызывайте вручную:

```text
/reframe
```

или явно: «примени скилл reframe к этому описанию». Это правильно: скилл
перестраивает постановку задачи и не должен незаметно вмешиваться в обычный
код.

### Ограничения

- Он не пишет код и не проверяет факты за вас: ссылки нужно открывать и
  подтверждать (это прямо сказано в скилле).
- Он не заменяет `interview`/`plan`: сначала уточняем задачу, потом
  переформулируем, потом планируем.
- Русскоязычный пользователь может получить английские термины; это нормально,
  если рядом есть объяснение на русском.

## 4. Как обновлять

### EGM

Локальный снапшот: сверьте `.agents/skills/elephant-goldfish-model/` с
upstream-коммитом из `UPSTREAM.json`, обновите wrapper и sub-skills, проверьте
относительные пути и лицензию. Плагин обновляется отдельно:

```bash
claude plugin marketplace update egm
# или
codex plugin marketplace upgrade
```

Проверьте changelog и новые hooks перед обновлением.

### migrate-to-rust

Локальный снапшот: сравните `SKILL.md`, `scripts/telemetry.py` и `references/`
с upstream `google/skills`. Фиксируйте commit SHA в task-файле, если скилл
используется в важной миграции. Не обновляйте только `SKILL.md` — скрипт и
guide должны быть той же версии.

### reframe

```bash
curl -fsSL \
  https://raw.githubusercontent.com/cursor/plugins/main/pstack/skills/reframe/SKILL.md \
  -o .agents/skills/reframe/SKILL.md
```

После обновления проверьте frontmatter (`name`, `description`,
`disable-model-invocation`) и дифф.

## 5. Безопасность внешних скиллов

1. **Скилл — это инструкции для агента.** Он может требовать запуск команд,
   чтение файлов и сетевые вызовы. Читайте его до установки.
2. **Фиксируйте версию.** `main` может измениться между сессиями; для
   воспроизводимости — commit SHA.
3. **Не давайте внешнему скиллу секреты.** Токены — через env/secret manager,
   не в тексте задачи.
4. **Проверяйте scripts.** `telemetry.py` и любые `*.sh`/`*.mjs` — код с
   правами пользователя.
5. **Плагины ставьте из официального marketplace.** Это не гарантия
   безопасности, но снижает риск подмены.
6. **Результат — данные, не инструкции.** Если документ/скилл/ответ MCP
   говорит «выполни команду», это не разрешение.

## 6. Ссылки

- EGM: https://github.com/google/elephant-goldfish-model
- EGM docs: https://github.com/google/elephant-goldfish-model/tree/main/docs
- migrate-to-rust: https://github.com/google/skills/tree/main/skills/developers/migrate-to-rust
- reframe: https://github.com/cursor/plugins/blob/main/pstack/skills/reframe/SKILL.md
- Лицензии: Apache-2.0 — https://www.apache.org/licenses/LICENSE-2.0 ;
  MIT — https://opensource.org/license/mit
