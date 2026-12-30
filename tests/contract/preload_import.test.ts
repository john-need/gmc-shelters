describe('preload import bridge', () => {
  beforeEach(() => {
    jest.resetModules();
    jest.clearAllMocks();
  });

  it('invokes preview and apply on the typed import namespace', async () => {
    const { contextBridge, ipcRenderer } = await import('electron');
    const { CHANNELS } = await import('@shared/ipc-types');
    await import('../../src/main/preload');
    const [, api] = (contextBridge.exposeInMainWorld as jest.Mock).mock.calls[0] as [string, any];
    await api.import.preview();
    await api.import.apply({ packagePath: '/repo/export.zip', packageSha256: 'hash' });
    expect(ipcRenderer.invoke).toHaveBeenNthCalledWith(1, CHANNELS.IMPORT_PREVIEW);
    expect(ipcRenderer.invoke).toHaveBeenNthCalledWith(2, CHANNELS.IMPORT_APPLY, { packagePath: '/repo/export.zip', packageSha256: 'hash' });
  });
});
