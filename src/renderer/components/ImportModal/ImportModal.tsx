import type { ImportPreview, ImportRunResult } from '@shared/ipc-types';

type Phase = 'preview' | 'applying' | 'result' | 'error';

interface Props {
  preview: ImportPreview;
  phase: Phase;
  result: ImportRunResult | null;
  error: string | null;
  onApply: () => void;
  onCancel: () => void;
}

function Counts({ counts }: { counts: ImportPreview['counts'] | ImportRunResult['counts'] }) {
  return (
    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 4 }}>
      {(['added', 'updated', 'unchanged', 'skipped', 'failed'] as const).map((key) => (
        <div key={key} style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12 }}>
          <span>{key}</span><strong>{counts[key]}</strong>
        </div>
      ))}
    </div>
  );
}

export default function ImportModal({ preview, phase, result, error, onApply, onCancel }: Props) {
  const applying = phase === 'applying';
  const subtitle = phase === 'preview'
    ? 'Review the merge before changing local data.'
    : phase === 'result'
      ? `Import ${result?.status ?? 'complete'}`
      : phase === 'error' ? 'Import rejected' : 'Applying import…';
  return (
    <div style={{ position: 'fixed', inset: 0, zIndex: 1000, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
      <div style={{ position: 'absolute', inset: 0, background: 'rgba(0,0,0,.45)' }} />
      <div role="dialog" aria-modal="true" style={{ position: 'relative', background: 'var(--surface,#fff)', width: 430, maxWidth: '92vw', borderRadius: 10, padding: 20 }}>
        <h2 style={{ margin: 0, fontSize: 15 }}>Import</h2>
        <p style={{ margin: '4px 0 16px', fontSize: 11, color: 'var(--ink-3,#888)' }}>{subtitle}</p>
        <div style={{ fontSize: 12, marginBottom: 12, wordBreak: 'break-all' }}>{preview.packageName}</div>
        {phase === 'error' && <div style={{ color: 'var(--rust,#a04030)', fontSize: 12 }}>{error}</div>}
        {phase === 'applying' && <div style={{ fontSize: 12 }}>Writing database and files…</div>}
        {phase === 'preview' && <Counts counts={preview.counts} />}
        {phase === 'result' && result && <Counts counts={result.counts} />}
        {(phase === 'preview' || phase === 'result') && (result?.items ?? preview.items).some((item) => item.action === 'failed') && (
          <div style={{ marginTop: 12, maxHeight: 100, overflow: 'auto', fontSize: 11, color: 'var(--rust,#a04030)' }}>
            {(result?.items ?? preview.items).filter((item) => item.action === 'failed').map((item) => (
              <div key={`${item.entity}-${item.identifier}`}>{item.entity} {String(item.identifier)}: {item.reason}</div>
            ))}
          </div>
        )}
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 18 }}>
          {(phase === 'preview' || phase === 'applying') && <button className="btn" onClick={onCancel} disabled={applying}>Cancel</button>}
          {phase === 'preview' && <button className="btn primary" onClick={onApply} disabled={!preview.canApply}>Confirm import</button>}
          {(phase === 'result' || phase === 'error') && <button className="btn" onClick={onCancel}>Dismiss</button>}
        </div>
      </div>
    </div>
  );
}
