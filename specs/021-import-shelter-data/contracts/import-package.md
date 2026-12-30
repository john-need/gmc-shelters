# Contract: Shelter Data Import Package

**Feature**: `021-import-shelter-data`  
**Input**: Current shelter export ZIP  
**Owner**: GMC Shelters desktop application

## ZIP Layout

The importer accepts only the current export ZIP. The archive must contain:

```text
gmc-shelters-export-YYYYMMDD.zip
├── shelters.json
└── {shelter-slug}/
    ├── {shelter-slug}.md       (optional history file)
    └── {photo files}           (photo files from the current export)
```

`shelters.json` must be at the archive root. Archive paths must be relative and must not contain
`..`, absolute-path prefixes, or references outside the shelter folder named by the record's slug.

## JSON Input

The root JSON object is the current export shape:

```json
{
  "shelters": [],
  "architectures": [],
  "shelterCategories": [],
  "builders": []
}
```

Each shelter contains its nested `architecture`, `builder`, `category`, `photos`, `sources`, and
`mapMarkers` values as defined by
[`specs/020-shelter-export-json/contracts/shelters-json-schema.md`](../../020-shelter-export-json/contracts/shelters-json-schema.md).
The importer preserves fields it does not need to interpret and requires usable `id`, `slug`, and
`updated` values for records being merged.

The manifest is validated before preview/apply. Missing referenced photo files are item failures;
malformed JSON, missing arrays, invalid timestamps, traversal paths, and missing `shelters.json`
reject the package without local writes.

## Destination Layout

- History: `shelters/{slug}/{filename}.md`
- Photo: `shelters/{slug}/photos/{basename}`
- Database photo `file_name`: shelter-relative path `{slug}/photos/{basename}`

The importer creates destination directories as needed. It never deletes files or records that are
absent from the incoming package.

## Identity and Conflict Resolution

- Shelters match by stable `id`; slug is the compatibility fallback.
- Related records match by stable ID in their owning shelter context, with stable-name or
  bibliographic fallback only where required to avoid duplicate lookup records.
- Incoming records with a later `updated` timestamp replace matching local values.
- Local values win equal timestamps and incoming records with earlier timestamps.
- New records are inserted and receive local IDs when the incoming ID is unavailable or already
  used by a different local identity.
- A conflicting ID or same-shelter photo basename with different content is reported as failed;
  it is never silently overwritten.
- Records absent from the package remain local.
- A history file is accepted only with its associated winning shelter record because history files
  do not carry an independent `updated` value.
- A local record wins equal timestamps and older incoming timestamps. Stable-ID collisions with a
  different identity and conflicting photo basenames are item failures, not overwrites.

## Operator Flow

1. Operator clicks **Import** beside **Export** in the application header.
2. The native file picker allows a current `.zip` export to be selected.
3. The app validates the package and displays a preview of additions, updates, unchanged items,
   skipped items, failures, and file operations.
4. Operator explicitly confirms the preview.
5. The app rechecks the package fingerprint, applies the merge, cleans temporary files, and
   reports the result.
6. Cancelling the picker or preview performs no local writes.

## IPC Contract

### `IMPORT_PREVIEW`

Renderer invokes with no arguments. Main opens the ZIP picker and returns either:

```ts
{ cancelled: true }
```

or:

```ts
{
  cancelled: false,
  packagePath: string,
  packageName: string,
  packageSha256: string,
  canApply: boolean,
  counts: {
    added: number,
    updated: number,
    unchanged: number,
    skipped: number,
    failed: number,
    filesToCopy: number,
    filesToReplace: number
  },
  items: Array<{
    entity: string,
    identifier: string | number,
    action: 'added' | 'updated' | 'unchanged' | 'skipped' | 'failed',
    reason?: string
  }>
}
```

### `IMPORT_APPLY`

Renderer invokes with `{ packagePath, packageSha256 }`. Main revalidates the package and returns:

```ts
{
  status: 'applied' | 'partial' | 'rejected' | 'cancelled',
  packageName: string,
  packageSha256: string,
  counts: {
    added: number,
    updated: number,
    unchanged: number,
    skipped: number,
    failed: number,
    filesCopied: number,
    filesReplaced: number
  },
  items: Array<{
    entity: string,
    identifier: string | number,
    shelterSlug?: string,
    action: 'added' | 'updated' | 'unchanged' | 'skipped' | 'failed',
    reason?: string
  }>
}
```

## Safety and Rerun Guarantees

- Preview never changes SQLite or repository files.
- Invalid JSON, unsafe paths, a missing root manifest, invalid package structure, and changed
  package fingerprints are package validation failures and reject apply before merge.
- Missing or unreadable individual referenced files, identity collisions, and conflicting photo
  basenames are item-level failures; valid items continue and the result is `partial` when any
  valid item is applied. A failed photo item never creates a dangling database reference.
- SQLite transaction errors and staged-file promotion errors are fatal apply failures; the complete
  database transaction and all staged/replaced files are rolled back.
- Importing the same package twice produces no duplicate rows, duplicate files, or additional
  updates after the first successful apply.
- Every item is represented in the preview/result audit, including failures and skips.
- Item failures continue valid work and return `partial` when at least one item is applied; SQLite
  or file-promotion failures are fatal and restore the complete pre-import state.
