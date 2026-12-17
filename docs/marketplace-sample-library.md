# Local Marketplace sample library

This batch adds 100 original, clearly labelled listings to the existing local `@madhav12` account. It is additive: the importer does not reset customer data, create orders or ratings, change account credentials, or send bulk moderation notifications.

| Listing format | Count | Usable content |
| --- | --- | --- |
| Quiz practice | 20 | Three scored multiple-choice questions and explanations per quiz |
| PDF study guide | 20 | Original notes, practice prompts and reflection exercises |
| Spreadsheet | 20 | Ten XLSX workbooks and ten CSV practice sheets |
| JSON question bank | 20 | Structured questions, options, correct answers and explanations; public previews redact the answer keys |
| Learning bundle | 20 | A private quiz together with a PDF study guide |

The initial plan allocates 25 listings to each of Published, Draft, In Review and Archived, including five examples of every format. All includes the entire batch. Later status changes made through the app are preserved. Six subjects are represented: Mathematics, Science, Technology, Languages, Business and General. Both free and priced samples are included. Existing payment configuration is unchanged; no checkout is performed by the importer.

The 100 listings reference 40 private quizzes (120 scored questions) and 80 real resource files: 40 PDFs, 10 XLSX, 10 CSV and 20 JSON. Source quiz data is stored in Quiz Core, and file content stays in private Media storage. Listings reference the source IDs rather than duplicating questions or binary data.

## Trying the samples

- Open My Listings and choose a status. Search for the `[Sample NNN]` titles.
- Open a Draft to edit its contents, pricing, preview or license; then submit for review.
- Recall an In Review item, archive a Published item, or restore an Archived item to draft.
- Open the public Marketplace to preview the Published examples. Private sources remain protected by the existing access rules.
- Use another account to test buyer claims/checkout and My Library. The owning account already has owner access. Real payment-provider behavior is outside the sample import.
- Word uploads are not added: the user selected the existing working formats.

## Reproducing or inspecting the batch

1. Run `node scripts/marketplace-samples/generate.mjs` to generate the plan, spreadsheets and JSON files.
2. Run `scripts/marketplace-samples/generate_pdfs.py` with a Python environment containing ReportLab to generate the study guides. The desktop bundled Python runtime already includes it.
3. Inspect the counts with `node scripts/marketplace-samples/seed.mjs` (no database changes).
4. Import with `node scripts/marketplace-samples/seed.mjs --owner madhav12 --apply`.
5. Verify with `node scripts/marketplace-samples/verify.mjs --owner madhav12`.
6. With the gateway running, run `node scripts/marketplace-samples/verify-public.mjs` to check catalog filters, every published detail response against the shared runtime contracts, answer redaction and anonymous denial for non-public statuses. Run step 5 immediately before step 6 so its inventory is current.

The importer only accepts loopback development databases and an existing local administrator owner for the pre-published fixtures. It reuses the existing upload grants, checksums, storage quotas, file inspector, scanner, parser, preview redaction, ownership checks, schemas and listing state machine. It does not disable web upload rate limits. The scanner and signature paths can be supplied through `SAMPLE_CLAMSCAN_PATH` and `SAMPLE_CLAMSCAN_DATABASE_PATH`; defaults locate the existing local tools.

A dedicated batch record tracks source and listing IDs for restartability. A completed listing is skipped on repeat runs, preserving later user edits. No global delete/reset operation is provided. Lifecycle revisions and audit records explicitly identify these as local sample fixtures, rather than real customer moderation activity.

Generated files, PDF render checks, progress logs and reports live under `.runtime/qf-marketplace-samples-v1` and `.runtime/marketplace-sample-seed.log`. The corpus tests are `tests/marketplace-sample-content.test.mjs`.

## Preview compatibility correction

Real resource previews exposed an existing API mismatch: Media stores unavailable counts as `null`, while Marketplace's shared contracts require omitted optional counts. Marketplace now emits only valid nonnegative integer counts, retains meaningful zero values and supports legacy question totals. This fixes details for PDFs, spreadsheets and bundles without changing stored resources, authorization or license rules. Regression coverage is in `services/marketplace-service/tests/resource-metadata.test.js`.

## Verified local result — 2026-11-24

- 100 listings, 20 of each format; 40 private source quizzes with 120 questions; 80 scanned and parsed source files with matching sizes and SHA-256 hashes.
- Current statuses: 24 Published, 25 Draft, 25 In Review, 26 Archived. Sample 013 was moved from Published to Archived through a recorded application transition during testing; its change was preserved.
- Repeating the importer reused all 100 listings and kept the same 40 quiz sources and 80 files.
- All 40 single-page PDFs were text-checked, rendered and visually inspected through five contact sheets.
- Public gateway verification passed for all 24 Published detail responses and 29 content previews, including shared runtime contracts, format filtering and answer redaction. Anonymous requests for Draft, In Review and Archived examples returned 404.
- Browser checks confirmed the four listing groups, their appropriate actions, and the repaired quiz/PDF bundle preview.
- Marketplace build and strict type check passed; all 112 Marketplace tests and both sample corpus tests passed.

Buyer checkout, provider payment processing and buyer-library access still require normal testing with another account. No sample order, purchase, review or engagement was created by this import.
