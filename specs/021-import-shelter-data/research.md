# Research: Import Shelter Data Package

## Decision 1: Implement the import in the existing Electron TypeScript application

- **Decision**: Add the import workflow beside the existing export workflow under `src/main/`,
  expose it through the existing preload/shared IPC bridge, and trigger it from `AppHeader`.
- **Rationale**: The current Export action already runs in the Electron main process and the
  repository's SQLite access is TypeScript-based. Keeping import there reuses the existing
  application entry point, database connection, dialogs, and renderer state patterns.
- **Alternatives considered**: A new Python CLI was rejected because it would duplicate the
  application's data access and require a second operator workflow; a remote sync service is out
  of scope because the repository is the source of truth.

## Decision 2: Extract the current export ZIP with `extract-zip`

- **Decision**: Use the `extract-zip` package already installed transitively through Electron,
  and declare it directly in the application manifest so the import does not rely on an incidental
  dependency tree.
- **Rationale**: The input is explicitly the current export ZIP and the app targets macOS and
  Windows. A small, existing Node package avoids platform-specific shell commands and does only
  the required extraction work.
- **Alternatives considered**: The host `unzip` command was rejected because it is not a reliable
  Windows runtime dependency; implementing ZIP parsing locally was rejected as unnecessary code.

## Decision 3: Validate the export shape before any local mutation

- **Decision**: Validate the extracted root `shelters.json`, its required top-level arrays and
  package paths before creating a merge preview or applying changes. Treat malformed structure,
  unsafe paths, and changed fingerprints as package failures; report missing or unreadable
  individual assets as item-level failures so valid items can continue. Reuse the installed `zod`
  package for runtime JSON validation.
- **Rationale**: Import is a trust boundary for both data and filesystem paths. Early package
  validation makes malformed packages and path traversal fail safely before SQLite or local files
  are changed, while item-level asset failures cannot create dangling references.
- **Alternatives considered**: TypeScript-only types were rejected because they disappear at
  runtime; treating every missing asset as a package failure was rejected because valid items must
  continue and be audited.

## Decision 4: Use a two-step preview/apply flow tied to the selected package

- **Decision**: The Import button opens a ZIP picker and produces a preview. Apply requires explicit
  confirmation and revalidates the same package plus its SHA-256 fingerprint before writing.
- **Rationale**: This matches the clarification, lets operators inspect impact, and prevents a
  package from changing between preview and apply without detection.
- **Alternatives considered**: Immediate apply with optional dry-run was rejected by the confirmed
  safety requirement; a durable preview database table was rejected because the preview is
  short-lived and the result can remain in memory.

## Decision 5: Merge existing tables transactionally with stable-ID maps

- **Decision**: Merge reference records first, then shelters, then sources/joins, photos, and map
  markers while mapping incoming IDs to local IDs. Match shelters by ID with slug fallback,
  compare each matching record's `updated` timestamp, keep local data on ties, and retain records
  absent from the package.
- **Rationale**: Existing tables use integer foreign keys, and a package can contain IDs that do
  not exist in the receiving database. Explicit maps preserve relationships without assuming that
  new records can safely reuse incoming primary keys.
- **Alternatives considered**: Replacing whole tables was rejected because it deletes local data;
  matching only by slug or filename was rejected because it cannot preserve stable relationships
  or distinguish changed content reliably.

## Decision 6: Stage files separately from the committed database merge

- **Decision**: Extract into a temporary directory, validate and prepare destination copies under a
  temporary staging area, then promote files and commit the SQLite transaction with backups for
  replaced files. Item-level failures skip only affected items; fatal database or promotion
  failures restore replaced files and remove new/staged files.
- **Rationale**: The workflow must not leave database rows pointing at absent files, must not
  overwrite unrelated paths, and must be safe to retry while preserving valid work after an
  item-level failure.
- **Alternatives considered**: Copying directly into `shelters/` during row processing was rejected
  because a later database or file error could leave a partial import.

## Decision 7: Apply TDD as vertical public-behavior slices

- **Decision**: Each implementation slice begins with one failing test through the public import,
  IPC, or renderer interface, adds the minimum code to pass, and refactors only after GREEN.
- **Rationale**: The repository constitution requires tests before automation and migration work,
  while public behavior tests survive internal changes better than helper-level tests.
- **Alternatives considered**: Writing every test before implementation was rejected as horizontal
  slicing that would encode unverified internals and increase speculative work.
