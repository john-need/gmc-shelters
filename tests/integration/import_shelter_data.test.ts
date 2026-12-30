import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import archiver from 'archiver';
import Database from 'better-sqlite3';
import { applyImport, previewImport } from '../../src/main/import';

function makeDb(): Database.Database {
  const db = new Database(':memory:');
  db.exec(`
    CREATE TABLE architectures (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT, description TEXT, created TEXT, updated TEXT);
    CREATE TABLE categories (id INTEGER PRIMARY KEY AUTOINCREMENT, category_name TEXT, description TEXT, created TEXT, updated TEXT);
    CREATE TABLE builders (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT UNIQUE, type TEXT, notes TEXT, created TEXT, updated TEXT);
    CREATE TABLE shelters (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT, start_year INTEGER, end_year INTEGER, description TEXT, slug TEXT UNIQUE NOT NULL, default_photo_id INTEGER, is_gmc INTEGER, architecture_id INTEGER, builder_id INTEGER, notes TEXT, created TEXT, updated TEXT, is_extant INTEGER, category_id INTEGER, show_on_web INTEGER, history TEXT);
    CREATE TABLE photos (id INTEGER PRIMARY KEY AUTOINCREMENT, photographer TEXT, file_name TEXT, caption TEXT, date_taken TEXT, notes TEXT, created TEXT, updated TEXT, shelter_id INTEGER, alt_text TEXT, title TEXT, description TEXT, include_in_post INTEGER, sort_order INTEGER);
    CREATE TABLE sources (id INTEGER PRIMARY KEY AUTOINCREMENT, type TEXT, author TEXT, title TEXT, container_title TEXT, container_author TEXT, editor TEXT, edition TEXT, volume TEXT, issue TEXT, pages TEXT, publisher TEXT, place TEXT, year INTEGER, date TEXT, url TEXT, access_date TEXT, archive TEXT, archive_location TEXT, created TEXT, updated TEXT);
    CREATE TABLE shelter_sources (shelter_id INTEGER, source_id INTEGER, annotation TEXT DEFAULT '', notes TEXT DEFAULT '', quote TEXT DEFAULT '', include_in_history INTEGER DEFAULT 0, PRIMARY KEY (shelter_id, source_id));
    CREATE TABLE map_markers (id INTEGER PRIMARY KEY AUTOINCREMENT, shelter_id INTEGER, latitude REAL, longitude REAL, name TEXT, start_year INTEGER, end_year INTEGER, change_type TEXT, notes TEXT, is_extant INTEGER, photo_id INTEGER, created TEXT, updated TEXT);
  `);
  return db;
}

async function makePackage(root: string, updated = '2026-08-29T00:00:00.000Z'): Promise<string> {
  const source = path.join(root, 'package');
  fs.mkdirSync(path.join(source, 'new-shelter', 'photos'), { recursive: true });
  fs.writeFileSync(path.join(source, 'new-shelter', 'new-shelter.md'), '# History');
  fs.writeFileSync(path.join(source, 'new-shelter', 'photos', 'view.jpg'), 'photo');
  fs.writeFileSync(path.join(source, 'shelters.json'), JSON.stringify({
    architectures: [{ id: 1, name: 'Log', description: '', created: updated, updated }],
    shelterCategories: [{ id: 1, categoryName: 'Lodge', description: '', created: updated, updated }],
    builders: [],
    shelters: [{
      id: 1, name: 'New Shelter', slug: 'new-shelter', startYear: 1900, endYear: null,
      description: 'description', defaultPhotoId: 1, isGMC: true, notes: '', created: updated, updated,
      isExtant: true, showOnWeb: true, history: 'new-shelter/new-shelter.md',
      architecture: { id: 1, name: 'Log', description: '', created: updated, updated },
      category: { id: 1, categoryName: 'Lodge', description: '', created: updated, updated },
      builder: null,
      photos: [{
        id: 1, photographer: '', fileName: 'new-shelter/photos/view.jpg', caption: '', dateTaken: null,
        notes: '', created: updated, updated, shelterId: 1, altText: '', title: 'View', description: '',
        includeInPost: true, sortOrder: 1,
      }],
      sources: [], mapMarkers: [],
    }],
  }, null, 2));
  return zipDirectory(root, source, 'export.zip');
}

async function zipDirectory(root: string, source: string, name: string): Promise<string> {
  const zipPath = path.join(root, name);
  await new Promise<void>((resolve, reject) => {
    const output = fs.createWriteStream(zipPath);
    const archive = archiver('zip');
    output.on('close', resolve);
    archive.on('error', reject);
    archive.pipe(output);
    archive.directory(source, false);
    archive.finalize();
  });
  return zipPath;
}

