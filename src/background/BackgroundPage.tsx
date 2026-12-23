import { useEffect, useRef, useState } from 'react';
import { Download, Eraser, ImagePlus, Loader2, Paintbrush, Scissors, Square, Undo2, WandSparkles } from 'lucide-react';
import toast from 'react-hot-toast';
import { saveBlob } from '../core/exportFiles';
import type { ImageStore } from '../hooks/useImageStore';
import type { CutMethod } from '../imaging/imaging.worker';
import { croppedAsset, currentAsset } from '../types';
import type { ImageItem } from '../types';
import { CutoutStage } from './CutoutStage';
import type { TouchTool } from './CutoutStage';
import { EmptyCutout, buildCutout } from './cutout';
import { blobToMatte } from '../imaging/pixels';
import type { Matte } from './matte';
import { useBackgroundRemoval } from './useBackgroundRemoval';
import type { RemovalProgress } from './useBackgroundRemoval';
import '../styles/background.css';

const BACKDROPS: { label: string; value: string | null }[] = [
  { label: 'None', value: null },
  { label: 'White', value: '#ffffff' },
  { label: 'Light blue', value: '#a9d3f2' },
  { label: 'Blue', value: '#2f6fbf' },
  { label: 'Red', value: '#c4242b' },
];
const METHODS: { label: string; value: CutMethod; hint: string }[] = [
  { label: 'Auto', value: 'auto', hint: 'Drawings on a plain background by colour, everything else by its subject' },
  { label: 'Photo', value: 'photo', hint: 'Finds the subject: people, animals, things, busy backgrounds' },
  { label: 'Drawing', value: 'drawing', hint: 'Removes the plain colour around a cartoon or logo, exactly to the line' },
];
const TOOLS: { label: string; value: TouchTool; icon: React.ReactNode; hint: string }[] = [
  { label: 'Erase', value: 'erase', icon: <Eraser size={15} />, hint: 'Paint over what should go.' },
  { label: 'Bring back', value: 'restore', icon: <Paintbrush size={15} />, hint: 'Paint over what is missing.' },
  { label: 'Erase area', value: 'area', icon: <WandSparkles size={15} />, hint: 'Click a patch of one colour, such as a gap between arm and body.' },
];
const UNDO_STEPS = 20;

const doing = ({ stage, share }: RemovalProgress): string =>
  stage === 'download' ? `Getting the cut-out model, 88 MB, only this once: ${Math.round(share * 100)}%` : 'Removing the background';

interface Props {
  store: ImageStore;
  image: ImageItem;
  onImport: () => void;
  importing: boolean;
}

