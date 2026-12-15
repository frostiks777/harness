# Third-Party Notices

Этот репозиторий содержит скиллы и документы из сторонних источников. Ниже перечислены
источники, лицензии и условия перераспространения. Почти все внешние источники используют
permissive-лицензии (MIT, Apache-2.0 или CC BY 4.0); единственное исключение —
`senior-secops` с условием Commons Clause (свободное использование и распространение
разрешены, продажа — нет). Скиллов, полностью исключённых из-за лицензии, нет.

Публикуемый набор — **89 скиллов**. Два проектных скилла, `apply-design` и `apply-design-v2`,
в него не входят по решению Task 6: они привязаны к конкретному проекту-донору, а не к
лицензионным ограничениям.

## Скиллы из mattpocock/skills

- Источник: https://github.com/mattpocock/skills
- Лицензия: MIT, Copyright (c) 2026 Matt Pocock
- Состав: 38 скиллов; точные пути и хеши — в `skills-lock.json`.
- Скиллы: `ask-matt`, `claude-handoff`, `code-review`, `codebase-design`,
  `diagnosing-bugs`, `domain-modeling`, `git-guardrails-claude-code`, `grill-me`,
  `grill-with-docs`, `grilling`, `handoff`, `implement`, `implement-spec`,
  `improve-codebase-architecture`, `loop-me`, `migrate-to-shoehorn`, `pr`, `prototype`,
  `research`, `resolving-merge-conflicts`, `retro`, `scaffold-exercises`,
  `setup-matt-pocock-skills`, `setup-pre-commit`, `setup-ts-deep-modules`, `tdd`, `teach`,
  `to-questionnaire`, `to-spec`, `to-tickets`, `triage`, `wait-what`, `wayfinder`, `wizard`,
  `writing-beats`, `writing-for-agents`, `writing-fragments`, `writing-shape`.

Скилл `pr` из этого набора содержит кредит HumanLayer/Dex Horthy (skill `show-me`);
подробности — в разделе «pr».

## gh-address-comments

- Источник: https://github.com/openai/skills (путь `skills/.curated/gh-address-comments`)
- Лицензия: Apache License 2.0.
- Файл лицензии сохраняется рядом со скиллом при копировании:
  `.agents/skills/gh-address-comments/LICENSE.txt`.
- Полный текст: https://github.com/openai/skills/blob/main/skills/.curated/gh-address-comments/LICENSE.txt

## browser-skill

- Источник: https://github.com/Tencent/BrowserSkill
- Лицензия: MIT, Copyright (c) 2026 Tencent
- Скиллы: `browser-skill`.
- Локальная копия адаптирована для этого харнесса (вариант DeepSeek Harness).

## open-code-review

- Источник: https://github.com/alibaba/open-code-review
- Лицензия: Apache License 2.0.
- Скиллы: `open-code-review`.
- Полный текст: https://github.com/alibaba/open-code-review/blob/main/LICENSE

## pr

- Источник: https://github.com/humanlayer/skills (skill `show-me`)
- Лицензия: MIT, Copyright (c) 2026 HumanLayer
- Скиллы: `pr` (распространяется в составе `mattpocock/skills`, MIT).
- Кредит автора сохранён во frontmatter скилла.

## i-have-adhd

- Источник: https://github.com/ayghri/i-have-adhd
- Лицензия: MIT, Copyright (c) 2026 Ayoub Ghriss
- Скиллы: `i-have-adhd`.

## reframe

- Источник: https://github.com/cursor/plugins/blob/main/pstack/skills/reframe/SKILL.md
- Лицензия: MIT, Copyright (c) 2026 Lauren Tan.
- Скиллы: `reframe`.
- Локальная копия дословная; полный текст лицензии — `.agents/skills/reframe/LICENSE`,
  источник и дата — `.agents/skills/reframe/SOURCE.md`.
- `disable-model-invocation: true`: скилл вызывается вручную (`/reframe`), а не
  авто-триггером.
- Добавлен по запросу Андрея Петрушина, 30.11.2026 13:40.

## security-audit

- Источник: https://github.com/cloudflare/security-audit-skill
- Лицензия: MIT, Copyright (c) 2025-2026 Cloudflare, Inc.
- Скиллы: `security-audit`.

## archify-review

- Источник: https://github.com/tt-a1i/archify
- Лицензия: Apache License 2.0.
- NOTICE: Copyright (c) 2026 tt-a1i (Archify), Copyright (c) 2025 Cocoon AI.
- Скиллы: `archify-review`.
- Полный текст: https://github.com/tt-a1i/archify/blob/main/LICENSE