describe('import shelter data', () => {
  let root: string;
  let db: Database.Database;

  beforeEach(() => {
    root = path.join(process.cwd(), `.gmc-import-test-${crypto.randomUUID()}`);
    fs.mkdirSync(root, { recursive: true });
    db = makeDb();
  });

  afterEach(() => {
    db.close();
    fs.rmSync(root, { recursive: true, force: true });
  });

  it('previews without writes, applies a package, and reruns idempotently', async () => {
    const zip = await makePackage(root);
    const preview = await previewImport(zip, root, { db });
    expect(preview.counts.added).toBe(5); // architecture, category, shelter, history, photo
    expect(preview.counts.filesToCopy).toBe(2);
    expect(db.prepare('SELECT COUNT(*) AS n FROM shelters').get()).toEqual({ n: 0 });

    const result = await applyImport({ packagePath: zip, packageSha256: preview.packageSha256 }, root, { db });
    expect(result.status).toBe('applied');
    expect(db.prepare('SELECT COUNT(*) AS n FROM shelters').get()).toEqual({ n: 1 });
    expect(fs.existsSync(path.join(root, 'shelters', 'new-shelter', 'new-shelter.md'))).toBe(true);
    expect(fs.existsSync(path.join(root, 'shelters', 'new-shelter', 'photos', 'view.jpg'))).toBe(true);

    const rerunPreview = await previewImport(zip, root, { db });
    expect(rerunPreview.counts.added).toBe(0);
    expect(rerunPreview.counts.updated).toBe(0);
    expect(rerunPreview.counts.unchanged).toBe(5);
    const rerun = await applyImport({ packagePath: zip, packageSha256: preview.packageSha256 }, root, { db });
    expect(rerun.status).toBe('applied');
    expect(db.prepare('SELECT COUNT(*) AS n FROM photos').get()).toEqual({ n: 1 });
  });

  it('rejects malformed packages and unsafe paths before writes', async () => {
    const zip = await makePackage(root);
    const extracted = path.join(root, 'bad');
    fs.mkdirSync(extracted, { recursive: true });
    fs.writeFileSync(path.join(extracted, 'shelters.json'), '{"shelters":[]}');
    const badZip = path.join(root, 'bad.zip');
    await new Promise<void>((resolve, reject) => {
      const output = fs.createWriteStream(badZip);
      const archive = archiver('zip');
      output.on('close', resolve);
      archive.on('error', reject);
      archive.pipe(output);
      archive.directory(extracted, false);
      archive.finalize();
    });
    await expect(previewImport(badZip, root, { db })).rejects.toThrow(/architectures/);
    expect(db.prepare('SELECT COUNT(*) AS n FROM shelters').get()).toEqual({ n: 0 });
    expect(zip).toContain('export.zip');
  });

  it('accepts stable-id shelter renames and normalizes updated photo paths', async () => {
    await makePackage(root, '2026-08-29T01:00:00.000Z');
    const packageRoot = path.join(root, 'package');
    const manifestPath = path.join(packageRoot, 'shelters.json');
    type TestShelter = Record<string, unknown> & {
      name: string;
      slug: string;
      history?: unknown;
      photos: Array<Record<string, unknown>>;
    };
    const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8')) as { shelters: TestShelter[] };
    const shelter = manifest.shelters[0];
    shelter.name = 'Renamed Shelter';
    shelter.slug = 'renamed-shelter';
    shelter.history = null;
    shelter.photos[0].fileName = 'renamed-shelter/photos/view.jpg';
    fs.mkdirSync(path.join(packageRoot, 'renamed-shelter', 'photos'), { recursive: true });
    fs.copyFileSync(
      path.join(packageRoot, 'new-shelter', 'photos', 'view.jpg'),
      path.join(packageRoot, 'renamed-shelter', 'photos', 'view.jpg'),
    );
    shelter.photos[0].fileName = 'renamed-shelter/photos/archive/view.jpg';
    fs.mkdirSync(path.join(packageRoot, 'renamed-shelter', 'photos', 'archive'), { recursive: true });
    fs.copyFileSync(
      path.join(packageRoot, 'new-shelter', 'photos', 'view.jpg'),
      path.join(packageRoot, 'renamed-shelter', 'photos', 'archive', 'view.jpg'),
    );
    shelter.photos[0].updated = '2026-08-29T01:00:00.000Z';
    delete manifest.shelters[0].history;
    fs.writeFileSync(manifestPath, JSON.stringify(manifest));
    const renamedZip = await zipDirectory(root, packageRoot, 'renamed.zip');

    db.prepare('INSERT INTO shelters (id,name,slug,created,updated) VALUES (?,?,?,?,?)')
      .run(1, 'Original Shelter', 'original-shelter', '2026-08-28T00:00:00.000Z', '2026-08-28T00:00:00.000Z');
    db.prepare('INSERT INTO photos (id,shelter_id,file_name,created,updated) VALUES (?,?,?,?,?)')
      .run(1, 1, 'original-shelter/photos/view.jpg', '2026-08-28T00:00:00.000Z', '2026-08-28T00:00:00.000Z');

    const preview = await previewImport(renamedZip, root, { db });
    expect(preview.items.find((item) => item.entity === 'shelter')?.action).toBe('updated');
    const result = await applyImport({ packagePath: renamedZip, packageSha256: preview.packageSha256 }, root, { db });
    expect(result.status).toBe('applied');
    expect(db.prepare('SELECT name,slug FROM shelters WHERE id=1').get())
      .toEqual({ name: 'Renamed Shelter', slug: 'renamed-shelter' });
    expect(db.prepare('SELECT file_name FROM photos WHERE id=1').get())
      .toEqual({ file_name: 'renamed-shelter/photos/view.jpg' });
    expect(fs.existsSync(path.join(root, 'shelters', 'renamed-shelter', 'photos', 'view.jpg'))).toBe(true);
  });

  it('rejects symlinked shelter destinations before filesystem writes', async () => {
    if (process.platform === 'win32') return;
    const zip = await makePackage(root);
    const outside = path.join(root, 'outside');
    fs.mkdirSync(outside, { recursive: true });
    const shelterRoot = path.join(root, 'shelters', 'new-shelter');
    fs.mkdirSync(path.dirname(shelterRoot), { recursive: true });
    fs.symlinkSync(outside, shelterRoot, 'dir');

    const preview = await previewImport(zip, root, { db });
    const result = await applyImport({ packagePath: zip, packageSha256: preview.packageSha256 }, root, { db });
    expect(result.status).toBe('rejected');
    expect(db.prepare('SELECT COUNT(*) AS n FROM shelters').get()).toEqual({ n: 0 });
    expect(fs.existsSync(path.join(outside, 'photos', 'view.jpg'))).toBe(false);
  });

  it('inserts new sources before creating shelter links', async () => {
    await makePackage(root);
    const packageRoot = path.join(root, 'package');
    const manifestPath = path.join(packageRoot, 'shelters.json');
    const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8')) as {
      shelters: Array<{ sources: Array<Record<string, unknown>> }>;
    };
    manifest.shelters[0].sources = [{
      id: 9, type: 'book', author: 'Author', title: 'Title', year: 2020,
      created: '2026-08-29T00:00:00.000Z', updated: '2026-08-29T00:00:00.000Z',
    }];
    fs.writeFileSync(manifestPath, JSON.stringify(manifest));
    const zip = await zipDirectory(root, packageRoot, 'source.zip');

    const preview = await previewImport(zip, root, { db });
    const result = await applyImport({ packagePath: zip, packageSha256: preview.packageSha256 }, root, { db });
    expect(result.status).toBe('applied');
    expect(db.prepare('SELECT COUNT(*) AS n FROM sources').get()).toEqual({ n: 1 });
    expect(db.prepare('SELECT COUNT(*) AS n FROM shelter_sources').get()).toEqual({ n: 1 });
  });

  it('preserves a local reference when an incoming reference identity conflicts', async () => {
    await makePackage(root, '2026-08-29T01:00:00.000Z');
    const packageRoot = path.join(root, 'package');
    const packagePath = await zipDirectory(root, packageRoot, 'reference.zip');
    db.prepare('INSERT INTO architectures (id,name,created,updated) VALUES (?,?,?,?)')
      .run(1, 'Existing', '2026-08-28T00:00:00.000Z', '2026-08-28T00:00:00.000Z');
    db.prepare('INSERT INTO shelters (id,name,slug,architecture_id,created,updated) VALUES (?,?,?,?,?,?)')
      .run(1, 'Original', 'new-shelter', 1, '2026-08-28T00:00:00.000Z', '2026-08-28T00:00:00.000Z');

    const preview = await previewImport(packagePath, root, { db });
    const result = await applyImport({ packagePath, packageSha256: preview.packageSha256 }, root, { db });
    expect(result.status).toBe('partial');
    expect(db.prepare('SELECT architecture_id FROM shelters WHERE id=1').get()).toEqual({ architecture_id: 1 });
  });
});
