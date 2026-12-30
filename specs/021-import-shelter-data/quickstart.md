# Quickstart: Import Shelter Data Package

## Prerequisites

- A current export ZIP produced by the app's **Export** button.
- A clean backup or versioned copy of the repository before a first import.
- The app opened with the intended local database and `shelters/` directory.

## Import a Package

1. Open the app and click **Import** beside **Export** in the header.
2. Select the current export `.zip`.
3. Review the preview counts for added, updated, unchanged, skipped, failed, and file operations.
4. Confirm the preview to apply the merge, or cancel to leave local data unchanged.
5. Confirm that the completion result identifies the package and accounts for every item.

The preview is tied to the package SHA-256 fingerprint. If the ZIP changes before confirmation,
apply is rejected and no local state is written.

Imported files are placed at:

```text
shelters/{slug}/{history-file}.md
shelters/{slug}/photos/{photo-file}
```

## Verify Merge Behavior

Use a fixture package or two repository copies containing:

- a new shelter;
- a newer incoming shelter record;
- an older incoming shelter record;
- an equal-timestamp conflict;
- a new and an updated photo;
- a history markdown file;
- a missing or conflicting file.

Expected behavior:

- newer incoming records win;
- local records win ties and older incoming conflicts;
- records absent from the package remain local;
- photos are under each shelter's `photos` folder;
- item-level failures identify the affected item while valid items continue;
- fatal database or file-promotion failures leave no partial database or file changes.
- a missing asset, identity collision, or conflicting destination basename is item-level: valid
  records continue and the result is `partial`; malformed packages and changed fingerprints are
  package-level rejections.

## Verify Rerun Safety

Import the same ZIP again. The second result must show unchanged/skipped items, no duplicate rows,
no duplicate photo files, and no additional updates.

## Focused TDD Validation

Run the smallest relevant tests while implementing each vertical slice:

```zsh
npm test -- --runInBand tests/integration/import_shelter_data.test.ts tests/contract/import_ipc.test.ts tests/contract/preload_import.test.ts
npm test -- --runInBand tests/unit/app_header_import.test.tsx tests/unit/import_modal.test.tsx
npm run typecheck
```

Each new behavior should follow RED (one failing public-behavior test), GREEN (minimum code), and
then refactor only after the focused tests pass.

The performance check uses a fixture with 300 shelters and 3,000 photos and must complete in under
60 seconds on the normal development workstation.
