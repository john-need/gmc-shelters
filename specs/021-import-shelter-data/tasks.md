---

description: "Executable task list for importing shelter data packages"
---

# Tasks: Import Shelter Data Package

**Input**: Design documents from `/specs/021-import-shelter-data/`
**Prerequisites**: plan.md, spec.md, research.md, data-model.md, contracts/import-package.md, quickstart.md
**Tests**: Required. Follow vertical TDD: write one public-behavior test, confirm RED, implement the minimum GREEN change, then continue.
**Organization**: Tasks are grouped by user story so each story can be implemented and tested as an incremental slice.

## Phase 1: Setup (Shared Infrastructure)

**Purpose**: Add only shared setup required by the import workflow.

- [x] T001 Declare the existing `extract-zip` package as a direct dependency in `package.json` and `package-lock.json`

---

## Phase 2: Foundational (Blocking Prerequisites)

**Purpose**: Define the shared contracts that every story uses before implementing behavior.

**⚠️ CRITICAL**: No user story work can begin until this phase is complete.

- [x] T002 Add `IMPORT_PREVIEW` and `IMPORT_APPLY` channel names plus shared `ImportPreview`, `ImportRunResult`, and IPC request/result types in `src/shared/ipc-types.ts`
- [x] T003 [P] Extend the Electron test mock with ZIP file-picker behavior and include the constitution-aligned test directories in `jest.config.cjs` in `src/main/__mocks__/electron.ts` and `jest.config.cjs`

**Checkpoint**: Shared import contracts and test boundaries are ready; user-story TDD slices can begin.

---

## Phase 3: User Story 1 - Import an Export Package (Priority: P1) 🎯 MVP

**Goal**: Select a current export ZIP, preview it, and apply a valid merge that stores shelter data, history, and photos locally.

**Independent Test**: Use a temporary repository and valid export ZIP, preview it without writes, explicitly apply it, then verify imported records and files exist at the documented destinations.

### Vertical TDD Slices for User Story 1 ⚠️

- [x] T004 [US1] Write the first failing public-behavior test for `previewImport` accepting a current export ZIP and returning its package identity and planned counts in `tests/integration/import_shelter_data.test.ts`
- [x] T005 [US1] Implement ZIP extraction, SHA-256 fingerprinting, and read-only preview behavior in `src/main/import/index.ts`
- [x] T006 [US1] Add failing validation tests for missing `shelters.json`, malformed JSON, unsafe archive paths, and invalid package structure leaving the temporary repository unchanged in `tests/integration/import_shelter_data.test.ts`
- [x] T007 [US1] Implement runtime JSON, required-field, referenced-file, and package-path validation in `src/main/import/index.ts`
- [x] T008 [US1] Add failing integration tests for applying a valid new shelter package, writing SQLite records, copying history to `shelters/{slug}/`, and copying photos to `shelters/{slug}/photos/` in `tests/integration/import_shelter_data.test.ts`

- [x] T009 [US1] Add failing contract assertions for the Import package layout, validation, and documented destination paths in `tests/contract/import_shelter_data.test.ts`
- [x] T010 [US1] Implement the minimum transactional merge for new shelter/reference/photo/source/map-marker records and staged history/photo file promotion in `src/main/import/index.ts`
- [x] T011 [US1] Update the accepted ZIP layout and preview/apply operator steps in `specs/021-import-shelter-data/contracts/import-package.md` and `specs/021-import-shelter-data/quickstart.md`

**Checkpoint**: A valid package can be previewed and explicitly applied as a complete, independently testable import.

---

## Phase 4: User Story 2 - Prefer the Most Recent Records (Priority: P1)

**Goal**: Merge matching records independently so later `updated` timestamps win and local ties or newer local records remain unchanged.

**Independent Test**: Import fixtures containing newer, older, and equal-timestamp shelter and related records and verify the resulting public data and relationships.

### Vertical TDD Slices for User Story 2 ⚠️

