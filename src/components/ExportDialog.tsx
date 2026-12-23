import { useState } from 'react';
import { Loader2 } from 'lucide-react';
import toast from 'react-hot-toast';
import { formatBytes } from '../core/encode';
import { exportSeparately, exportZip, zipBaseName } from '../core/exportFiles';
import { currentAsset } from '../types';
import type { ImageItem } from '../types';
import { Dialog } from './Dialog';

interface Props {
  images: ImageItem[];
  names: Map<string, string>;
  zipFilename: string;
  onZipFilename: (name: string) => void;
  onClose: () => void;
}

export function ExportDialog({ images, names, zipFilename, onZipFilename, onClose }: Props) {
  const done = images.filter((image) => image.status === 'done');
  const [onlyDone, setOnlyDone] = useState(done.length > 0);
  const [format, setFormat] = useState<'zip' | 'files'>('zip');
  const [working, setWorking] = useState(false);

  const chosen = onlyDone ? done : images;
  const bytes = chosen.reduce((sum, image) => sum + currentAsset(image).blob.size, 0);
  const files = `${chosen.length} ${chosen.length === 1 ? 'file' : 'files'}`;

  const run = async () => {
    setWorking(true);
    try {
      if (format === 'zip') await exportZip(chosen, names, zipFilename);
      else await exportSeparately(chosen, names);
      toast.success(`${files} exported`);
      onClose();
    } catch (err) {
      console.error('Export failed', err);
      toast.error('Export failed. Try fewer images at a time.');
      setWorking(false);
    }
  };

  return (
    <Dialog
      title="Export" onClose={onClose}
      footer={(
        <>
          <span className="dialog-note data">{files}, {formatBytes(bytes)}</span>
          <button type="button" className="btn btn--primary" onClick={() => void run()} disabled={working || !chosen.length}>
            {working && <Loader2 size={16} className="spin" />} {format === 'zip' ? 'Download ZIP' : 'Download files'}
          </button>
        </>
      )}
    >
      <p className="panel-label" id="export-which">Which images</p>
      <div className="segmented" role="group" aria-labelledby="export-which">
        <button type="button" aria-pressed={onlyDone} onClick={() => setOnlyDone(true)} disabled={!done.length}>Saved <span className="data">{done.length}</span></button>
        <button type="button" aria-pressed={!onlyDone} onClick={() => setOnlyDone(false)}>All <span className="data">{images.length}</span></button>
      </div>
      {!onlyDone && done.length < images.length && (
        <p className="hint">{images.length - done.length} not saved yet. They are exported as imported, without a crop.</p>
      )}
      <p className="panel-label" id="export-how">As</p>
      <div className="segmented" role="group" aria-labelledby="export-how">
        <button type="button" aria-pressed={format === 'zip'} onClick={() => setFormat('zip')}>One ZIP</button>
        <button type="button" aria-pressed={format === 'files'} onClick={() => setFormat('files')}>Separate files</button>
      </div>
      {format === 'zip' && (
        <label className="field"><span>ZIP name</span>
          <span className="suffixed">
            <input
              type="text" value={zipFilename} spellCheck={false} placeholder="veltrix_export"
              onChange={(e) => onZipFilename(e.target.value)} onBlur={() => onZipFilename(zipBaseName(zipFilename))}
            />
            <span>.zip</span>
          </span>
        </label>
      )}
    </Dialog>
  );
}