export default function BackgroundPage({ store, image, onImport, importing }: Props) {
  const { images, setCutout, selectImage } = store;
  const { progress, run, stop } = useBackgroundRemoval(store);
  const [backdrop, setBackdrop] = useState<string | null>(null);
  const [method, setMethod] = useState<CutMethod>('auto');
  const [tool, setTool] = useState<TouchTool | null>(null);
  const [brush, setBrush] = useState(32);
  const [ghost, setGhost] = useState(40);
  /** Earlier outlines of the picture in view, newest last. */
  const [past, setPast] = useState<{ id: string; mattes: Blob[] }>({ id: image.id, mattes: [] });
  const mattes = past.id === image.id ? past.mattes : [];
  const latest = useRef(image);
  useEffect(() => { latest.current = image; });

  const { cutout } = image;
  const source = croppedAsset(image);
  const left = images.filter((item) => !item.cutout).map((item) => item.id);
  const busy = progress?.id === image.id;

  /** Rebuild from an outline. `remember` keeps the one it replaces for Undo. */
  const rebuild = async (matte: Matte, behind: string | null, remember: boolean) => {
    const { id, cutout: before } = image;
    if (!before) return;
    try {
      const next = await buildCutout(source, matte, before.method, behind);
      setCutout(id, next);
      if (remember) {
        setPast((now) => ({ id, mattes: [...(now.id === id ? now.mattes : []), latest.current.cutout?.matte ?? before.matte].slice(-UNDO_STEPS) }));
      }
    } catch (err) {
      if (err instanceof EmptyCutout) toast.error('That would leave nothing of the picture');
      else {
        console.error('Could not change the cut-out', err);
        toast.error('The change could not be saved');
      }
    }
  };

  const chooseBackdrop = async (value: string | null) => {
    setBackdrop(value);
    if (cutout && cutout.backdrop !== value) await rebuild((await blobToMatte(cutout.matte)).matte, value, false);
  };

  const undo = async () => {
    const matte = mattes.at(-1);
    if (!matte || !cutout) return;
    setPast({ id: image.id, mattes: mattes.slice(0, -1) });
    await rebuild((await blobToMatte(matte)).matte, cutout.backdrop, false);
  };

  const start = (ids: string[], how: CutMethod) => {
    setPast({ id: image.id, mattes: [] });
    void run(ids, how, backdrop);
  };

  const result = currentAsset(image);
  const shownBackdrop = cutout ? cutout.backdrop : backdrop;
  const isCustom = shownBackdrop !== null && !BACKDROPS.some((b) => b.value === shownBackdrop);

  return (
    <main className="editor">
      <aside className="queue" aria-label="Images">
        <header className="queue-head">
          <div className="queue-count">
            <p><strong className="data">{images.length - left.length}</strong> of <strong className="data">{images.length}</strong> cut out</p>
            <button type="button" className="icon-btn" title="Add images or PDFs" aria-label="Add images or PDFs" onClick={onImport} disabled={importing}>
              {importing ? <Loader2 size={16} className="spin" /> : <ImagePlus size={16} />}
            </button>
          </div>
          {progress && progress.total > 1 ? (
            <button type="button" className="btn btn--block" onClick={stop}>
              <Square size={13} fill="currentColor" /> Stop <span className="data">{progress.done}/{progress.total}</span>
            </button>
          ) : (
            <button type="button" className="btn btn--block" disabled={!left.length || progress !== null} onClick={() => start(left, method)}>
              <Scissors size={16} /> Remove from {left.length === images.length ? 'all' : 'the rest'}
            </button>
          )}
        </header>
        <ul className="queue-list">
          {images.map((item) => (
            <li key={item.id} className="queue-item" aria-current={item.id === image.id || undefined}>
              <button type="button" className="queue-main" onClick={() => selectImage(item.id)} title={item.name}>
                <span className="queue-thumb queue-thumb--whole"><img src={currentAsset(item).thumbUrl} alt="" loading="lazy" draggable={false} /></span>
                <span className="queue-names"><span className="queue-name">{item.name}</span></span>
                {progress?.id === item.id ? <Loader2 size={15} className="queue-mark spin" />
                  : item.cutout && <Scissors size={14} className="queue-mark" aria-label="Background removed" />}
              </button>
            </li>
          ))}
        </ul>
      </aside>

      <section className="work" aria-label="Picture">
        <header className="work-head">
          <div className="work-title">
            <h2>{image.name}</h2>
            {cutout && <span className="work-position data">{result.width} × {result.height} px</span>}
          </div>
        </header>
        <CutoutStage
          key={source.url} asset={source} cutout={cutout} tool={tool} brush={brush} ghost={tool ? ghost / 100 : 0}
          onTouchUp={(matte) => rebuild(matte, cutout?.backdrop ?? null, true)}
        >
          {busy && progress && (
            <p className="stage-status" role="status"><Loader2 size={16} className="spin" /> {doing(progress)}</p>
          )}
        </CutoutStage>
      </section>

      <aside className="inspector" aria-label="Background settings">
        <div className="inspector-scroll">
          <section className="panel">
            <div className="panel-head"><h3>New background</h3></div>
            <div className="swatches" role="group" aria-label="New background">
              {BACKDROPS.map(({ label, value }) => (
                <button
                  key={label} type="button" className="swatch" title={label} aria-label={label} aria-pressed={shownBackdrop === value}
                  data-clear={value === null || undefined} style={{ background: value ?? undefined }} onClick={() => void chooseBackdrop(value)}
                />
              ))}
              <label className="swatch swatch--pick" title="Pick a colour" data-active={isCustom || undefined}>
                <input type="color" aria-label="Pick a colour" value={shownBackdrop ?? '#ffffff'} onChange={(e) => void chooseBackdrop(e.target.value)} />
              </label>
            </div>
            <p className="hint">{shownBackdrop ? 'The picture keeps its frame, as an ID photo needs.' : 'Trimmed to the subject, ready to pack tightly in Print.'}</p>
          </section>

          <section className="panel">
            <div className="panel-head"><h3>Kind of picture</h3></div>
            <div className="segmented" role="group" aria-label="Kind of picture">
              {METHODS.map((m) => (
                <button
                  key={m.value} type="button" title={m.hint} aria-pressed={method === m.value} disabled={progress !== null}
                  onClick={() => {
                    setMethod(m.value);
                    // Choosing another way is how to ask for another try.
                    if (cutout && m.value !== 'auto' && m.value !== cutout.method) start([image.id], m.value);
                  }}
                >{m.label}</button>
              ))}
            </div>
            <p className="hint">
              {cutout ? `Cut out as a ${cutout.method}. Not right? Try the other kind.` : METHODS.find((m) => m.value === method)!.hint + '.'}
            </p>
          </section>

          {cutout && (
            <section className="panel">
              <div className="panel-head">
                <h3>Touch up</h3>
                <button type="button" className="chip-btn" disabled={!mattes.length} onClick={() => void undo()}><Undo2 size={13} /> Undo</button>
              </div>
              <div className="touch-tools" role="group" aria-label="Touch up">
                {TOOLS.map((t) => (
                  <button key={t.value} type="button" className="btn" aria-pressed={tool === t.value} onClick={() => setTool(tool === t.value ? null : t.value)}>
                    {t.icon} {t.label}
                  </button>
                ))}
              </div>
              {tool && <p className="hint">{TOOLS.find((t) => t.value === tool)!.hint}</p>}
              {(tool === 'erase' || tool === 'restore') && (
                <label className="turn-row"><span className="hint">Brush</span>
                  <input type="range" min={6} max={140} value={brush} onChange={(e) => setBrush(Number(e.target.value))} />
                </label>
              )}
              {tool && (
                <label className="turn-row"><span className="hint">Show original</span>
                  <input type="range" min={0} max={80} value={ghost} onChange={(e) => setGhost(Number(e.target.value))} />
                </label>
              )}
            </section>
          )}
        </div>
        <footer className="inspector-foot">
          {cutout ? (
            <>
              <button type="button" className="btn" onClick={() => { setTool(null); setCutout(image.id, null); }}>Put it back</button>
              <button type="button" className="btn btn--primary btn--grow" onClick={() => saveBlob(result.blob, `${image.name.replace(/\.[^.]+$/, '')}-cutout${result.blob.type === 'image/png' ? '.png' : '.jpg'}`)}>
                <Download size={16} /> Download
              </button>
            </>
          ) : (
            <button type="button" className="btn btn--primary btn--grow" disabled={progress !== null} onClick={() => start([image.id], method)}>
              <Scissors size={16} /> Remove background
            </button>
          )}
        </footer>
      </aside>
    </main>
  );
}
