# Feature Specification: Import Shelter Data Package

**Feature Branch**: `[021-import-shelter-data]`  
**Created**: 2026-08-29  
**Status**: Draft  
**Input**: User description: "Add a new feature to import shelter data. the inocming data will merge with existing data. the shelter records with the latest updated date/time will win. The imported data will have the same structure as the current shelter export. a json file that will be imported into the sqlite db, history markdown files, and photos. All photos will placed in the photos folder under the shelter folder."

## Clarifications

### Session 2026-08-29

- Q: What input form must the import workflow accept? → A: The current export ZIP only.
- Q: How must an operator approve database and file changes? → A: Preview the merge first, then
  explicitly apply it.
- Q: How is the import process started? → A: An Import button next to the Export button.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Import an Export Package (Priority: P1)

As an operator, I want to click an Import button next to Export and import a package produced by
the shelter export so that shelter records, reference data, history markdown files, and photos
become available in the local repository without manual copying.

**Why this priority**: Importing the complete package is the core value of the feature and enables
data exchange between repository copies.

**Independent Test**: Click Import, select a valid export package in a fixture repository, and
verify that its JSON records are present in the local data store, its history files are present
under the matching shelter folders, and its photos are present under each shelter's `photos`
folder.

**Acceptance Scenarios**:

1. **Given** a valid current export package containing `shelters.json` and shelter folders, **When**
   the operator clicks Import next to Export and selects the package, **Then** the importer
   validates it and presents a merge preview without changing local data.
2. **Given** a package contains a new shelter, **When** the import completes, **Then** the shelter
   and its associated records and files are available locally.
3. **Given** a package contains a history markdown file and photos for a shelter, **When** the
   import completes, **Then** the history file is stored in that shelter's folder and every photo
   is stored in that shelter's `photos` folder.
4. **Given** a merge preview is available, **When** the operator explicitly confirms it, **Then**
   the importer applies the previewed merge and reports the result.

### User Story 2 - Prefer the Most Recent Records (Priority: P1)

As an operator, I want conflicting records resolved by their update date so that importing a
package does not replace newer local work with older data.

**Why this priority**: Deterministic conflict resolution is essential for safely merging data from
multiple repository copies.

**Independent Test**: Prepare local and incoming versions of the same shelter and related records
with older, newer, and equal update timestamps, then verify the expected version remains for each
case.

**Acceptance Scenarios**:

1. **Given** an incoming shelter record has a later `updated` timestamp than the matching local
   record, **When** the package is imported, **Then** the incoming shelter values become the local
   values.
2. **Given** an incoming shelter record has an earlier `updated` timestamp than the matching local
   record, **When** the package is imported, **Then** the local shelter values remain unchanged.
3. **Given** incoming and local versions have the same `updated` timestamp, **When** the package is
   imported, **Then** the local version wins deterministically.

### User Story 3 - Re-run an Import Safely (Priority: P1)

As an operator, I want to run the same import more than once so that retries do not create
duplicate shelters, photos, reference records, or files.

**Why this priority**: Imports can be interrupted or repeated during routine synchronization, and
reruns must be safe.

**Independent Test**: Import one package twice and compare record counts, file paths, and the second
run's summary with the state after the first run.

**Acceptance Scenarios**:

1. **Given** a package has already been imported successfully, **When** the operator imports it
   again, **Then** no duplicate records or photo files are created and existing records are
   reported as skipped or unchanged.
2. **Given** an import fails validation before merge, **When** the operator corrects the package and
   retries, **Then** the failed attempt leaves no partial database or file changes.

### User Story 4 - Review Import Results (Priority: P2)

As an operator, I want a clear import result so that I can confirm what changed and investigate
any rejected items.

**Why this priority**: A visible audit result makes a batch data operation safe to operate.

**Independent Test**: Import a package containing new, updated, unchanged, and invalid items and
verify that each item is accounted for in the result.

**Acceptance Scenarios**:

