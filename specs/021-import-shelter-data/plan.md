# Implementation Plan: Import Shelter Data Package

**Branch**: `021-import-shelter-data` | **Date**: 2026-08-29 | **Spec**: [spec.md](./spec.md)
**Input**: Feature specification from `/specs/021-import-shelter-data/spec.md`

## Summary

Add an Import button beside Export in the Electron app header. The button selects a current
export ZIP, validates its `shelters.json` and shelter folders, shows a merge preview, and applies
the merge only after explicit confirmation. The main process will merge the existing SQLite
tables using stable identifiers and per-record `updated` timestamps, stage history and photo
files safely, and return an auditable result. The implementation will be developed as vertical
TDD slices: one behavior test, the smallest implementation, then the next behavior.

## Technical Context

**Language/Version**: TypeScript 5.6, Node.js in Electron 32 main process, React 18 renderer  
**Primary Dependencies**: Existing `better-sqlite3`, `zod`, Electron IPC/dialogs, Node `fs`/`path`/
`crypto`; `extract-zip` is already installed transitively with Electron and will be declared
directly so ZIP import does not depend on an incidental package tree  
**Storage**: `database/gmc_shelters.sqlite`; existing `shelters`, `photos`, `sources`,
`shelter_sources`, `map_markers`, `architectures`, `categories`, and `builders` tables; markdown
and media under `shelters/{slug}/`  
**Testing**: Jest with `ts-jest` and React Testing Library; tests under the constitution-aligned
`tests/unit/`, `tests/integration/`, and `tests/contract/` directories; real temporary
SQLite/filesystem fixtures for merge behavior, focused IPC tests, contract tests for the ZIP/JSON
shape, and renderer tests for the Import button and preview confirmation  
**Target Platform**: Electron desktop app on macOS and Windows; no remote service or external
consumer  
**Project Type**: Single Electron application with `src/main`, `src/renderer`, `src/shared`,
`src/types`, and constitution-aligned tests under `tests/`  
**Performance Goals**: Import a package with up to 300 shelters and 3,000 photos in under
60 seconds on the normal development workstation  
**Constraints**: The current export ZIP is the only input; `shelters.json` is at the archive root;
preview precedes apply; local data is additive and non-destructive; newer `updated` timestamps
win and local records win ties; database changes are transactional; paths are confined to the
selected archive and repository shelter root; reruns create no duplicates; no remote publishing  
**Scale/Scope**: Adds one main-process import workflow, one shared IPC surface, one header button,
one preview modal, contract/operator documentation, and focused tests; no WordPress changes and
no new SQLite tables or migration

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

- [x] Source of truth identified: incoming current export ZIP plus existing SQLite tables and
      `shelters/` markdown/photo files are named; no remote system is used as a data source.
- [x] Test-first scope identified: failing public-behavior tests precede validator, merge,
      filesystem, IPC, preload, and renderer implementation in vertical TDD slices.
- [x] External contract coverage identified: the accepted ZIP/JSON and Import IPC/result shapes are
      documented in `contracts/import-package.md`; operator steps are documented in `quickstart.md`.
- [x] Idempotency and auditability identified: preview/apply, package hashing, stable identifiers,
      latest-wins rules, additive merges, path-safe staging, rerun behavior, and per-run results
      are defined.
- [x] Minimal-change fit identified: implementation stays in the existing `src/main`,
      `src/renderer`, `src/shared`, constitution-aligned `tests/`, and feature docs;
      no migration is needed because audit output is returned and logged rather than persisted.
- [x] WordPress/theme boundary respected: this feature is local-only and does not assume or modify
      unavailable external presentation code.

## Project Structure

### Documentation (this feature)

```text
specs/021-import-shelter-data/
├── plan.md
├── research.md
├── data-model.md
├── quickstart.md
├── contracts/
│   └── import-package.md
└── tasks.md              # /speckit-tasks output
```

### Source Code (repository root)

