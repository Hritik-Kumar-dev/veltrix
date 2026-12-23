import { Crop, Download, Eraser, Printer, Tag, Trash2 } from 'lucide-react';
import { Link } from 'react-router-dom';

export type AppView = 'crop' | 'background' | 'rename' | 'print';

const VIEWS: { view: AppView; label: string; icon: React.ReactNode }[] = [
  { view: 'crop', label: 'Crop', icon: <Crop size={16} /> },
  { view: 'background', label: 'Background', icon: <Eraser size={16} /> },
  { view: 'rename', label: 'Rename', icon: <Tag size={16} /> },
  { view: 'print', label: 'Print', icon: <Printer size={16} /> },
];

interface Props {
  view: AppView;
  onView: (view: AppView) => void;
  hasImages: boolean;
  onExport: () => void;
  onClear: () => void;
}

export function TopBar({ view, onView, hasImages, onExport, onClear }: Props) {
  return (
    <header className="topbar">
      <Link to="/" className="brand" aria-label="VeltriX home">
        <img src="/veltrix-mark.webp" alt="" width={30} height={30} />
        <span>VeltriX</span>
      </Link>
      <nav className="tabs" aria-label="Workspace">
        {VIEWS.map(({ view: v, label, icon }) => (
          <button key={v} type="button" aria-label={label} aria-current={view === v ? 'page' : undefined} onClick={() => onView(v)}>
            {icon} <span>{label}</span>
          </button>
        ))}
      </nav>
      <div className="topbar-actions">
        <button type="button" className="icon-btn icon-btn--danger" onClick={onClear} disabled={!hasImages} title="Remove all images" aria-label="Remove all images"><Trash2 size={16} /></button>
        <button type="button" className="btn" onClick={onExport} disabled={!hasImages} aria-label="Export"><Download size={16} /> <span>Export</span></button>
      </div>
    </header>
  );
}
