import { ArrowLeft, ArrowRight, RotateCcw } from 'lucide-react';
import { currentAsset } from '../types';
import type { ImageItem, RenameConfig } from '../types';
import { NumberField } from './NumberField';
import { useReorder } from '../hooks/useReorder';

interface Props {
  images: ImageItem[];
  names: Map<string, string>;
  config: RenameConfig;
  onChange: (config: RenameConfig) => void;
  onReset: () => void;
  onMove: (id: string, to: number) => void;
}

export function RenamePage({ images, names, config, onChange, onReset, onMove }: Props) {
  const { itemProps } = useReorder(onMove);
  const set = (patch: Partial<RenameConfig>) => onChange({ ...config, ...patch });

  return (
    <main className="rename">
      <section className="rename-gallery" aria-label="Order">
        <header className="rename-head">
          <h1>Order and names</h1>
          <p>Drag to reorder. Numbers follow the order.</p>
        </header>
        <ol className="rename-grid">
          {images.map((image, i) => (
            <li key={image.id} className="card" {...itemProps(image.id, i)}>
              <div className="card-image">
                <img src={currentAsset(image).thumbUrl} alt="" loading="lazy" draggable={false} />
                <div className="card-moves">
                  <button type="button" className="icon-btn" aria-label={`Move ${image.name} earlier`} disabled={i === 0} onClick={() => onMove(image.id, i - 1)}><ArrowLeft size={15} /></button>
                  <button type="button" className="icon-btn" aria-label={`Move ${image.name} later`} disabled={i === images.length - 1} onClick={() => onMove(image.id, i + 1)}><ArrowRight size={15} /></button>
                </div>
              </div>
              <p className="card-final data" title={names.get(image.id)}>{names.get(image.id)}</p>
              <p className="card-name" title={image.name}>{image.name}</p>
            </li>
          ))}
        </ol>
      </section>

      <aside className="rename-settings" aria-label="Name settings">
        <section className="panel">
          <div className="panel-head">
            <h3>File names</h3>
            <button type="button" className="chip-btn" onClick={onReset}><RotateCcw size={13} /> Reset</button>
          </div>
          <label className="field"><span>Prefix</span>
            <input type="text" value={config.prefix} spellCheck={false} placeholder="e.g. class-7" onChange={(e) => set({ prefix: e.target.value })} />
          </label>
          <div className="field-row">
            <NumberField label="First number" value={config.startNumber} min={0} max={1e9} whole live onChange={(startNumber) => set({ startNumber })} />
            <NumberField label="Digits" value={config.padding} min={1} max={10} whole live onChange={(padding) => set({ padding })} />
          </div>
          <label className="check">
            <input type="checkbox" checked={config.keepOriginalName} onChange={(e) => set({ keepOriginalName: e.target.checked })} />
            Keep the original name
          </label>
          {images[0] && <p className="name-example"><span>First file</span><span className="data">{names.get(images[0].id)}</span></p>}
        </section>
      </aside>
    </main>
  );
}
