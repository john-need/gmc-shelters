import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import archiver from 'archiver';
import Database from 'better-sqlite3';
import { applyImport, previewImport } from '../../src/main/import';

function db(): Database.Database {
  const database = new Database(':memory:');
  database.exec(`
    CREATE TABLE architectures (id INTEGER PRIMARY KEY, name TEXT, description TEXT, created TEXT, updated TEXT);
    CREATE TABLE categories (id INTEGER PRIMARY KEY, category_name TEXT, description TEXT, created TEXT, updated TEXT);
    CREATE TABLE builders (id INTEGER PRIMARY KEY, name TEXT, type TEXT, notes TEXT, created TEXT, updated TEXT);
    CREATE TABLE shelters (id INTEGER PRIMARY KEY, name TEXT, start_year INTEGER, end_year INTEGER, description TEXT, slug TEXT UNIQUE, default_photo_id INTEGER, is_gmc INTEGER, architecture_id INTEGER, builder_id INTEGER, notes TEXT, created TEXT, updated TEXT, is_extant INTEGER, category_id INTEGER, show_on_web INTEGER, history TEXT);
    CREATE TABLE photos (id INTEGER PRIMARY KEY, shelter_id INTEGER, file_name TEXT, photographer TEXT, caption TEXT, date_taken TEXT, notes TEXT, created TEXT, updated TEXT, alt_text TEXT, title TEXT, description TEXT, include_in_post INTEGER, sort_order INTEGER);
    CREATE TABLE sources (id INTEGER PRIMARY KEY, type TEXT, author TEXT, title TEXT, container_title TEXT, container_author TEXT, editor TEXT, edition TEXT, volume TEXT, issue TEXT, pages TEXT, publisher TEXT, place TEXT, year INTEGER, date TEXT, url TEXT, access_date TEXT, archive TEXT, archive_location TEXT, created TEXT, updated TEXT);
    CREATE TABLE shelter_sources (shelter_id INTEGER, source_id INTEGER, annotation TEXT, notes TEXT, quote TEXT, include_in_history INTEGER, PRIMARY KEY (shelter_id, source_id));
    CREATE TABLE map_markers (id INTEGER PRIMARY KEY, shelter_id INTEGER, latitude REAL, longitude REAL, name TEXT, start_year INTEGER, end_year INTEGER, change_type TEXT, notes TEXT, is_extant INTEGER, photo_id INTEGER, created TEXT, updated TEXT);
  `);
  return database;
}

async function packageFor(root: string): Promise<string> {
  const source = path.join(root, 'package');
  fs.mkdirSync(source, { recursive: true });
  const updated = '2026-08-29T00:00:00.000Z';
  const shelters = Array.from({ length: 300 }, (_, shelterIndex) => {
    const slug = `shelter-${shelterIndex}`;
    const photos = Array.from({ length: 10 }, (_, photoIndex) => {
      const id = shelterIndex * 10 + photoIndex + 1;
      const fileName = `${slug}/photos/photo-${photoIndex}.jpg`;
      const fullPath = path.join(source, fileName);
      fs.mkdirSync(path.dirname(fullPath), { recursive: true });
      fs.writeFileSync(fullPath, 'x');
      return {
        id, fileName, photographer: '', caption: '', dateTaken: null, notes: '',
        created: updated, updated, shelterId: shelterIndex + 1, altText: '', title: '', description: '',
        includeInPost: true, sortOrder: photoIndex + 1,
      };
    });
    return {
      id: shelterIndex + 1, name: `Shelter ${shelterIndex}`, slug, startYear: 1900, endYear: null,
      description: '', defaultPhotoId: null, isGMC: true, notes: '', created: updated, updated,
      isExtant: true, showOnWeb: true, history: null, architecture: null, builder: null, category: null,
      photos, sources: [], mapMarkers: [],
    };
  });
  fs.writeFileSync(path.join(source, 'shelters.json'), JSON.stringify({
    shelters, architectures: [], shelterCategories: [], builders: [],
  }));
  const zipPath = path.join(root, 'performance.zip');
  await new Promise<void>((resolve, reject) => {
    const output = fs.createWriteStream(zipPath);
    const archive = archiver('zip', { store: true });
    output.on('close', resolve);
    archive.on('error', reject);
    archive.pipe(output);
    archive.directory(source, false);
    archive.finalize();
  });
  return zipPath;
}

it('imports 300 shelters and 3,000 photos in under 60 seconds', async () => {
  const root = path.join(process.cwd(), `.gmc-import-performance-${crypto.randomUUID()}`);
  fs.mkdirSync(root, { recursive: true });
  const database = db();
  try {
    const zip = await packageFor(root);
    const preview = await previewImport(zip, root, { db: database });
    const started = performance.now();
    const result = await applyImport({ packagePath: zip, packageSha256: preview.packageSha256 }, root, { db: database });
    expect(result.status).toBe('applied');
    expect(database.prepare('SELECT COUNT(*) AS n FROM shelters').get()).toEqual({ n: 300 });
    expect(database.prepare('SELECT COUNT(*) AS n FROM photos').get()).toEqual({ n: 3000 });
    expect(performance.now() - started).toBeLessThan(60_000);
  } finally {
    database.close();
    fs.rmSync(root, { recursive: true, force: true });
  }
});