## Скиллы из google/skills

- Источник: https://github.com/google/skills (путь `skills/developers/migrate-to-rust`,
  upstream commit `e25d04c`).
- Лицензия: Apache License 2.0, Copyright 2026 Google LLC.
- Скиллы: `migrate-to-rust`. Копия сохранена без изменений.
- Файл лицензии рядом со скиллом: `.agents/skills/migrate-to-rust/LICENSE.txt`.
- Полный текст: https://github.com/google/skills/blob/main/LICENSE

## elephant-goldfish-model

- Источник: https://github.com/google/elephant-goldfish-model (upstream commit
  `4693375`, plugin version 0.1.1).
- Лицензия: Apache License 2.0, Copyright 2026 Google LLC.
- Скиллы: `elephant-goldfish-model`. Это обёртка: внутри сохранён полный upstream-бандл
  EGM — 8 канонических sub-skills в `skills/`, 10 персон ревьюеров в `agents/`,
  стандарты в `resources/document_standards/`, документация в `docs/`.
- Адаптация: в канонических sub-skills `${CLAUDE_PLUGIN_ROOT}` переписан на пути
  относительно бандла; добавлен wrapper `SKILL.md` с маршрутизацией и правилами запуска
  Goldfish-ревью через subagent. Остальной upstream-текст не менялся. Карта изменений и
  pin коммита — `.agents/skills/elephant-goldfish-model/UPSTREAM.json`.
- Файл лицензии: `.agents/skills/elephant-goldfish-model/LICENSE`.
- Upstream отмечает, что проект не является официально поддерживаемым продуктом Google.
- Полный текст: https://github.com/google/elephant-goldfish-model/blob/main/LICENSE

## senior-secops

- Источник: https://github.com/borghei/Claude-Skills (путь `engineering/senior-secops`,
  upstream commit `0337fda`).
- Лицензия: **MIT + Commons Clause**, Copyright (c) 2025-2026 Amin Borghei (borghei).
- Условие Commons Clause: использование, изменение, форк и бесплатное распространение
  разрешены (в том числе для личных, учебных и внутренних бизнес-задач); **запрещена
  продажа** скилла, перепаковка его как платного продукта и платный хостинг, чья
  ценность в основном derives from these skills.
- Скиллы: `senior-secops`. Полный upstream-бандл без изменений: `SKILL.md`,
  5 references (включая `vulnerability_management_guide.md`), 3 Python-инструмента
  (`security_scanner.py`, `vulnerability_assessor.py`, `compliance_checker.py`) и
  примеры приложений в `assets/`.
- Файл лицензии рядом со скиллом: `.agents/skills/senior-secops/LICENSE`.
- Полный текст: https://github.com/borghei/Claude-Skills/blob/main/LICENSE
- Это единственный источник в наборе не под чисто permissive-лицензией — остальные
  MIT / Apache-2.0 / CC BY 4.0.

## liquid-glass

- Источник: https://github.com/bilalgursen/liquid-glass (каталог `skills/liquid-glass`,
  upstream commit `ce60ac1`).
- Лицензия: MIT, Copyright (c) 2026 Bilal Abdullah Gürşen.
- Скиллы: `liquid-glass` (`SKILL.md` и `references/` из каталога скилла upstream).
- Файл лицензии рядом со скиллом: `.agents/skills/liquid-glass/LICENSE`.
- Навык устанавливает React-компоненты Liquid Glass UI (WebGL2) через shadcn CLI; движок
  и шейдеры не переписываются.

## Скиллы из tech-leads-club/agent-skills

- Источник: https://github.com/tech-leads-club/agent-skills
- Лицензия репозитория: MIT, Copyright (c) 2026 Tech Leads Club.
- Часть файлов декларирует CC BY 4.0 — permissive-лицензию с обязательной атрибуцией.
- Состав: 31 скилл.

Атрибуция по авторам:

- **Felipe Rodrigues** (https://github.com/felipfr), CC BY 4.0:
  `codenavi`, `evolutionary-modular-architecture`, `frontend-blueprint`,
  `legacy-migration-planner`, `nestjs-modular-monolith`, `not-your-babysitter`,
  `react-native-expert`, `tlc-spec-driven`.
- **Waldemar Neto** (https://github.com/waldemarnt), CC BY 4.0:
  `confluence-assistant`, `spec-driven-eval`.
- **William Calderipe** (https://github.com/wcalderipe), MIT: `rails-dev`.
- **Vercel**, MIT: `react-composition-patterns`.
- **Tech Leads Club**, CC BY 4.0: `harness-eval`, `tlc-discover`, `tlc-implement`,
  `tlc-plan`, `tlc-spec-lean`.
- **Karpathy Guidelines** (https://github.com/multica-ai/andrej-karpathy-skills), MIT:
  `coding-guidelines`.
- **Без отдельной атрибуции в SKILL.md**, MIT (лицензия репозитория):
  `component-common-domain-detection`, `component-flattening-analysis`,
  `component-identification-sizing`, `coupling-analysis`, `decomposition-planning-roadmap`,
  `docs-writer`, `domain-analysis`, `domain-identification-grouping`, `jira-assistant`,
  `modular-decomposition`, `modular-design-principles`, `shopify-developer`, `tactical-ddd`.

Часть файлов адаптирована под этот харнесс; исходная атрибуция сохранена в `SKILL.md`
каждого скилла.

## Прочие скиллы

Скиллы без внешней атрибуции — авторские, импортированы из собственного проекта-донора
`frostiks777/ai-for-developers-project-386` (commit `c84967c`) и адаптированы под этот
харнесс. Они распространяются на условиях MIT этого репозитория.

Состав (11): `apply-design`, `apply-design-v2`, `commit-push`, `continue`, `interview`,
`perform-task`, `plan`, `ponytail`, `process-inbox`, `telegram-bridge`, `verify`.

`apply-design` и `apply-design-v2` — проектные и в публикуемый набор не входят.

## fusion-harness (адаптер)

- Источник: https://github.com/disler/fusion-harness
- Лицензия: **MIT**, Copyright (c) 2026 IndyDevDan.
- Что заимствовано: промпт-контракты `adapters/fusion-harness/prompts/`
  (из `extensions/fusion-harness/prompts/`) и производные модули
  `adapters/fusion-harness/core/` (`model-stack`, `prompt-library`,
  `collaboration-graph`, `writer-lease`, `child-runner`, `runtime`);
  upstream-репозиторий при установке клонируется отдельно в
  `~/github/fusion-harness` без изменений.
- Адаптер и навык `fusion-harness` для OpenCode, DSH, Kilo Code, Antigravity
  и Pi — порт под этот харнесс; см. `adapters/fusion-harness/README.md`.
- Полный текст лицензии: https://github.com/disler/fusion-harness/blob/main/LICENSE

## context-mode (адаптер)

- Источник: https://github.com/mksglu/context-mode (npm `context-mode` 2.2.20)
- Лицензия: **Elastic License 2.0 (ELv2)**, Copyright (c) Mert Koseoglu.
- Что заимствовано: ничего; `adapters/context-mode/` содержит только
  идемпотентный установщик и документацию. Сам пакет ставится из npm в
  `~/.local` и в репозиторий не вендорится.
- Адаптер настраивает OpenCode, Pi, VS Code, Kilo Code, Antigravity, DSH и
  глобальные навыки `~/.agents/skills`; см. `adapters/context-mode/README.md`.
- Полный текст лицензии: https://github.com/mksglu/context-mode/blob/main/LICENSE

## Исключения по лицензии

Один вендоренный источник не является чисто permissive: `senior-secops` распространяется под
MIT + Commons Clause. Commons Clause разрешает использование, изменение и бесплатное
распространение, но запрещает продажу скилла и платный хостинг на его основе. Если
репозиторий будет продаваться как продукт, этот скилл нужно исключить из такой поставки.
Отдельно `context-mode` (ELv2) не вендорится: его устанавливает из npm адаптер
`adapters/context-mode/install.sh`. Остальные внешние источники — MIT, Apache-2.0 или
CC BY 4.0.

## Тексты лицензий

- MIT: https://opensource.org/license/mit ; полный текст также в `LICENSE` этого
  репозитория.
- Apache License 2.0: https://www.apache.org/licenses/LICENSE-2.0 ; копии лежат в
  `.agents/skills/gh-address-comments/LICENSE.txt`,
  `.agents/skills/migrate-to-rust/LICENSE.txt` и
  `.agents/skills/elephant-goldfish-model/LICENSE`.
- CC BY 4.0: https://creativecommons.org/licenses/by/4.0/legalcode
- MIT + Commons Clause: https://github.com/borghei/Claude-Skills/blob/main/LICENSE ;
  полный текст с условием Commons Clause лежит в `.agents/skills/senior-secops/LICENSE`.