1. **Given** an import completes, **When** the result is shown, **Then** it reports counts for
   added, updated, unchanged, skipped, and failed records and identifies the imported package.
2. **Given** an individual file or record cannot be processed after package validation, **When**
   the import continues, **Then** the failure is reported with the affected shelter or record and
   other valid items are still processed.

### Edge Cases

- The package is missing `shelters.json`, contains invalid JSON, or does not match the current
  export structure; the import is rejected before local data changes.
- An incoming record has a missing or unparsable `updated` timestamp; it is rejected rather than
  winning a conflict by default.
- A shelter is matched by its stable identifier but has a changed slug; the latest accepted slug
  is used for future file placement without deleting unrelated existing files.
- A photo file is missing, unreadable, or points outside its shelter folder; that item is reported
  as failed and cannot create a dangling imported file record.
- Two imported photos resolve to the same destination name; identical content is reused, while
  conflicting content is reported instead of silently overwriting either file.
- An imported history file is absent; existing local history is retained and no empty file is
  created.
- The operator cancels before applying the import; no database or file changes occur.
- A package contains records for a shelter that is newer locally but has older related photos;
  each related record is resolved independently by its own update timestamp.

## Source of Truth & External Impact *(mandatory)*

### Canonical Inputs

- **Source Data**: The incoming current export package: root `shelters.json` with its
  `shelters`, `architectures`, `shelterCategories`, and `builders` arrays, nested photo/source/map
  marker records, per-shelter history markdown files, and per-shelter photo files. Existing local
  SQLite records and files under `shelters/` are the merge baseline.
- **Derived Outputs**: Merged SQLite shelter, reference, photo, source, and map-marker records;
  history markdown files under `shelters/{slug}/`; photos under `shelters/{slug}/photos/`; and a
  per-run import audit result.
- **Out-of-Repo Consumers**: None. The imported data remains repository-owned; later export or
  publishing workflows consume the merged local state.

### Contracts & Operations

- **Contract Artifacts**: `specs/021-import-shelter-data/contracts/import-package.md`, defining
  the accepted package layout, JSON shape, matching rules, timestamp rules, and result format.
- **Operator Documentation**: `specs/021-import-shelter-data/quickstart.md`, documenting package
  selection, dry-run/apply operation, expected destination paths, validation, and rerun checks.
- **Theme/External Code Boundary**: No external presentation code is changed. The import ends at
  the repository's local database and asset folders.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: The system MUST provide an Import button next to the Export button. Clicking Import
  MUST let an operator select and import a current export ZIP with `shelters.json` at the archive
  root and one folder per shelter.
- **FR-002**: The system MUST validate the JSON structure, required identifiers, update timestamps,
  referenced files, and package paths before changing the local database or repository files.
- **FR-003**: The system MUST merge every top-level reference record and nested shelter record from
  the package into the corresponding local data, inserting records that do not already exist.
- **FR-004**: The system MUST match shelters by stable shelter identifier, using the shelter slug
  only as a compatibility fallback when a stable identifier is unavailable.
- **FR-005**: For matching records, the system MUST apply the incoming record only when its
  `updated` timestamp is later than the local record's timestamp. The local record MUST win ties
  and records with earlier incoming timestamps.
- **FR-006**: The latest-wins rule MUST apply independently to shelters, reference records, photos,
  sources, and map markers; records absent from the incoming package MUST NOT be deleted locally.
- **FR-007**: The system MUST copy an accepted shelter's history markdown file to
  `shelters/{slug}/{filename}.md` and MUST copy every accepted photo to
  `shelters/{slug}/photos/{filename}`.
- **FR-008**: Imported photo records MUST reference their normalized local path under the shelter's
  `photos` folder, and the importer MUST prevent duplicate photo records and duplicate files on
  rerun.
- **FR-009**: The system MUST reject path traversal, absolute paths, and package references that
  resolve outside the selected package or the repository's shelter root.
