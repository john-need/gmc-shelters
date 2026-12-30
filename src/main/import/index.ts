import crypto from 'crypto';
import extract from 'extract-zip';
import fs from 'fs';
import path from 'path';
import type Database from 'better-sqlite3';
import { getDb } from '../db/connection';
import { log } from '../logger';
import type {
  ImportAction,
  ImportApplyRequest,
  ImportCounts,
  ImportItemOutcome,
  ImportPreview,
  ImportRunResult,
} from '@shared/ipc-types';

type AnyRecord = Record<string, unknown>;
type ImportShelter = AnyRecord & {
  id: number; slug: string; updated: string; photos: AnyRecord[];
  sources: AnyRecord[]; mapMarkers: AnyRecord[];
};
type Package = {
  root: string;
  name: string;
  sha256: string;
  manifest: AnyRecord;
  shelters: ImportShelter[];
  architectures: AnyRecord[];
  categories: AnyRecord[];
  builders: AnyRecord[];
};
type Options = { db?: Database.Database; sheltersRoot?: string };

const EMPTY_COUNTS = (): ImportCounts => ({
  added: 0, updated: 0, unchanged: 0, skipped: 0, failed: 0,
  filesToCopy: 0, filesToReplace: 0, filesCopied: 0, filesReplaced: 0,
});

const isObject = (value: unknown): value is AnyRecord =>
  Boolean(value) && typeof value === 'object' && !Array.isArray(value);

function text(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

function integer(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value);
}

function timestamp(value: unknown): boolean {
  return typeof value === 'string' && value.length > 0 && Number.isFinite(Date.parse(value));
}

function safeRelative(value: unknown): value is string {
  if (typeof value !== 'string' || !value || path.isAbsolute(value)) return false;
  const normalized = value.replace(/\\/g, '/');
  return !normalized.split('/').includes('..') && !normalized.startsWith('/');
}

function inside(root: string, candidate: string): boolean {
  const relative = path.relative(path.resolve(root), path.resolve(candidate));
  return relative === '' || (relative !== '..' && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative));
}

function identifier(record: AnyRecord): string | number {
  return integer(record.id) || typeof record.id === 'string' ? record.id as string | number : '';
}

function outcome(
  entity: string,
  record: AnyRecord | string | number,
  action: ImportAction,
  reason?: string,
  shelterSlug?: string,
): ImportItemOutcome {
  return {
    entity,
    identifier: typeof record === 'object' ? identifier(record) : record,
    ...(shelterSlug ? { shelterSlug } : {}),
    action,
    ...(reason ? { reason } : {}),
  };
}

function mark(counts: ImportCounts, action: ImportAction): void {
  counts[action] += 1;
}

function recordUpdated(record: AnyRecord): string {
  return text(record.updated);
}

function wins(incoming: AnyRecord, local?: AnyRecord): ImportAction {
  if (!local) return 'added';
  return Date.parse(recordUpdated(incoming)) > Date.parse(recordUpdated(local)) ? 'updated' : 'unchanged';
}

function hashFile(filePath: string): string {
  return crypto.createHash('sha256').update(fs.readFileSync(filePath)).digest('hex');
}

function hashPackage(packagePath: string): string {
  return hashFile(packagePath);
}

function field(record: AnyRecord, camel: string, snake: string, fallback: unknown = null): unknown {
  return record[camel] ?? record[snake] ?? fallback;
}

function requireArray(manifest: AnyRecord, key: string): AnyRecord[] {
  if (!Array.isArray(manifest[key]) || manifest[key].some((item) => !isObject(item))) {
    throw new Error(`Invalid package: ${key} must be an array of objects`);
  }
  return manifest[key] as AnyRecord[];
}

function validateRecord(record: AnyRecord, entity: string): void {
  if (!integer(record.id)) throw new Error(`Invalid package: ${entity} has no integer id`);
  if (!timestamp(record.updated)) throw new Error(`Invalid package: ${entity} ${record.id} has an invalid updated timestamp`);
}

function validatePathReference(root: string, value: unknown, shelterSlug: string, kind: 'history' | 'photo'): string | null {
  if (value == null || value === '') return null;
  if (!safeRelative(value)) throw new Error(`Invalid package: unsafe ${kind} path`);
  const relative = String(value).replace(/\\/g, '/');
  const expectedPrefix = `${shelterSlug}/`;
  if (!relative.startsWith(expectedPrefix)) throw new Error(`Invalid package: ${kind} is outside shelter ${shelterSlug}`);
  if (kind === 'photo' && !relative.startsWith(`${shelterSlug}/photos/`)) {
    throw new Error(`Invalid package: photo is outside shelter photos folder`);
  }
  const resolved = path.resolve(root, relative);
  if (!inside(root, resolved)) throw new Error(`Invalid package: path escapes archive`);
  return resolved;
}

