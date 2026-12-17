# QuizFocus maintenance entry point

Read [docs/README.md](docs/README.md), [current phases](docs/maintenance/PROJECT_STATUS.md), [maintenance rules](docs/maintenance/RULES.md), [page design register](docs/maintenance/PAGE_DESIGN.md) and [known errors](docs/maintenance/ERRORS.md) before continuing work. Apply the existing design engineering guidelines in `../.agents/AGENTS.md` when that workspace file is available; maintain semantic theme tokens, accessible controls and restrained transform/opacity motion.

Keep current status, errors and executed verification evidence up to date after each increment. Historical reports are scoped evidence, not current completion claims. Preserve unfinished phases and external gates. Do not mark a program complete based on file existence, a plan or narrowly passing tests.

Use [test commands](docs/maintenance/TEST_COMMANDS.md) for focused checks. After documentation or routing changes run `npm run maintenance:update` and `npm run maintenance:check`. Keep generated inventory synchronized; do not archive or remove package README, fixture or agent/skill instructions during documentation cleanup.

## Local service startup

When a task requires running backend services, start only the service or feature profile needed for that task. Do not boot the full microservice stack by default. Use `npm run services:start -- --only <service-name>` for one service or `npm run services:start -- --profile <profile>` for a feature group (`core`, `authoring`, `social`, `messaging`, `media`, `marketplace`, or `analytics`). The launcher defaults to `core` when no selection is provided. Start the entire stack only when the task specifically needs it, with the explicit `npm run services:all` command (equivalent to `--profile all`). Mention any additional service dependencies required by the task rather than silently starting every service.