- [x] T012 [US2] Write failing tests for new/older/newer/equal shelter timestamps with local-wins tie behavior in `tests/integration/import_shelter_data.test.ts`
- [x] T013 [US2] Implement stable shelter ID/slug matching, timestamp comparison, local-tie retention, and incoming-to-local ID maps in `src/main/import/index.ts`
- [x] T014 [US2] Add failing tests for independent latest-wins decisions across architectures, categories, builders, sources, map markers, photos, and shelter-source links with local foreign-key remapping in `tests/integration/import_shelter_data.test.ts`

- [x] T015 [US2] Implement independent reference, source-link, photo, and map-marker merges using the local ID maps while retaining records absent from the package in `src/main/import/index.ts`
- [x] T016 [US2] Document latest-wins ordering, identity fallback, ID-collision failures, and additive retention in `specs/021-import-shelter-data/contracts/import-package.md` and `specs/021-import-shelter-data/data-model.md`

**Checkpoint**: Conflict resolution is deterministic and independently verifiable without rerun or UI behavior.

---

## Phase 5: User Story 3 - Re-run an Import Safely (Priority: P1)

**Goal**: Make repeated imports duplicate-safe and recoverable without partial database or filesystem state.

**Independent Test**: Apply one ZIP twice, compare record/file counts and outcomes, then force a staging/database failure and verify cleanup and restoration.

### Vertical TDD Slices for User Story 3 ⚠️

- [x] T017 [US3] Write failing rerun tests proving the same ZIP produces no duplicate records, duplicate files, or additional updates on the second apply in `tests/integration/import_shelter_data.test.ts`
- [x] T018 [US3] Implement idempotent record/file matching and identical-content photo reuse in `src/main/import/index.ts`
- [x] T019 [US3] Add failing tests for missing/unreadable referenced files, identity collisions, conflicting destination basenames, changed package fingerprint, cancellation, item-level continuation, and fatal rollback in `tests/integration/import_shelter_data.test.ts`

- [x] T020 [US3] Implement conflict reporting, package-fingerprint revalidation, staged-file rollback, and structured per-item audit outcomes with existing logger emission in `src/main/import/index.ts`
- [x] T021 [US3] Update rerun, collision, cancellation, failure-semantics, and rollback validation steps in `specs/021-import-shelter-data/quickstart.md`

**Checkpoint**: Repeated and interrupted imports are safe, auditable, and independently testable.

---

## Phase 6: User Story 4 - Review Import Results (Priority: P2)

**Goal**: Expose the import workflow through the application and show operators the preview and final audit result.

**Independent Test**: Click Import beside Export, select a ZIP, inspect the preview, cancel or confirm, and verify the correct UI state and result.

### Vertical TDD Slices for User Story 4 ⚠️

- [x] T022 [US4] Write failing IPC handler tests for ZIP selection, preview response, apply payload, cancellation, and import errors in `tests/contract/import_ipc.test.ts`
- [x] T023 [US4] Implement `IMPORT_PREVIEW` and `IMPORT_APPLY` handlers, register them from the main process entry point, and apply native ZIP filtering in `src/main/ipc/import.ts` and `src/main/index.ts`
- [x] T024 [US4] Write failing preload bridge tests for import methods invoking `IMPORT_PREVIEW` and `IMPORT_APPLY` in `tests/contract/preload_import.test.ts`
- [x] T025 [US4] Expose typed import preview/apply methods through the preload bridge and renderer noop API in `src/main/preload.ts`, `src/shared/ipc-types.ts`, and `src/renderer/hooks/useIpc.ts`
- [x] T026 [US4] Write failing renderer tests that the Import button appears directly beside Export, opens the preview, disables both actions during import, and handles picker cancellation in `tests/unit/app_header_import.test.tsx`
- [x] T027 [US4] Add the Import button beside Export and wire the header preview/apply lifecycle in `src/renderer/components/AppShell/AppHeader.tsx`
- [x] T028 [US4] Write failing modal tests for preview counts, explicit confirmation, cancel, success, partial failure, and rejected states in `tests/unit/import_modal.test.tsx`
- [x] T029 [US4] Implement preview/confirmation/result/error/cancel states in `src/renderer/components/ImportModal/ImportModal.tsx`
- [x] T030 [US4] Write failing end-to-end UI/IPC assertions that every preview and result count is surfaced to the operator in `tests/contract/import_ipc.test.ts` and `tests/unit/import_modal.test.tsx`

