import { app, BrowserWindow, dialog, ipcMain } from 'electron';
import { CHANNELS } from '../../shared/ipc-types';
import type { ImportApplyRequest, ImportPreviewResponse, ImportRunResult } from '../../shared/ipc-types';
import { applyImport, previewImport } from '../import';

function getSenderWindow(webContents: Electron.WebContents): BrowserWindow {
  const win = BrowserWindow.fromWebContents(webContents);
  if (!win) throw new Error('Could not resolve sender window for import request.');
  return win;
}

export function registerImportHandlers(): void {
  ipcMain.handle(CHANNELS.IMPORT_PREVIEW, async (event): Promise<ImportPreviewResponse> => {
    const { canceled, filePaths } = await dialog.showOpenDialog(getSenderWindow(event.sender), {
      title: 'Select shelter export package',
      properties: ['openFile'],
      filters: [{ name: 'Zip Archive', extensions: ['zip'] }],
    });
    if (canceled || !filePaths[0]) return { cancelled: true };
    return previewImport(filePaths[0], app.getAppPath());
  });

  ipcMain.handle(
    CHANNELS.IMPORT_APPLY,
    (_event, request: ImportApplyRequest): Promise<ImportRunResult> =>
      applyImport(request, app.getAppPath()),
  );
}