- **FR-010**: The system MUST present a dry-run merge preview before applying any import and MUST
  report planned additions, updates, unchanged records, file copies, and failures without changing
  the database or repository files.
- **FR-011**: The system MUST apply database changes as one atomic merge; a validation or database
  failure MUST leave no partial database merge, and staged files MUST be cleaned up.
- **FR-012**: The system MUST be safe to rerun with the same package, producing no duplicate
  records or files and no additional changes after the first successful import.
- **FR-013**: The system MUST continue after an item-level file or record failure when the package
  passed overall validation, and MUST report the affected item and reason.
- **FR-014**: The system MUST provide a per-run audit result with package identity, mode, counts of
  added, updated, unchanged, skipped, and failed items, and enough item detail to retry failures.
- **FR-015**: The system MUST require explicit operator confirmation after the preview and provide
  clear feedback for successful, cancelled, partially completed, and rejected imports.

### Import Failure Semantics

- Package validation failures, including malformed JSON, unsafe paths, a missing root manifest,
  invalid package structure, and changed package fingerprints, MUST reject the import before any
  database or repository-file write.
- Item-level failures discovered while validating or applying an otherwise valid package, such as a
  missing/unreadable referenced file, identity collision, or conflicting photo basename, MUST skip
  only the affected item, continue valid items, and produce a `partial` result when at least one
  valid item is applied.
- Fatal apply failures, including SQLite transaction errors or staged-file promotion errors, MUST
  roll back the complete database transaction and all staged or replaced files.

### Key Entities *(include if feature involves data)*

- **Import Package**: A current export ZIP containing `shelters.json`, shelter history files, and
  shelter photo files.
- **Shelter Record**: A normalized shelter entry identified by stable id or slug and resolved by
  its `updated` timestamp.
- **Reference Record**: An architecture, shelter category, builder, source, or map marker record
  included in the export and merged independently.
- **Photo Record**: A shelter-linked image record plus its normalized local file path and source
  file.
- **History File**: A shelter's markdown history document stored at the shelter root.
- **Import Run**: One dry-run or applied import with per-item outcomes and aggregate counts.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: An operator can import a valid package containing up to 300 shelters and 3,000
  photos in under 60 seconds on the repository's normal workstation.
- **SC-002**: In conflict tests, 100% of matching records retain the version with the later
  `updated` timestamp, and 100% of equal-timestamp conflicts retain the local version.
- **SC-003**: Re-importing an unchanged package produces zero duplicate database records, zero
  duplicate files, and zero additional updates.
- **SC-004**: For every import run, 100% of selected records and files appear in exactly one
  outcome category in the operator's result.
- **SC-005**: After a successful import, 100% of imported photos that have valid source files are
  located under their shelter's `photos` folder, and each imported history file is located under
  its shelter folder.
- **SC-006**: A rejected or cancelled import leaves the local database and repository asset tree
  unchanged.

## Assumptions

- The current export is a dated ZIP containing root-level `shelters.json` and per-shelter folders;
  the importer consumes that ZIP rather than a JSON document with no asset folders.
- Exported shelter, photo, source, map-marker, architecture, category, and builder identifiers are
  stable between repository copies. Slug matching is only a fallback.
- Exported records contain valid ISO 8601 `updated` values. Records without usable timestamps are
  invalid input rather than implicitly newer or older.
- Merge is additive and non-destructive: records and files absent from the incoming package are
  retained, and the importer does not delete or archive existing data.
- A photo's destination filename is its package basename, and the database stores the
  shelter-relative path `{slug}/photos/{filename}` used by existing photo workflows.
- A history file has no independent timestamp in the export contract. It is copied or replaced only
  when its associated incoming shelter record wins; otherwise the existing history file is
  preserved.
- Existing photo files are preserved when the incoming record does not win; accepted newer files
  may replace the matching destination file.
- The normal workflow always previews the merge and requires explicit confirmation before applying
  changes.
- The import is local-only and does not publish or upload data to an external service.
