import { ImagePlus, Loader2 } from 'lucide-react';

interface Props {
  onImport: () => void;
  importing: boolean;
}

export function EmptyState({ onImport, importing }: Props) {
  return (
    <main className="empty">
      <div className="empty-frame">
        <h1>Drop photos, scans or PDFs here</h1>
        <p>Photos of ID photos are found, straightened and turned upright for you. Nothing leaves this device.</p>
        <button type="button" className="btn btn--primary btn--large" onClick={onImport} disabled={importing}>
          {importing ? <Loader2 size={18} className="spin" /> : <ImagePlus size={18} />} Choose files
        </button>
        <p className="empty-hint">or paste an image with <kbd>Ctrl</kbd> <kbd>V</kbd></p>
      </div>
    </main>
  );
}