function validateManifest(root: string, manifest: AnyRecord): Package['manifest'] {
  if (!isObject(manifest)) throw new Error('Invalid package: manifest must be an object');
  const shelters = requireArray(manifest, 'shelters') as ImportShelter[];
  const architectures = requireArray(manifest, 'architectures');
  const categories = requireArray(manifest, 'shelterCategories');
  const builders = requireArray(manifest, 'builders');
  for (const [entity, records] of [
    ['architecture', architectures],
    ['category', categories],
    ['builder', builders],
  ] as const) records.forEach((record) => validateRecord(record, entity));

  const seenShelterIds = new Set<number>();
  const seenSlugs = new Set<string>();
  for (const shelter of shelters) {
    validateRecord(shelter, 'shelter');
    if (!text(shelter.slug) || !safeRelative(shelter.slug) || shelter.slug.includes('/')) {
      throw new Error(`Invalid package: shelter ${shelter.id} has an invalid slug`);
    }
    if (seenShelterIds.has(shelter.id) || seenSlugs.has(shelter.slug)) {
      throw new Error(`Invalid package: duplicate shelter identity ${shelter.id}/${shelter.slug}`);
    }
    seenShelterIds.add(shelter.id);
    seenSlugs.add(shelter.slug);
    if (!Array.isArray(shelter.photos) || !Array.isArray(shelter.sources) || !Array.isArray(shelter.mapMarkers)) {
      throw new Error(`Invalid package: shelter ${shelter.id} relations must be arrays`);
    }
    const history = isObject(shelter.history) ? field(shelter.history, 'filePath', 'file_path') : shelter.history;
    const historyPath = validatePathReference(root, history, shelter.slug, 'history');
    if (historyPath && path.extname(historyPath).toLowerCase() !== '.md') {
      throw new Error(`Invalid package: history must be markdown`);
    }
    for (const photo of shelter.photos) {
      validateRecord(photo, 'photo');
      if (!isObject(photo)) throw new Error(`Invalid package: malformed photo`);
      const photoPath = field(photo, 'fileName', 'file_name');
      const resolved = validatePathReference(root, photoPath, shelter.slug, 'photo');
      if (!resolved || !fs.existsSync(resolved) || !fs.statSync(resolved).isFile()) {
        // Missing assets are item-level failures and are handled during planning.
        continue;
      }
    }
    for (const source of shelter.sources) validateRecord(source, 'source');
    for (const marker of shelter.mapMarkers) validateRecord(marker, 'map marker');
  }
  return manifest;
}

async function readPackage(packagePath: string, expectedSha256?: string): Promise<Package> {
  if (!path.isAbsolute(packagePath)) throw new Error('Import package path must be absolute');
  if (!fs.existsSync(packagePath) || !fs.statSync(packagePath).isFile()) throw new Error('Import package does not exist');
  const sha256 = hashPackage(packagePath);
  if (expectedSha256 && sha256 !== expectedSha256) throw new Error('Import package changed after preview');
  const root = path.join(path.dirname(packagePath), `.gmc-import-${crypto.randomUUID()}`);
  fs.mkdirSync(root, { recursive: true });
  try {
    await extract(packagePath, {
      dir: root,
      onEntry: (entry) => {
        if (!safeRelative(entry.fileName) || entry.fileName.startsWith('__MACOSX/')) {
          if (!entry.fileName.startsWith('__MACOSX/')) throw new Error(`Invalid package: unsafe archive path ${entry.fileName}`);
        }
        const attrs = (entry as unknown as { externalFileAttributes?: number }).externalFileAttributes;
        if (attrs && ((attrs >>> 16) & 0xf000) === 0xa000) {
          throw new Error(`Invalid package: symlink entry ${entry.fileName}`);
        }
      },
    });
    const manifestPath = path.join(root, 'shelters.json');
    if (!fs.existsSync(manifestPath)) throw new Error('Invalid package: missing shelters.json');
    let manifest: AnyRecord;
    try {
      manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8')) as AnyRecord;
    } catch {
      throw new Error('Invalid package: malformed shelters.json');
    }
    validateManifest(root, manifest);
    return {
      root,
      name: path.basename(packagePath),
      sha256,
      manifest,
      shelters: manifest.shelters as ImportShelter[],
      architectures: manifest.architectures as AnyRecord[],
      categories: manifest.shelterCategories as AnyRecord[],
      builders: manifest.builders as AnyRecord[],
    };
  } catch (error) {
    fs.rmSync(root, { recursive: true, force: true });
    throw error;
  }
}

function localById(db: Database.Database, table: string, id: number): AnyRecord | undefined {
  return db.prepare(`SELECT * FROM ${table} WHERE id = ?`).get(id) as AnyRecord | undefined;
}

