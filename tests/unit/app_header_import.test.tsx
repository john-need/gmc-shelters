import { fireEvent, render, screen } from '@testing-library/react';
import { Provider } from 'react-redux';
import { configureStore } from '@reduxjs/toolkit';
import uiReducer from '../../src/renderer/store/uiSlice';
import sheltersReducer from '../../src/renderer/store/sheltersSlice';
import photosReducer from '../../src/renderer/store/photosSlice';
import sourcesReducer from '../../src/renderer/store/sourcesSlice';
import AppHeader from '../../src/renderer/components/AppShell/AppHeader';

const store = () => configureStore({
  reducer: { ui: uiReducer, shelters: sheltersReducer, photos: photosReducer, sources: sourcesReducer },
});

describe('AppHeader import action', () => {
  it('places Import beside Export and opens a preview after selection', async () => {
    (window.api.import.preview as jest.Mock).mockResolvedValueOnce({
      cancelled: false, packagePath: '/repo/export.zip', packageName: 'export.zip', packageSha256: 'hash',
      canApply: true, counts: { added: 1, updated: 0, unchanged: 0, skipped: 0, failed: 0, filesToCopy: 0, filesToReplace: 0 }, items: [],
    });
    render(<Provider store={store()}><AppHeader onNewShelter={jest.fn()} onOpenSettings={jest.fn()} /></Provider>);
    fireEvent.click(screen.getByRole('button', { name: 'Import' }));
    expect(await screen.findByText('export.zip')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Confirm import' })).toBeInTheDocument();
  });
});