- [x] T031 [US4] Implement any remaining result-count propagation required by the failing UI/IPC assertions in `src/main/ipc/import.ts` and `src/renderer/components/ImportModal/ImportModal.tsx`

**Checkpoint**: The complete Import button workflow is visible, confirmable, and independently testable.

---

## Phase 7: Polish & Cross-Cutting Concerns

**Purpose**: Final checks across all user stories without adding speculative behavior.

- [x] T032 [P] Add the 300-shelter/3,000-photo performance benchmark asserting completion under 60 seconds in `tests/integration/import_performance.test.ts`
- [x] T033 [P] Reconcile implementation details with the ZIP/JSON contract and operator instructions in `specs/021-import-shelter-data/contracts/import-package.md` and `specs/021-import-shelter-data/quickstart.md`
- [x] T034 Run focused import, IPC, preload, renderer, and performance test suites and correct regressions without weakening public-behavior assertions in `tests/integration/import_shelter_data.test.ts`, `tests/integration/import_performance.test.ts`, `tests/contract/import_ipc.test.ts`, `tests/contract/preload_import.test.ts`, `tests/unit/app_header_import.test.tsx`, and `tests/unit/import_modal.test.tsx`
- [x] T035 Run `npm run typecheck` and `npm run lint` for the completed import workflow in `package.json`
- [x] T036 Verify preview, explicit apply, cancellation, changed-package rejection, rerun idempotency, audit accounting, failure rollback, and the under-60-second performance threshold against `specs/021-import-shelter-data/quickstart.md`

---

## Dependencies & Execution Order

### Phase Dependencies

- **Setup (Phase 1)**: T001 has no dependencies.
- **Foundational (Phase 2)**: T002-T003 depend on T001 and block user stories.
- **User Story 1 (Phase 3)**: T004-T011 depend on T002-T003 and execute in listed RED → GREEN order.
- **User Story 2 (Phase 4)**: T012-T016 depend on the completed US1 import path and execute in listed RED → GREEN order.
- **User Story 3 (Phase 5)**: T017-T021 depend on the completed US2 merge path and execute in listed RED → GREEN order.
- **User Story 4 (Phase 6)**: T022-T031 depend on the completed main-process import API from US1-US3 and execute in listed RED → GREEN order.
- **Polish (Phase 7)**: T032-T036 depend on all desired user stories.

### User Story Dependencies

- **US1** is the MVP and establishes package validation, basic merge, and file placement.
- **US2** depends on US1's merge path and adds conflict resolution for all entities.
- **US3** depends on US2's identity maps and adds rerun/rollback/audit guarantees.
- **US4** depends on the stable public import behavior from US1-US3 and adds application wiring.

### Parallel Opportunities

- T003 can run in parallel with T002 after T001.
- T032 and T033 can run in parallel after all user stories are behaviorally GREEN because they target separate files.

## Implementation Strategy

### MVP First (User Story 1 Only)

1. Complete T001-T003.
2. Complete the US1 RED → GREEN slices T004-T011.
3. Validate preview-only behavior, explicit apply, database insertion, history placement, and photo placement.

### Incremental Delivery

1. Add US2 timestamp conflict resolution and foreign-key mapping.
2. Add US3 idempotency, rollback, and audit guarantees.
3. Add US4 IPC, preload, Import modal, and header button.
4. Complete cross-cutting documentation and verification.

### TDD Rule

Within every story, never batch all tests before implementation. Execute one failing public-behavior
test, implement only enough code to pass it, then proceed to the next behavior. Refactor only after
the story's focused tests are GREEN.

## Notes

- Every task uses the required `- [ ] T###` format and names the file path it changes.
- `[P]` is used only for tasks targeting different files with no incomplete dependency.
- No SQLite migration task exists because the plan returns and logs the import audit rather than adding a new table.