function sourceLocalIdentity(source: AnyRecord): string {
  const year = typeof source.year === 'number' ? String(source.year) : text(source.year);
  return [text(source.type), text(source.author), text(source.title), year].join('\u0000');
}

function identityConflict(entity: string, incoming: AnyRecord, local: AnyRecord | undefined): string | null {
  if (!local) return null;
  if (entity === 'shelter') return text(incoming.slug) !== text(local.slug) && text(incoming.name) !== text(local.name)
    ? 'incoming id collides with a different shelter' : null;
  if (entity === 'architecture' || entity === 'builder') return text(incoming.name) !== text(local.name)
    ? `incoming id collides with a different ${entity}` : null;
  if (entity === 'category') return text(incoming.categoryName) !== text(local.category_name)
    ? 'incoming id collides with a different category' : null;
  if (entity === 'source') return sourceLocalIdentity(incoming) !== sourceLocalIdentity(local)
    ? 'incoming id collides with a different source' : null;
  return null;
}

function findLocalShelter(db: Database.Database, shelter: ImportShelter): AnyRecord | undefined {
  if (integer(shelter.id)) return localById(db, 'shelters', shelter.id);
  return db.prepare('SELECT * FROM shelters WHERE slug = ?').get(shelter.slug) as AnyRecord | undefined;
}

function shelterIdentityConflict(db: Database.Database, shelter: ImportShelter, local: AnyRecord | undefined): string | null {
  if (!local || !integer(shelter.id) || local.id !== shelter.id) return null;
  const slugOwner = db.prepare('SELECT id FROM shelters WHERE slug = ?').get(shelter.slug) as AnyRecord | undefined;
  return slugOwner && slugOwner.id !== local.id ? 'incoming slug collides with a different shelter' : null;
}

function findLocalReference(db: Database.Database, table: string, record: AnyRecord, nameColumn: string): AnyRecord | undefined {
  const byId = localById(db, table, record.id as number);
  if (byId) return byId;
  const name = table === 'categories' ? record.categoryName : record.name;
  return name ? db.prepare(`SELECT * FROM ${table} WHERE ${nameColumn} = ?`).get(name) as AnyRecord | undefined : undefined;
}

function addDecision(
  items: ImportItemOutcome[],
  counts: ImportCounts,
  entity: string,
  record: AnyRecord,
  local: AnyRecord | undefined,
  conflict?: string | null,
  shelterSlug?: string,
): ImportAction {
  if (conflict) {
    mark(counts, 'failed');
    items.push(outcome(entity, record, 'failed', conflict, shelterSlug));
    return 'failed';
  }
  const action = wins(record, local);
  mark(counts, action);
  items.push(outcome(entity, record, action, undefined, shelterSlug));
  return action;
}

type Plan = {
  package: Package;
  counts: ImportCounts;
  items: ImportItemOutcome[];
  shelterActions: Map<number, ImportAction>;
  shelterIds: Map<number, number>;
  referenceIds: Map<string, number>;
  sourceIds: Map<number, number>;
  photoIds: Map<number, number>;
  acceptedPhotos: Array<{ shelter: ImportShelter; record: AnyRecord; action: ImportAction; sourcePath: string; destination: string }>;
  acceptedHistory: Array<{ shelter: ImportShelter; sourcePath: string; destination: string }>;
}

