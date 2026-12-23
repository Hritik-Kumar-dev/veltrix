import { Suspense, lazy, useMemo, useRef, useState } from 'react';
import { Undo2 } from 'lucide-react';
import { Toaster } from 'react-hot-toast';
import { Analytics } from '@vercel/analytics/react';
import { SpeedInsights } from '@vercel/speed-insights/react';
import { EmptyState } from '../../components/EmptyState';
import { ExportDialog } from '../../components/ExportDialog';
import { ImageEditor } from '../../components/ImageEditor';
import { ImageQueue } from '../../components/ImageQueue';
import { RenamePage } from '../../components/RenamePage';
import { TopBar } from '../../components/TopBar';
import type { AppView } from '../../components/TopBar';
import { Dialog } from '../../components/Dialog';
import { finalNames } from '../../core/exportFiles';
import { ACCEPTED_FILES } from '../../core/importFiles';
import { nextPendingId } from '../../core/queue';
import { useBatchAutoCrop } from '../../hooks/useBatchAutoCrop';
import { useFileImport } from '../../hooks/useFileImport';
import { UNDO_DELAY_MS, useImageStore } from '../../hooks/useImageStore';
import '../../styles/editor.css';

const BackgroundPage = lazy(() => import('../../background/BackgroundPage'));
const PrintStudio = lazy(() => import('../../printStudio/PrintStudio'));

export default function EditorApp() {
  const store = useImageStore();
  const { images, activeImage, activeId, pendingDelete, ready, renameConfig, editorGlobals } = store;
  const [view, setView] = useState<AppView>('crop');
  const [dialog, setDialog] = useState<'export' | 'clear' | null>(null);
  const picker = useRef<HTMLInputElement>(null);
  const batch = useBatchAutoCrop(store);
  const { importAll, progress: importing, dropping } = useFileImport(store.addImages);

  const names = useMemo(() => finalNames(images, renameConfig), [images, renameConfig]);
  const openPicker = () => picker.current?.click();
  const active = activeImage ?? images[0] ?? null;

  return (
    <div className="app">
      <TopBar
        view={view} onView={setView} hasImages={images.length > 0}
        onExport={() => setDialog('export')} onClear={() => setDialog('clear')}
      />

      {!ready ? <main className="empty" aria-busy="true" />
        : view === 'print' ? (
          <Suspense fallback={<main className="empty" aria-busy="true" />}>
            <PrintStudio
              store={store} onImport={openPicker} importing={importing !== null}
              onFixEdges={(id) => { store.selectImage(id); setView('background'); }}
            />
          </Suspense>
        ) : !active ? <EmptyState onImport={openPicker} importing={importing !== null} />
          : view === 'background' ? (
            <Suspense fallback={<main className="empty" aria-busy="true" />}>
              <BackgroundPage store={store} image={active} onImport={openPicker} importing={importing !== null} />
            </Suspense>
          ) : view === 'rename' ? (
            <RenamePage
              images={images} names={names} config={renameConfig}
              onChange={store.setRenameConfig} onReset={store.resetRenameConfig} onMove={store.moveImage}
            />
          ) : (
            <main className="editor">
              <ImageQueue
                images={images} names={names} activeId={active.id}
                onSelect={store.selectImage} onRemove={store.removeImage} onMove={store.moveImage}
                onImport={openPicker} importing={importing} batch={batch}
              />
              <ImageEditor
                // A batch run saves crops behind the editor's back; remount to show them.
                key={`${active.id}/${active.status === 'done' && batch.progress ? 'batch' : 'own'}`}
                image={active} store={store} batchRunning={batch.progress !== null}
                position={`${images.indexOf(active) + 1} of ${images.length}`}
                hasNext={nextPendingId(images, activeId) !== null}
              />
            </main>
          )}

      <input
        ref={picker} type="file" accept={ACCEPTED_FILES} multiple hidden
        onChange={(e) => {
          void importAll([...(e.target.files ?? [])]);
          e.target.value = '';
        }}
      />

      {pendingDelete && (
        <div className="undo" role="status" key={pendingDelete.image.id} style={{ '--undo-time': `${UNDO_DELAY_MS}ms` } as React.CSSProperties}>
          <span className="undo-text">Removed <span className="data">{pendingDelete.image.name}</span></span>
          <button type="button" className="btn" onClick={store.undoRemove}><Undo2 size={15} /> Undo</button>
        </div>
      )}

      {dropping && <div className="drop-hint"><p>Drop to add</p></div>}

      {dialog === 'export' && (
        <ExportDialog
          images={images} names={names} zipFilename={editorGlobals.zipFilename}
          onZipFilename={(zipFilename) => store.setEditorGlobals({ zipFilename })} onClose={() => setDialog(null)}
        />
      )}
      {dialog === 'clear' && (
        <Dialog
          title={`Remove all ${images.length} images?`} onClose={() => setDialog(null)}
          footer={(
            <>
              <button type="button" className="btn" onClick={() => setDialog(null)}>Keep them</button>
              <button
                type="button" className="btn btn--danger"
                onClick={() => { batch.stop(); store.clearAll(); setDialog(null); }}
              >Remove all</button>
            </>
          )}
        >
          <p>Saved crops that you have not exported are lost. The files on your computer are not touched.</p>
        </Dialog>
      )}

      <Toaster position="bottom-center" toastOptions={{ className: 'toast' }} containerStyle={{ bottom: 'var(--toast-bottom)' }} />
      <Analytics />
      <SpeedInsights />
    </div>
  );
}
