import { useRef, useState, useEffect } from 'react';
import gmcLogo from '../../../../assets/gmc-btv-logo.png';
import { useDispatch, useSelector } from 'react-redux';
import type { RootState } from '../../store';
import type { AppDispatch } from '../../store';
import { loadShelters } from '../../store/sheltersSlice';
import type { ExportProgress, ExportResult } from '@shared/ipc-types';
import type { ImportPreview, ImportRunResult } from '@shared/ipc-types';
import ExportModal from '../ExportModal/ExportModal';
import ImportModal from '../ImportModal/ImportModal';
import type { ExportPhase } from '../ExportModal/ExportModal';
import { useGuardedNav } from '../NavigationGuard/NavigationGuardProvider';

interface Props {
  onNewShelter: () => void;
  onOpenSettings: (page: string) => void;
}

export default function AppHeader({ onNewShelter, onOpenSettings }: Props) {
  const guardedNav = useGuardedNav();
  const dispatch = useDispatch<AppDispatch>();
  const count = useSelector((s: RootState) => s.shelters.list.length);
  const [menuOpen, setMenuOpen] = useState(false);
  const btnRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!menuOpen) return;
    const onDown = (e: MouseEvent) => {
      if (btnRef.current && !btnRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    };
    const onEsc = (e: KeyboardEvent) => { if (e.key === 'Escape') setMenuOpen(false); };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onEsc);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onEsc);
    };
  }, [menuOpen]);

  const openPage = (page: string) => {
    setMenuOpen(false);
    onOpenSettings(page);
  };

  // Export modal state
  const [exportModalOpen, setExportModalOpen] = useState(false);
  const [exportPhase, setExportPhase] = useState<ExportPhase>('exporting');
  const [exportProgress, setExportProgress] = useState<ExportProgress | null>(null);
  const [exportResult, setExportResult] = useState<ExportResult | null>(null);
  const [exportError, setExportError] = useState<string | null>(null);
  const [importPreview, setImportPreview] = useState<ImportPreview | null>(null);
  const [importResult, setImportResult] = useState<ImportRunResult | null>(null);
  const [importPhase, setImportPhase] = useState<'preview' | 'applying' | 'result' | 'error'>('preview');
  const [importError, setImportError] = useState<string | null>(null);
  const [importBusy, setImportBusy] = useState(false);
  const importing = importPreview !== null;

  const handleExport = async () => {
    setExportPhase('exporting');
    setExportProgress(null);
    setExportResult(null);
    setExportError(null);
    setExportModalOpen(true);

    const unsubProgress = window.api.export.onProgress(setExportProgress);
    try {
      const result = await window.api.export.build();
      if (result.cancelled) {
        setExportPhase('cancelled');
      } else {
        setExportResult(result);
        setExportPhase('done');
      }
    } catch (err) {
      setExportError(err instanceof Error ? err.message : String(err));
      setExportPhase('error');
    } finally {
      unsubProgress();
    }
  };

  const handleExportCancelOrDismiss = async () => {
    await window.api.export.cancel().catch(() => {});
    setExportModalOpen(false);
  };

  const handleImport = async () => {
    setImportError(null);
    setImportBusy(true);
    try {
      const result = await window.api.import.preview();
      if (result.cancelled) return;
      setImportPreview(result);
      setImportResult(null);
      setImportPhase('preview');
    } catch (err) {
      setImportError(err instanceof Error ? err.message : String(err));
      setImportPhase('error');
    } finally {
      setImportBusy(false);
    }
  };

  const handleImportApply = async () => {
    if (!importPreview) return;
    setImportPhase('applying');
    try {
      const nextResult = await window.api.import.apply({
        packagePath: importPreview.packagePath,
        packageSha256: importPreview.packageSha256,
      });
      setImportResult(nextResult);
      if (nextResult.status === 'applied' || nextResult.status === 'partial') dispatch(loadShelters());
      setImportPhase('result');
    } catch (err) {
      setImportError(err instanceof Error ? err.message : String(err));
      setImportPhase('error');
    }
  };

  const closeImport = () => {
    setImportPreview(null);
    setImportResult(null);
    setImportError(null);
  };

  return (
    <>
      <header className="app-header">
        <div className="app-brand">
          <div className="app-logo"><img src={gmcLogo} alt="GMC logo" /></div>
          <div className="app-brand-text">
            <div className="app-brand-name">GMC Shelters</div>
            <div className="app-brand-sub">Archive · v1.4.0</div>
          </div>
        </div>

        <div className="header-divider" />

        <div className="header-spacer" />

        <div className="header-meta">
          <span className="dot" />
          <span>DB · {count} records</span>
          <span style={{ opacity: 0.5 }}>·</span>
          <span>FS · sync&apos;d</span>
        </div>

        <div className="header-divider" />

        <button className="btn" onClick={handleExport} disabled={exportModalOpen || importBusy || importing}>
          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
            <ellipse cx="12" cy="5" rx="9" ry="3"/><path d="M3 5v6c0 1.7 4 3 9 3s9-1.3 9-3V5"/><path d="M3 11v6c0 1.7 4 3 9 3s9-1.3 9-3v-6"/>
          </svg>
          Export
        </button>
        <button className="btn" onClick={handleImport} disabled={exportModalOpen || importBusy || importing}>
          Import
        </button>

        {/* Settings cog */}
        <div className="settings-wrap" ref={btnRef}>
          <button
            className="btn icon"
            title="Settings"
            onClick={() => setMenuOpen((o) => !o)}
          >
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
              <circle cx="12" cy="12" r="3"/>
              <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83-2.83l.06-.06A1.65 1.65 0 0 0 4.68 15a1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 2.83-2.83l.06.06A1.65 1.65 0 0 0 9 4.68a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 2.83l-.06.06A1.65 1.65 0 0 0 19.4 9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/>
            </svg>
          </button>
          {menuOpen && (
            <div className="settings-menu">
              <div className="settings-menu-header">Settings</div>
              <button className="settings-menu-item" onClick={() => openPage('architectures')}>
                <span className="ico">
                  <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z"/>
                  </svg>
                </span>
                <span className="text">
                  <span className="title">Architectures</span>
                  <span className="sub">Type taxonomy</span>
                </span>
                <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" style={{ marginLeft: 'auto', color: 'var(--ink-4)' }}>
                  <path d="m9 18 6-6-6-6"/>
                </svg>
              </button>
              <button className="settings-menu-item" onClick={() => openPage('categories')}>
                <span className="ico">
                  <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M4 6h16M4 12h16M4 18h7"/>
                  </svg>
                </span>
                <span className="text">
                  <span className="title">Shelter categories</span>
                  <span className="sub">Type classification</span>
                </span>
                <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" style={{ marginLeft: 'auto', color: 'var(--ink-4)' }}>
                  <path d="m9 18 6-6-6-6"/>
                </svg>
              </button>
              <button className="settings-menu-item" onClick={() => openPage('paths')}>
                <span className="ico">
                  <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"/>
                  </svg>
                </span>
                <span className="text">
                  <span className="title">Paths</span>
                  <span className="sub">Data locations</span>
                </span>
                <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" style={{ marginLeft: 'auto', color: 'var(--ink-4)' }}>
                  <path d="m9 18 6-6-6-6"/>
                </svg>
              </button>
              <button className="settings-menu-item" onClick={() => openPage('ai')}>
                <span className="ico">
                  <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
                    <rect x="3" y="11" width="18" height="10" rx="2"/><circle cx="12" cy="5" r="2"/><path d="M12 7v4"/>
                  </svg>
                </span>
                <span className="text">
                  <span className="title">Collections</span>
                  <span className="sub">Primary Source Management</span>
                </span>
                <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" style={{ marginLeft: 'auto', color: 'var(--ink-4)' }}>
                  <path d="m9 18 6-6-6-6"/>
                </svg>
              </button>
              <button className="settings-menu-item" onClick={() => openPage('ai-settings')}>
                <span className="ico">
                  <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M12 2v4M12 18v4M4.93 4.93l2.83 2.83M16.24 16.24l2.83 2.83M2 12h4M18 12h4M4.93 19.07l2.83-2.83M16.24 7.76l2.83-2.83"/>
                    <circle cx="12" cy="12" r="4"/>
                  </svg>
                </span>
                <span className="text">
                  <span className="title">AI Settings</span>
                  <span className="sub">Model &amp; api key</span>
                </span>
                <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" style={{ marginLeft: 'auto', color: 'var(--ink-4)' }}>
                  <path d="m9 18 6-6-6-6"/>
                </svg>
              </button>
              <button className="settings-menu-item" onClick={() => openPage('about')}>
                <span className="ico">
                  <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
                    <circle cx="12" cy="12" r="10"/><line x1="12" y1="16" x2="12" y2="12"/><line x1="12" y1="8" x2="12.01" y2="8"/>
                  </svg>
                </span>
                <span className="text">
                  <span className="title">About</span>
                  <span className="sub">Version &amp; credits</span>
                </span>
                <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" style={{ marginLeft: 'auto', color: 'var(--ink-4)' }}>
                  <path d="m9 18 6-6-6-6"/>
                </svg>
              </button>
            </div>
          )}
        </div>

        <button className="btn primary" onClick={() => guardedNav(onNewShelter)}>
          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
            <path d="M12 5v14M5 12h14"/>
          </svg>
          New shelter
        </button>
      </header>

      {exportModalOpen && (
        <ExportModal
          phase={exportPhase}
          progress={exportProgress}
          result={exportResult}
          error={exportError}
          onCancel={handleExportCancelOrDismiss}
        />
      )}
      {importPreview && (
        <ImportModal
          preview={importPreview}
          phase={importPhase}
          result={importResult}
          error={importError}
          onApply={handleImportApply}
          onCancel={closeImport}
        />
      )}
      {!importPreview && importError && (
        <div role="alert" style={{ position: 'fixed', inset: 0, zIndex: 1000, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
          <div style={{ position: 'absolute', inset: 0, background: 'rgba(0,0,0,.45)' }} />
          <div style={{ position: 'relative', background: 'var(--surface,#fff)', padding: 20, borderRadius: 10, maxWidth: 430 }}>
            <strong>Import rejected</strong>
            <p style={{ fontSize: 12, color: 'var(--rust,#a04030)' }}>{importError}</p>
            <button className="btn" onClick={closeImport}>Dismiss</button>
          </div>
        </div>
      )}
    </>
  );
}