function planImport(pkg: Package, db: Database.Database, sheltersRoot: string): Plan {
  const counts = EMPTY_COUNTS();
  const items: ImportItemOutcome[] = [];
  const shelterActions = new Map<number, ImportAction>();
  const shelterIds = new Map<number, number>();
  const referenceIds = new Map<string, number>();
  const sourceIds = new Map<number, number>();
  const photoIds = new Map<number, number>();
  const acceptedPhotos: Plan['acceptedPhotos'] = [];
  const acceptedHistory: Plan['acceptedHistory'] = [];
  const plannedSources = new Map<number, AnyRecord>();
  const referenceSets: Array<[string, string, string, AnyRecord[]]> = [
    ['architecture', 'architectures', 'name', pkg.architectures],
    ['category', 'categories', 'category_name', pkg.categories],
    ['builder', 'builders', 'name', pkg.builders],
  ];
  for (const [entity, table, nameColumn, records] of referenceSets) {
    for (const record of records) {
      const local = findLocalReference(db, table, record, nameColumn);
      const action = addDecision(items, counts, entity, record, local, identityConflict(entity, record, local));
      if (action !== 'failed') referenceIds.set(`${entity}:${record.id}`, local?.id as number ?? record.id);
    }
  }

  const usedDestinations = new Map<string, string>();
  for (const shelter of pkg.shelters) {
    const local = findLocalShelter(db, shelter);
    const action = addDecision(items, counts, 'shelter', shelter, local, shelterIdentityConflict(db, shelter, local));
    shelterActions.set(shelter.id, action);
    if (action !== 'failed') shelterIds.set(shelter.id, local?.id as number ?? shelter.id);
    const slug = text(shelter.slug);
    const historyValue = isObject(shelter.history) ? field(shelter.history, 'filePath', 'file_path') : shelter.history;
    const historySource = validatePathReference(pkg.root, historyValue, slug, 'history');
    if (historyValue != null && historyValue !== '') {
      if (!historySource || !fs.existsSync(historySource) || !fs.statSync(historySource).isFile()) {
        mark(counts, 'failed');
        items.push(outcome('history', typeof historyValue === 'string' ? path.basename(historyValue) : shelter.id, 'failed', 'referenced history file is missing or unreadable', slug));
      } else if (action === 'failed') {
        mark(counts, 'skipped');
        items.push(outcome('history', path.basename(historySource), 'skipped', 'associated shelter was rejected', slug));
      } else {
        items.push(outcome('history', path.basename(historySource), action, undefined, slug));
        mark(counts, action);
        if (action === 'added' || action === 'updated') {
          const destination = path.join(sheltersRoot, slug, path.basename(historySource));
          acceptedHistory.push({ shelter, sourcePath: historySource, destination });
          counts.filesToCopy = (counts.filesToCopy ?? 0) + 1;
          if (fs.existsSync(destination)) counts.filesToReplace = (counts.filesToReplace ?? 0) + 1;
        }
      }
    }
    for (const photo of shelter.photos) {
      const sourceValue = field(photo, 'fileName', 'file_name');
      const sourcePath = validatePathReference(pkg.root, sourceValue, slug, 'photo');
      const photoId = photo.id as number;
      const localPhoto = localById(db, 'photos', photoId);
      if (localPhoto && localPhoto.shelter_id !== shelterIds.get(shelter.id) && localPhoto.shelter_id !== shelter.id) {
        addDecision(items, counts, 'photo', photo, localPhoto, 'incoming id collides with a photo owned by another shelter', slug);
        continue;
      }
      if (!sourcePath || !fs.existsSync(sourcePath) || !fs.statSync(sourcePath).isFile()) {
        mark(counts, 'failed');
        items.push(outcome('photo', photo, 'failed', 'referenced photo is missing or unreadable', slug));
        continue;
      }
      const action = addDecision(items, counts, 'photo', photo, localPhoto, undefined, slug);
      if (action === 'failed') continue;
      const destination = path.join(sheltersRoot, slug, 'photos', path.basename(sourcePath));
      const destinationKey = path.resolve(destination);
      const contentHash = hashFile(sourcePath);
      const previousHash = usedDestinations.get(destinationKey);
      if (previousHash && previousHash !== contentHash) {
        counts[action] -= 1;
        mark(counts, 'failed');
        items[items.length - 1] = outcome('photo', photo, 'failed', 'conflicting imported photo basename', slug);
        continue;
      }
      const destinationRelative = `${slug}/photos/${path.basename(sourcePath)}`;
      const existingDestinationRecord = db.prepare('SELECT * FROM photos WHERE file_name = ?').get(destinationRelative) as AnyRecord | undefined;
      if (existingDestinationRecord && existingDestinationRecord.id !== photoId) {
        if (fs.existsSync(destination) && hashFile(destination) !== contentHash) {
          counts[action] -= 1;
          mark(counts, 'failed');
          items[items.length - 1] = outcome('photo', photo, 'failed', 'conflicting photo basename already exists locally', slug);
          continue;
        }
      } else if (!existingDestinationRecord && fs.existsSync(destination) && hashFile(destination) !== contentHash) {
        counts[action] -= 1;
        mark(counts, 'failed');
        items[items.length - 1] = outcome('photo', photo, 'failed', 'destination photo conflicts with an unrelated file', slug);
        continue;
      }
      usedDestinations.set(destinationKey, contentHash);
      photoIds.set(photoId, localPhoto?.id as number ?? photoId);
      if (action === 'added' || action === 'updated') {
        acceptedPhotos.push({ shelter, record: photo, action, sourcePath, destination });
        counts.filesToCopy = (counts.filesToCopy ?? 0) + 1;
        if (fs.existsSync(destination)) counts.filesToReplace = (counts.filesToReplace ?? 0) + 1;
      }
    }
    for (const source of shelter.sources) {
      const previous = plannedSources.get(source.id as number);
      if (previous) {
        if (sourceLocalIdentity(previous) !== sourceLocalIdentity(source)) {
          mark(counts, 'failed');
          items.push(outcome('source', source, 'failed', 'incoming source id has conflicting values', slug));
        }
        continue;
      }
      plannedSources.set(source.id as number, source);
      const local = localById(db, 'sources', source.id as number);
      const action = addDecision(items, counts, 'source', source, local, identityConflict('source', source, local), slug);
      if (action !== 'failed' && local) sourceIds.set(source.id as number, local.id as number);
    }
    for (const marker of shelter.mapMarkers) {
      const local = localById(db, 'map_markers', marker.id as number);
      addDecision(items, counts, 'map-marker', marker, local, undefined, slug);
    }
  }
  const failedShelterSlugs = new Set(
    pkg.shelters.filter((shelter) => shelterActions.get(shelter.id) === 'failed').map((shelter) => shelter.slug),
  );
  for (const item of items) {
    if (!item.shelterSlug || !failedShelterSlugs.has(item.shelterSlug) ||
        item.entity === 'shelter' || item.action === 'failed' || item.action === 'skipped') continue;
    counts[item.action] -= 1;
    mark(counts, 'skipped');
    if ((item.entity === 'history' || item.entity === 'photo') &&
        (item.action === 'added' || item.action === 'updated')) {
      counts.filesToCopy = Math.max(0, (counts.filesToCopy ?? 0) - 1);
      counts.filesToReplace = Math.max(0, (counts.filesToReplace ?? 0) - 1);
    }
    item.action = 'skipped';
    item.reason = 'associated shelter was rejected';
  }
  return {
    package: pkg, counts, items, shelterActions, shelterIds, referenceIds, sourceIds, photoIds,
    acceptedPhotos, acceptedHistory,
  };
}

