import { fireEvent, render, screen } from '@testing-library/react';
import ImportModal from '../../src/renderer/components/ImportModal/ImportModal';
import type { ImportPreview } from '../../src/shared/ipc-types';

const preview: ImportPreview = {
  cancelled: false, packagePath: '/repo/export.zip', packageName: 'export.zip', packageSha256: 'hash',
  canApply: true, counts: { added: 2, updated: 1, unchanged: 3, skipped: 0, failed: 0, filesToCopy: 2, filesToReplace: 0 }, items: [],
};

describe('ImportModal', () => {
  it('shows counts and requires explicit confirmation', () => {
    const onApply = jest.fn();
    render(<ImportModal preview={preview} phase="preview" result={null} error={null} onApply={onApply} onCancel={jest.fn()} />);
    expect(screen.getByText('export.zip')).toBeInTheDocument();
    expect(screen.getByText('Review the merge before changing local data.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Confirm import' }));
    expect(onApply).toHaveBeenCalledTimes(1);
  });

  it('supports cancellation without applying', () => {
    const onCancel = jest.fn();
    render(<ImportModal preview={preview} phase="preview" result={null} error={null} onApply={jest.fn()} onCancel={onCancel} />);
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(onCancel).toHaveBeenCalledTimes(1);
  });
});
