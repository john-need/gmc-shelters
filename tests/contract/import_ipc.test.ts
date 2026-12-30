import { app, BrowserWindow, dialog, ipcMain } from 'electron';
import { CHANNELS } from '../../src/shared/ipc-types';

jest.mock('../../src/main/import', () => ({
  previewImport: jest.fn().mockResolvedValue({
    cancelled: false, packagePath: '/repo/export.zip', packageName: 'export.zip', packageSha256: 'hash',
    canApply: true, counts: { added: 0, updated: 0, unchanged: 0, skipped: 0, failed: 0, filesToCopy: 0, filesToReplace: 0 }, items: [],
  }),
  applyImport: jest.fn().mockResolvedValue({
    status: 'applied', packageName: 'export.zip', packageSha256: 'hash',
    counts: { added: 0, updated: 0, unchanged: 0, skipped: 0, failed: 0, filesCopied: 0, filesReplaced: 0 }, items: [],
  }),
}));

import { registerImportHandlers } from '../../src/main/ipc/import';
import { previewImport, applyImport } from '../../src/main/import';

function handler(channel: string): (...args: any[]) => unknown {
  const call = (ipcMain.handle as jest.Mock).mock.calls.find(([name]) => name === channel);
  if (!call) throw new Error(`missing ${channel}`);
  return call[1];
}

describe('import IPC contract', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (BrowserWindow as unknown as { fromWebContents: jest.Mock }).fromWebContents = jest.fn().mockReturnValue({});
    (app.getAppPath as jest.Mock).mockReturnValue('/repo');
  });

  it('filters the picker to ZIP files and returns cancellation', async () => {
    (dialog.showOpenDialog as jest.Mock).mockResolvedValueOnce({ canceled: true, filePaths: [] });
    registerImportHandlers();
    await expect(handler(CHANNELS.IMPORT_PREVIEW)({ sender: {} })).resolves.toEqual({ cancelled: true });
    expect(dialog.showOpenDialog).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({
      filters: [{ name: 'Zip Archive', extensions: ['zip'] }],
    }));
  });

  it('forwards preview and apply through the public channels', async () => {
    (dialog.showOpenDialog as jest.Mock).mockResolvedValueOnce({ canceled: false, filePaths: ['/repo/export.zip'] });
    registerImportHandlers();
    await handler(CHANNELS.IMPORT_PREVIEW)({ sender: {} });
    expect(previewImport).toHaveBeenCalledWith('/repo/export.zip', '/repo');
    await handler(CHANNELS.IMPORT_APPLY)({}, { packagePath: '/repo/export.zip', packageSha256: 'hash' });
    expect(applyImport).toHaveBeenCalledWith({ packagePath: '/repo/export.zip', packageSha256: 'hash' }, '/repo');
  });
});