function v(record: AnyRecord, camel: string, snake: string, fallback: unknown = null): unknown {
  return field(record, camel, snake, fallback);
}

function insertOrUpdateReference(db: Database.Database, entity: string, record: AnyRecord, action: ImportAction): number {
  const table = entity === 'category' ? 'categories' : entity === 'architecture' ? 'architectures' : 'builders';
  const nameColumn = entity === 'category' ? 'category_name' : 'name';
  const name = entity === 'category' ? record.categoryName : record.name;
  const local = findLocalReference(db, table, record, nameColumn);
  if (action === 'updated' && local) {
    if (entity === 'builder') {
      db.prepare(`UPDATE ${table} SET name=?, type=?, notes=?, created=?, updated=? WHERE id=?`).run(
        name, text(record.type) || 'organization', text(record.notes), text(record.created), text(record.updated), local.id,
      );
    } else {
      db.prepare(`UPDATE ${table} SET ${nameColumn}=?, description=?, created=?, updated=? WHERE id=?`).run(
        name, record.description ?? null, text(record.created), text(record.updated), local.id,
      );
    }
    return local.id as number;
  }
  if (local) return local.id as number;
  if (entity === 'builder') {
    const result = db.prepare('INSERT INTO builders (name,type,notes,created,updated) VALUES (?,?,?,?,?)').run(
      name, text(record.type) || 'organization', text(record.notes), text(record.created), text(record.updated),
    );
    return result.lastInsertRowid as number;
  }
  const result = db.prepare(`INSERT INTO ${table} (${nameColumn},description,created,updated) VALUES (?,?,?,?)`).run(
    name, record.description ?? null, text(record.created), text(record.updated),
  );
  return result.lastInsertRowid as number;
}

function assertNoSymlink(root: string, destination: string): void {
  const rootPath = path.resolve(root);
  let current = path.resolve(destination);
  while (inside(rootPath, current)) {
    if (fs.existsSync(current) && fs.lstatSync(current).isSymbolicLink()) {
      throw new Error(`Import destination contains a symlink: ${current}`);
    }
    if (current === rootPath) return;
    current = path.dirname(current);
  }
}