```text
src/
├── main/
│   ├── import/
│   │   └── index.ts             # ZIP validation, preview, apply orchestration
│   ├── ipc/
│   │   └── import.ts            # IMPORT_PREVIEW and IMPORT_APPLY handlers
│   ├── index.ts                 # main-process handler registration
│   ├── preload.ts               # expose import API
├── renderer/
│   ├── components/AppShell/
│   │   └── AppHeader.tsx        # Import button beside Export
│   ├── components/ImportModal/
│   │   └── ImportModal.tsx       # preview, confirm, cancel, result/error states
│   └── hooks/useIpc.ts           # renderer noop API
└── shared/ipc-types.ts           # channels and import contracts

tests/
├── contract/
│   ├── import_ipc.test.ts
│   └── preload_import.test.ts
├── integration/
│   ├── import_shelter_data.test.ts
│   └── import_performance.test.ts
└── unit/
    ├── app_header_import.test.tsx
    └── import_modal.test.tsx

database/
└── migrations/                   # unchanged; no new schema required
```

**Structure Decision**: Follow the existing `src/main/export/`, `src/main/ipc/`, preload, shared
IPC, and `AppHeader` patterns while placing new tests in the constitution-mandated
`tests/unit/`, `tests/integration/`, and `tests/contract/` directories. Keep import orchestration
in one main-process module until tests show a helper has a separate public responsibility; do not
create a generic synchronization framework. Use temporary directories and existing logger
facilities rather than adding a separate audit service.

## Phase 0: Research

Research is recorded in [research.md](./research.md). Decisions resolve the only implementation
unknowns: cross-platform ZIP extraction, validation of the existing export shape, two-step preview
and apply semantics, SQLite identity remapping, and safe filesystem/database sequencing.

## Phase 1: Design & Contracts

- [data-model.md](./data-model.md) defines the import package, preview, merge decisions, run
  result, existing table relationships, identity mapping, and state transitions.
- [contracts/import-package.md](./contracts/import-package.md) defines the ZIP layout, JSON
  requirements, destination paths, merge rules, IPC payloads, and result accounting.
- [quickstart.md](./quickstart.md) documents operator use, dry-run preview, confirmation, reruns,
  failure checks, and the focused TDD test commands.

## TDD Implementation Approach

Tests are written against public behavior in the constitution-aligned test directories and use real
temporary repositories/SQLite fixtures where practical. Complete each RED → GREEN cycle before
starting the next:

1. **RED/GREEN: validate a current export ZIP.** Test one preview behavior, implement it, then
   test validation failures and implement rejection without local changes.
2. **RED/GREEN: add and resolve shelter records.** Test new/older/newer/equal shelter records,
   implement the minimum identity and timestamp merge, then continue to related records.
3. **RED/GREEN: merge reference and child records.** Test independent latest-wins behavior for
   architectures, categories, builders, sources, map markers, and photos, then implement the
   required foreign-key mappings and additive retention.
4. **RED/GREEN: stage history and photos.** Test destination paths and history acceptance rules,
   implement staging/promotion, then test and implement collision and rollback behavior.
5. **RED/GREEN: prove rerun and audit behavior.** Test reruns and item-level/fatal failure
   semantics, then implement fingerprinting, rollback, and structured result logging.
6. **RED/GREEN: expose the workflow.** Test and implement IPC, preload, and renderer slices in
   sequence; finish with a full result-count behavior test.
7. **RED/GREEN: verify performance.** Add the 300-shelter/3,000-photo benchmark and require it to
   complete in under 60 seconds on the normal development workstation.
8. **Refactor only after GREEN.** Remove duplication revealed by passing slices, keep the public
   import interface stable, and rerun focused tests after each refactor.

## Complexity Tracking

| Item | Why Needed | Simpler Alternative Rejected Because |
|------|-----------|--------------------------------------|
| Direct `extract-zip` dependency declaration | ZIP input must work on both supported desktop platforms; it is already present through Electron | Calling the host `unzip` command is not available consistently on Windows and would add process/error-path handling |
| Import preview modal | The clarified workflow requires explicit confirmation before local writes | Applying immediately would violate the confirmed safety requirement |
