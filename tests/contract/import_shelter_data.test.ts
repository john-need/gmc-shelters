import fs from 'fs';
import path from 'path';

describe('import package contract', () => {
  it('documents the root manifest and destination layout', () => {
    const contract = fs.readFileSync(path.join(process.cwd(), 'specs/021-import-shelter-data/contracts/import-package.md'), 'utf8');
    expect(contract).toMatch(/shelters\.json/);
    expect(contract).toMatch(/shelters\/\{slug\}\/photos/);
    expect(contract).toMatch(/Local values win/);
  });
});
