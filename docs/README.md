# QuizFocus project maintenance

Start here. Older reports document their dated scope; they are not release approval.

| Current document | Purpose |
| --- | --- |
| [Project status and phase control](maintenance/PROJECT_STATUS.md) | Verified slices, construction, future scope, phase exit gates |
| [Test commands](maintenance/TEST_COMMANDS.md) | Separate load, stress, soak, recovery, concurrency, security and UI checks |
| [Maintenance rules](maintenance/RULES.md) | Rules for future changes, phase control and verification |
| [Errors](maintenance/ERRORS.md) | Open/resolved defects with evidence and next actions |
| [Page system designs](maintenance/PAGE_DESIGN.md) | Purpose, sidebar, ownership and acceptance rules for shared screens |
| [Verification log](maintenance/VERIFICATION.md) | Commands actually executed and their limits |
| [Document inventory](maintenance/DOCUMENT_INDEX.md) | Every workspace Markdown document |
| [Source review](maintenance/SOURCE_REVIEW.md) | All explicit unfinished-work signals from original docs |

## Domain references

- [CRUD audit](crud-audit/findings.md), [matrix](crud-audit/matrix.md), [resource standard](crud-audit/resource-standard.md)
- [TypeScript migration](typescript-migration.md)
- [AI Integration](../services/ai-integration-service/README.md), [remote clients/OAuth](../services/ai-integration-service/remote-integrations.md), [SDK](../packages/sdk/README.md)
- [Marketplace phase tracker](enterprise-seller-marketplace/progress.md), [requirements](enterprise-seller-marketplace/requirements.md), [architecture](enterprise-seller-marketplace/architecture.md)
- [Studio analytics](quizfocus-studio-status.md)
- [Account CRUD matrix](account-crud-matrix.md), [profile API](profile-account-api.md), [account cleanup](account-cleanup.md), [question bank](question-bank-api.md), [personal CSS](personal-theme-css.md)
- [Architecture/security history](enterprise-upgrade/01-current-state-audit.md), [decisions](enterprise-upgrade/19-architecture-decisions.md), [security matrix](enterprise-upgrade/27-security-test-matrix.md)

## Consolidated history

Twenty scattered root trackers, test reports and workspace plans moved under `docs/archive/` without discarding unique content; three verified identical copies were consolidated. [Relocations](maintenance/relocations.json) records old/new paths, checksums and deduplication. Relative Markdown links were adjusted. Package READMEs, fixture documentation and agent/skill instructions remain alongside their consumers. Historical CP/F/Step identifiers do not override current acceptance gates.

After editing docs run `npm run maintenance:update`, then `npm run maintenance:check`. This refreshes inventory and checks current links/phase records. It never declares features complete automatically.