function applyPlan(plan: Plan, db: Database.Database, sheltersRoot: string): { filesCopied: number; filesReplaced: number } {
  const backups: Array<{ destination: string; backup: string }> = [];
  const created: string[] = [];
  let filesCopied = 0;
  let filesReplaced = 0;
  const promote = (source: string, destination: string): void => {
    assertNoSymlink(sheltersRoot, destination);
    fs.mkdirSync(path.dirname(destination), { recursive: true });
    if (fs.existsSync(destination)) {
      const backup = `${destination}.gmc-import-backup-${crypto.randomUUID()}`;
      fs.renameSync(destination, backup);
      backups.push({ destination, backup });
      filesReplaced += 1;
    } else filesCopied += 1;
    fs.copyFileSync(source, destination);
    created.push(destination);
  };
  try {
    const transaction = db.transaction(() => {
      const referenceActions = new Map<string, ImportAction>();
      for (const item of plan.items) {
        if (item.entity === 'architecture' || item.entity === 'category' || item.entity === 'builder') {
          referenceActions.set(`${item.entity}:${item.identifier}`, item.action);
        }
      }
      for (const [entity, table, records] of [
        ['architecture', 'architectures', plan.package.architectures],
        ['category', 'categories', plan.package.categories],
        ['builder', 'builders', plan.package.builders],
      ] as const) {
        for (const record of records) {
          const action = referenceActions.get(`${entity}:${record.id}`);
          if (action === 'added' || action === 'updated') {
            const id = insertOrUpdateReference(db, entity, record, action);
            plan.referenceIds.set(`${entity}:${record.id}`, id);
          } else if (action === 'unchanged') {
            const local = findLocalReference(db, table, record, entity === 'category' ? 'category_name' : 'name');
            if (local) plan.referenceIds.set(`${entity}:${record.id}`, local.id as number);
          }
        }
      }
      for (const shelter of plan.package.shelters) {
        const action = plan.shelterActions.get(shelter.id);
        if (action !== 'added' && action !== 'updated') {
          const local = findLocalShelter(db, shelter);
          if (local) plan.shelterIds.set(shelter.id, local.id as number);
          continue;
        }
        const local = findLocalShelter(db, shelter);
        const architecture = isObject(shelter.architecture)
          ? plan.referenceIds.get(`architecture:${shelter.architecture.id}`) ?? local?.architecture_id ?? null : local?.architecture_id ?? null;
        const category = isObject(shelter.category)
          ? plan.referenceIds.get(`category:${shelter.category.id}`) ?? local?.category_id ?? null : local?.category_id ?? null;
        const builder = isObject(shelter.builder)
          ? plan.referenceIds.get(`builder:${shelter.builder.id}`) ?? local?.builder_id ?? null : local?.builder_id ?? null;
        const historyValue = isObject(shelter.history) ? field(shelter.history, 'filePath', 'file_path') : shelter.history;
        const historyName = typeof historyValue === 'string' ? `${shelter.slug}/${path.basename(historyValue)}` : local?.history ?? null;
        if (local) {
          db.prepare(`UPDATE shelters SET name=?,slug=?,start_year=?,end_year=?,description=?,default_photo_id=?,
            is_gmc=?,architecture_id=?,builder_id=?,notes=?,is_extant=?,category_id=?,show_on_web=?,history=?,created=?,updated=? WHERE id=?`)
            .run(
              text(shelter.name), shelter.slug, v(shelter, 'startYear', 'start_year'), v(shelter, 'endYear', 'end_year'),
              text(shelter.description), null, shelter.isGMC ? 1 : 0, architecture, builder, text(shelter.notes),
              shelter.isExtant ? 1 : 0, category, shelter.showOnWeb === false ? 0 : 1, historyName,
              text(shelter.created), text(shelter.updated), local.id,
            );
          plan.shelterIds.set(shelter.id, local.id as number);
        } else {
          const result = db.prepare(`INSERT INTO shelters
            (id,name,slug,start_year,end_year,description,default_photo_id,is_gmc,architecture_id,builder_id,notes,is_extant,category_id,show_on_web,history,created,updated)
            VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(
            shelter.id, text(shelter.name), shelter.slug, v(shelter, 'startYear', 'start_year'), v(shelter, 'endYear', 'end_year'),
            text(shelter.description), null, shelter.isGMC ? 1 : 0, architecture, builder, text(shelter.notes),
            shelter.isExtant ? 1 : 0, category, shelter.showOnWeb === false ? 0 : 1, historyName,
            text(shelter.created), text(shelter.updated),
          );
          plan.shelterIds.set(shelter.id, result.lastInsertRowid as number);
        }
      }
      for (const shelter of plan.package.shelters) {
        const shelterId = plan.shelterIds.get(shelter.id);
        if (!shelterId) continue;
        for (const source of shelter.sources) {
          const sourceItems = plan.items.filter((candidate) => candidate.entity === 'source' && candidate.identifier === source.id);
          const item = sourceItems.find((candidate) => candidate.shelterSlug === shelter.slug && candidate.action === 'failed')
            ?? sourceItems.find((candidate) => candidate.action !== 'failed');
          if (!item || item.action === 'failed') continue;
          let sourceId = plan.sourceIds.get(source.id as number);
          const local = localById(db, 'sources', source.id as number);
          if (item.action === 'added' && !sourceId) {
            const result = db.prepare(`INSERT INTO sources
              (id,type,author,title,container_title,container_author,editor,edition,volume,issue,pages,publisher,place,year,date,url,access_date,archive,archive_location,created,updated)
              VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(
              source.id, text(source.type) || 'other', text(source.author), text(source.title), text(v(source, 'containerTitle', 'container_title', '')),
              text(v(source, 'containerAuthor', 'container_author', '')), text(source.editor), text(source.edition), text(source.volume),
              text(source.issue), text(source.pages), text(source.publisher), text(source.place), source.year ?? null, text(source.date),
              text(source.url), text(v(source, 'accessDate', 'access_date', '')), text(source.archive),
              text(v(source, 'archiveLocation', 'archive_location', '')), text(source.created), text(source.updated),
            );
            sourceId = result.lastInsertRowid as number;
          } else if (item.action === 'updated' && local) {
            db.prepare(`UPDATE sources SET type=?,author=?,title=?,container_title=?,container_author=?,editor=?,edition=?,volume=?,issue=?,pages=?,publisher=?,place=?,year=?,date=?,url=?,access_date=?,archive=?,archive_location=?,created=?,updated=? WHERE id=?`).run(
              text(source.type) || 'other', text(source.author), text(source.title), text(v(source, 'containerTitle', 'container_title', '')),
              text(v(source, 'containerAuthor', 'container_author', '')), text(source.editor), text(source.edition), text(source.volume),
              text(source.issue), text(source.pages), text(source.publisher), text(source.place), source.year ?? null, text(source.date),
              text(source.url), text(v(source, 'accessDate', 'access_date', '')), text(source.archive),
              text(v(source, 'archiveLocation', 'archive_location', '')), text(source.created), text(source.updated), local.id,
            );
            sourceId = local.id as number;
          }
          if (sourceId) {
            plan.sourceIds.set(source.id as number, sourceId);
            db.prepare(`INSERT OR IGNORE INTO shelter_sources (shelter_id,source_id,include_in_history,annotation,notes,quote) VALUES (?,?,0,'','','')`)
              .run(shelterId, sourceId);
          }
        }
      }
      for (const photo of plan.acceptedPhotos) {
        const shelterId = plan.shelterIds.get(photo.shelter.id);
        if (!shelterId) continue;
        const local = localById(db, 'photos', photo.record.id as number);
        let photoId = local?.id as number | undefined;
        if (photo.action === 'updated' && local) {
          const fileName = path.posix.basename(String(v(photo.record, 'fileName', 'file_name')).replace(/\\/g, '/'));
          db.prepare(`UPDATE photos SET photographer=?,file_name=?,caption=?,date_taken=?,notes=?,created=?,updated=?,alt_text=?,title=?,description=?,include_in_post=?,sort_order=?,shelter_id=? WHERE id=?`).run(
            v(photo.record, 'photographer', 'photographer', ''), `${photo.shelter.slug}/photos/${fileName}`,
            v(photo.record, 'caption', 'caption', ''), v(photo.record, 'dateTaken', 'date_taken'), v(photo.record, 'notes', 'notes', ''),
            photo.record.created, photo.record.updated, v(photo.record, 'altText', 'alt_text', ''), photo.record.title ?? '',
            photo.record.description ?? '', photo.record.includeInPost === false ? 0 : 1, v(photo.record, 'sortOrder', 'sort_order'),
            shelterId, local.id,
          );
        } else if (photo.action === 'added') {
          const result = db.prepare(`INSERT INTO photos
            (id,shelter_id,file_name,photographer,caption,date_taken,notes,created,updated,alt_text,title,description,include_in_post,sort_order)
            VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(
            photo.record.id, shelterId, `${photo.shelter.slug}/photos/${path.basename(photo.sourcePath)}`,
            v(photo.record, 'photographer', 'photographer', ''), v(photo.record, 'caption', 'caption', ''),
            v(photo.record, 'dateTaken', 'date_taken'), v(photo.record, 'notes', 'notes', ''), photo.record.created,
            photo.record.updated, v(photo.record, 'altText', 'alt_text', ''), photo.record.title ?? '',
            photo.record.description ?? '', photo.record.includeInPost === false ? 0 : 1, v(photo.record, 'sortOrder', 'sort_order'),
          );
          photoId = result.lastInsertRowid as number;
        }
        if (photoId) plan.photoIds.set(photo.record.id as number, photoId);
      }
      for (const shelter of plan.package.shelters) {
        const shelterId = plan.shelterIds.get(shelter.id);
        if (!shelterId) continue;
        for (const marker of shelter.mapMarkers) {
          const item = plan.items.find((candidate) => candidate.entity === 'map-marker' && candidate.identifier === marker.id && candidate.shelterSlug === shelter.slug);
          if (!item || item.action === 'failed') continue;
          const photoId = isObject(marker.photo) ? plan.photoIds.get(marker.photo.id as number) : (integer(marker.photoId) ? plan.photoIds.get(marker.photoId as number) ?? null : null);
          const local = localById(db, 'map_markers', marker.id as number);
          const values = [
            shelterId, marker.latitude, marker.longitude, text(marker.name), v(marker, 'startYear', 'start_year'),
            v(marker, 'endYear', 'end_year'), v(marker, 'changeType', 'change_type', 'Original'), text(marker.notes),
            marker.isExtant ? 1 : 0, photoId, text(marker.created), text(marker.updated),
          ];
          if (item.action === 'updated' && local) {
            db.prepare(`UPDATE map_markers SET shelter_id=?,latitude=?,longitude=?,name=?,start_year=?,end_year=?,change_type=?,notes=?,is_extant=?,photo_id=?,created=?,updated=? WHERE id=?`)
              .run(...values, local.id);
          } else if (item.action === 'added') {
            db.prepare(`INSERT INTO map_markers (id,shelter_id,latitude,longitude,name,start_year,end_year,change_type,notes,is_extant,photo_id,created,updated) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`)
              .run(marker.id, ...values);
          }
        }
      }
      for (const file of [...plan.acceptedHistory, ...plan.acceptedPhotos]) promote(file.sourcePath, file.destination);
      for (const shelter of plan.package.shelters) {
        const local = db.prepare('SELECT default_photo_id FROM shelters WHERE id=?').get(plan.shelterIds.get(shelter.id)) as AnyRecord | undefined;
        if ((plan.shelterActions.get(shelter.id) === 'added' || plan.shelterActions.get(shelter.id) === 'updated') &&
            local && integer(shelter.defaultPhotoId)) {
          db.prepare('UPDATE shelters SET default_photo_id=? WHERE id=?').run(
            plan.photoIds.get(shelter.defaultPhotoId as number) ?? null,
            plan.shelterIds.get(shelter.id),
          );
        }
      }
    });
    transaction();
    for (const backup of backups) fs.rmSync(backup.backup, { force: true });
    return { filesCopied, filesReplaced };
  } catch (error) {
    for (const file of created) fs.rmSync(file, { force: true });
    for (const backup of backups) {
      if (fs.existsSync(backup.backup)) {
        fs.mkdirSync(path.dirname(backup.destination), { recursive: true });
        fs.renameSync(backup.backup, backup.destination);
      }
    }
    throw error;
  }
}

export async function previewImport(
  packagePath: string,
  repoRoot: string,
  options: Options = {},
): Promise<ImportPreview> {
  const pkg = await readPackage(packagePath);
  try {
    const db = options.db ?? getDb();
    const sheltersRoot = path.resolve(repoRoot, options.sheltersRoot ?? 'shelters');
    const plan = planImport(pkg, db, sheltersRoot);
    return {
      cancelled: false,
      packagePath,
      packageName: pkg.name,
      packageSha256: pkg.sha256,
      // Item-level failures are intentionally applyable; valid items continue and are audited.
      canApply: true,
      counts: {
        added: plan.counts.added, updated: plan.counts.updated, unchanged: plan.counts.unchanged,
        skipped: plan.counts.skipped, failed: plan.counts.failed,
        filesToCopy: plan.counts.filesToCopy ?? 0, filesToReplace: plan.counts.filesToReplace ?? 0,
      },
      items: plan.items,
    };
  } finally {
    fs.rmSync(pkg.root, { recursive: true, force: true });
  }
}

export async function applyImport(
  request: ImportApplyRequest,
  repoRoot: string,
  options: Options = {},
): Promise<ImportRunResult> {
  let pkg: Package | undefined;
  try {
    pkg = await readPackage(request.packagePath, request.packageSha256);
    const db = options.db ?? getDb();
    const sheltersRoot = path.resolve(repoRoot, options.sheltersRoot ?? 'shelters');
    const plan = planImport(pkg, db, sheltersRoot);
    if (plan.counts.failed > 0 && plan.counts.added + plan.counts.updated === 0) {
      return {
        status: 'rejected', packageName: pkg.name, packageSha256: pkg.sha256,
        counts: { ...plan.counts, filesCopied: 0, filesReplaced: 0 }, items: plan.items,
      };
    }
    const files = applyPlan(plan, db, sheltersRoot);
    const status = plan.counts.failed > 0 ? 'partial' : 'applied';
    return {
      status, packageName: pkg.name, packageSha256: pkg.sha256,
      counts: { ...plan.counts, filesCopied: files.filesCopied, filesReplaced: files.filesReplaced },
      items: plan.items,
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    log.error('[import] apply failed', error);
    return {
      status: 'rejected',
      packageName: pkg?.name ?? path.basename(request.packagePath),
      packageSha256: pkg?.sha256 ?? request.packageSha256,
      counts: { ...EMPTY_COUNTS(), filesCopied: 0, filesReplaced: 0 },
      items: [outcome('package', request.packagePath, 'failed', message)],
    };
  } finally {
    if (pkg) fs.rmSync(pkg.root, { recursive: true, force: true });
  }
}
