# Data Model: Import Shelter Data Package

## ImportPackage

- **Purpose**: The validated contents of one current export ZIP.
- **Inputs**: Root `shelters.json`, per-shelter history markdown files, and per-shelter photo files.
- **Key fields**:
  - `packagePath`: selected ZIP path
  - `packageName`: displayed filename
  - `packageSha256`: fingerprint checked again before apply
  - `shelters`: normalized shelter entries
  - `referenceRecords`: architectures, categories, builders, sources, and map markers
  - `files`: validated history/photo source paths
- **Validation**:
  - `shelters.json` must exist at the archive root and contain the current export top-level arrays.
  - Required IDs, slugs, shelter associations, and ISO 8601 `updated` values must be present.
  - Every referenced path must be relative, remain inside the selected package, and match its
    shelter folder.
  - Photo and history files must be readable before apply.

## ImportPreview

- **Purpose**: A read-only description of the merge that the operator must approve.
- **Key fields**:
  - package name and fingerprint
  - counts and item details for `added`, `updated`, `unchanged`, `skipped`, and `failed`
  - planned history copies, photo copies, replacements, and conflicts
  - `canApply` boolean
- **Lifecycle**:
  - `selected` -> `validated` -> `presented`
  - `presented` -> `applied` after explicit confirmation
  - `presented` -> `cancelled` when dismissed
  - any validation failure -> `rejected`

## ImportRunResult

- **Purpose**: The per-run audit returned to the renderer and written to the existing logger.
- **Key fields**:
  - `packageName`, `packageSha256`, `mode`
  - counts for `added`, `updated`, `unchanged`, `skipped`, `failed`
  - item outcomes with entity type, stable identifier, shelter slug, action, and reason
  - copied/replaced file counts
  - final status: `applied`, `cancelled`, `rejected`, or `partial`
- **Invariant**: Every selected record/file appears in exactly one outcome category.

## Existing SQLite Entities

The import writes the existing tables; it does not add an audit table or replace the schema.

| Entity | Table | Identity and relationships |
|---|---|---|
| Shelter | `shelters` | Match by `id`, fallback `slug`; owns photos, sources, markers, and history path |
| Architecture | `architectures` | Match by `id` or unique name; referenced by `shelters.architecture_id` |
| Category | `categories` | Match by `id` or unique category name; referenced by `shelters.category_id` |
| Builder | `builders` | Match by `id` or unique name; referenced by `shelters.builder_id` |
| Photo | `photos` | Match by `id` within shelter; references `shelters.id`; stores normalized file path |
| Source | `sources` | Match by `id` or stable bibliographic identity |
| Shelter source link | `shelter_sources` | Maps local shelter/source IDs and preserves relationship metadata |
| Map marker | `map_markers` | Match by `id`; references local shelter and photo IDs |

## Merge Rules

1. Incoming records that have no local identity are inserted with local primary keys; all incoming
   to local ID mappings are retained for child foreign keys.
2. A matching record is updated only when incoming `updated` is later than local `updated`.
3. Equal timestamps and earlier incoming timestamps retain the local record.
4. Records missing from the incoming package are retained; import never deletes local rows.
5. An incoming ID collision with a different shelter/record identity is a reported failure, not an
   implicit overwrite.
6. A newly accepted shelter uses its accepted slug for file placement. Existing unrelated files
   are not deleted when a slug changes.
7. A photo destination is `shelters/{slug}/photos/{basename}`. Identical existing content is
   reused; different content with the same basename is a reported conflict.
8. A history file is copied to `shelters/{slug}/{filename}.md` only when the associated incoming
   shelter record is accepted and the package contains that file. History has no independent
   timestamp in the export contract. An absent incoming history does not delete local history.

Stable-ID collisions with a different identity are item-level failures. Equal timestamps always
retain the local row. Incoming records and files absent from the package are additive retention,
not deletion instructions.

## Relationships and Ordering

- Reference rows are resolved before shelters so foreign keys can use local IDs.
- Shelter IDs are resolved before photos, sources, joins, and map markers.
- Photo IDs are resolved before shelter defaults and map-marker `photo_id` values.
- Existing photo ordering remains unchanged unless the incoming photo record is newer and includes
  a newer sort value.

## Atomicity and State

- No database writes occur during preview.
- Apply stages files, executes the row merge inside one SQLite transaction, and promotes/replaces
  files with rollback backups.
- Package validation failures reject before writes. Item-level missing/unreadable files, identity
  conflicts, or file conflicts skip the affected item and allow valid items to complete with a
  `partial` result; failed photo items never create dangling references. SQLite or staged-file
  promotion failures are fatal and roll back the transaction and all file changes.
- Successful apply removes staging and backups.
- Rejected, cancelled, or failed apply removes staging and restores any replaced files.
- Re-running the same package reaches `unchanged`/`skipped` outcomes without duplicate rows or
  files.
