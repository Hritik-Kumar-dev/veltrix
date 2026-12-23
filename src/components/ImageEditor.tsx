import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Copy, Focus, Loader2, Maximize, RotateCcw, RotateCw, ScanFace, Trash2, Undo2,
} from 'lucide-react';
import toast from 'react-hot-toast';
import type { AutoCropMode, ImageItem, ResizeCompressConfig } from '../types';
import type { ImageStore } from '../hooks/useImageStore';
import { suggestCrops } from '../core/autoCrop';
import type { CropSuggestion } from '../core/autoCrop';
import { fullCrop, normaliseDegrees, quarterTurn, toRectangle, withRatio, withTilt } from '../core/crop';
import type { Crop } from '../core/crop';
import { processImage } from '../core/processImage';
import { duplicateItem } from '../core/importFiles';
import { CropStage } from './CropStage';
import type { Fit } from './CropStage';
import { CropThumbnail } from './CropThumbnail';
import { NumberInput } from './NumberField';
import { OutputPanel } from './OutputPanel';
import { RatioPicker } from './RatioPicker';
import { ResultPreview } from './ResultPreview';

interface Props {
  image: ImageItem;
  /** "3 of 94" */
  position: string;
  hasNext: boolean;
  store: ImageStore;
  /** The batch run is at work; leave detection to it. */
  batchRunning: boolean;
}

const MODES: { mode: AutoCropMode; label: string; hint: string }[] = [
  { mode: 'photo', label: 'ID photo', hint: 'Finds the photo by the face in it, straightens it and turns it upright' },
  { mode: 'document', label: 'Document', hint: 'Finds the outline of a page or card and flattens it' },
];

/** Elements that use Space, Enter or arrow keys themselves. */
const usesKeys = (target: EventTarget | null) =>
  target instanceof Element && target.closest('input, textarea, select, button, a, [role="button"], dialog') !== null;

/** Mount with a key of the image id: all state here belongs to one image. */
export function ImageEditor({ image, position, hasNext, store, batchRunning }: Props) {
  const { editorGlobals: globals, setEditorGlobals } = store;
  const { id, original } = image;
  const lockedRatio = typeof globals.lockedAspectRatio === 'number' ? globals.lockedAspectRatio : null;
  const resizeConfig = globals.lockedResizeConfig ?? image.resizeConfig;

  const [crop, setCrop] = useState<Crop>(() => image.crop ?? withRatio(fullCrop(original), lockedRatio, original));
  const [fit, setFit] = useState<Fit>(() => (image.crop ? { kind: 'crop', corners: image.crop.corners } : { kind: 'image' }));
  const [detecting, setDetecting] = useState(false);
  const [saving, setSaving] = useState(false);
  const [suggestions, setSuggestions] = useState<CropSuggestion[]>([]);
  /** The crop before the straighten slider was touched, so sliding back and forth loses nothing. */
  const beforeTilt = useRef<Crop | null>(null);
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => { alive.current = false; };
  }, []);

  const change = useCallback((next: Crop, settled = true) => {
    beforeTilt.current = null;
    setCrop(next);
    if (settled) store.setCrop(id, next);
  }, [id, store]);

  // ── Auto-crop ──────────────────────────────────────────────────────

  const applySuggestion = useCallback((next: Crop) => {
    change(next);
    setFit({ kind: 'crop', corners: next.corners });
  }, [change]);

  const autoCrop = async (quiet = false) => {
    if (detecting) return;
    setDetecting(true);
    setSuggestions([]);
    try {
      const found = await suggestCrops(image, globals.autoCropMode, lockedRatio ?? crop.ratio);
      if (!alive.current) return;
      if (found.length) {
        applySuggestion(found[0].crop);
        if (found.length > 1) setSuggestions(found);
      } else if (!quiet) {
        toast(globals.autoCropMode === 'photo'
          ? 'No face found. Drag the corners to the photo instead.'
          : 'No page outline found. Drag the corners to the page instead.');
      }
    } catch (err) {
      console.error('Auto-crop failed', err);
      if (alive.current && !quiet) toast.error('Auto-crop could not start. Reload the page and try again.');
    } finally {
      if (alive.current) setDetecting(false);
    }
  };

  const wantsAutoCrop = globals.autoApplyAutoCrop && !batchRunning && !image.crop && image.status !== 'done';
  const autoCropOnOpen = useRef(() => {});
  useEffect(() => { autoCropOnOpen.current = () => void autoCrop(true); });
  useEffect(() => {
    if (!wantsAutoCrop) return;
    const timer = setTimeout(() => autoCropOnOpen.current(), 60); // paint the image first
    return () => clearTimeout(timer);
  }, [wantsAutoCrop]);

  const addAllAsImages = () => {
    const [, ...others] = suggestions;
    store.insertAfter(id, others.map(({ crop: other }, i) => ({
      ...duplicateItem(image),
      name: image.name.replace(/(\.[^.]*)?$/, (ext) => `-${i + 2}${ext}`),
      crop: other,
      processed: null,
      cutout: null,
      enhanced: null,
      status: 'pending' as const,
      needsReview: false,
    })));
    applySuggestion(suggestions[0].crop);
    setSuggestions([]);
    toast.success(`${others.length} more ${others.length === 1 ? 'image' : 'images'} added after this one`);
  };

  // ── Turning and straightening ──────────────────────────────────────

  /** Clockwise turn of the result, as people think of it: the opposite of the content's tilt. */
  const rotation = -crop.tilt;
  /** The slider covers the few degrees around the nearest quarter turn; the buttons do the quarters. */
  const [heldQuarter, setHeldQuarter] = useState<number | null>(null);
  const quarter = heldQuarter ?? Math.round(rotation / 90) * 90;
  const releaseSlider = () => {
    setHeldQuarter(null);
    store.setCrop(id, crop);
  };

  const turn = (direction: 1 | -1) => {
    const next = quarterTurn(crop, direction, original);
    change(next);
    setFit((now) => (now.kind === 'image' ? now : { kind: 'crop', corners: next.corners }));
  };

  const straighten = (degrees: number, settled: boolean) => {
    const base = beforeTilt.current ?? crop;
    const next = withTilt(base, normaliseDegrees(-degrees), original);
    setCrop(next);
    beforeTilt.current = base;
    if (settled) store.setCrop(id, next);
  };

  // ── Saving ─────────────────────────────────────────────────────────

  const save = async (andNext: boolean) => {
    if (saving) return;
    setSaving(true);
    try {
      store.saveResult(id, crop, await processImage(original.url, crop, resizeConfig));
      if (andNext && hasNext) store.selectNext();
      else if (!hasNext) toast.success('All images are done. Export them when ready.');
    } catch (err) {
      console.error('Saving failed', err);
      toast.error(err instanceof Error ? err.message : 'This image could not be saved');
    } finally {
      if (alive.current) setSaving(false);
    }
  };

  const onKey = useRef<(e: KeyboardEvent) => void>(() => {});
  useEffect(() => {
    onKey.current = (e) => {
      if (usesKeys(e.target) || e.altKey || document.querySelector('dialog[open]')) return;
      const withCtrl = e.ctrlKey || e.metaKey;
      const actions: Record<string, () => void> = {
        ArrowLeft: () => (withCtrl ? turn(-1) : straighten(rotation - 1, true)),
        ArrowRight: () => (withCtrl ? turn(1) : straighten(rotation + 1, true)),
        ' ': () => void save(true),
        a: () => void autoCrop(),
      };
      const action = actions[e.key];
      if (!action || (withCtrl && !e.key.startsWith('Arrow'))) return;
      e.preventDefault();
      if (!e.repeat || e.key.startsWith('Arrow')) action();
    };
  });
  useEffect(() => {
    const listener = (e: KeyboardEvent) => onKey.current(e);
    window.addEventListener('keydown', listener);
    return () => window.removeEventListener('keydown', listener);
  }, []);

  const setResize = (config: ResizeCompressConfig) => {
    if (globals.lockedResizeConfig) setEditorGlobals({ lockedResizeConfig: config });
    else store.setResizeConfig(id, config);
  };

  const status = image.status === 'done'
    ? { kind: 'done', text: 'Saved' }
    : image.needsReview ? { kind: 'review', text: 'Check this one' } : null;

  return (
    <>
      <section className="work" aria-label="Crop">
        <header className="work-head">
          <div className="work-title">
            <h2 className="data" title={image.name}>{image.name}</h2>
            <span className="work-position">{position}</span>
            {status && <span className="tag" data-kind={status.kind}>{status.text}</span>}
          </div>
          <div className="work-tools">
            <button type="button" className="icon-btn" title="Make a copy" aria-label="Make a copy" onClick={() => store.insertAfter(id, [duplicateItem(image)])}><Copy size={16} /></button>
            <button
              type="button" className="icon-btn" title="Start over from the original" aria-label="Start over from the original"
              disabled={!image.crop && !image.processed}
              onClick={() => {
                store.resetImage(id);
                beforeTilt.current = null;
                setSuggestions([]);
                setCrop(withRatio(fullCrop(original), lockedRatio, original));
                setFit({ kind: 'image' });
              }}
            ><Undo2 size={16} /></button>
            <button type="button" className="icon-btn icon-btn--danger" title="Remove from the queue" aria-label="Remove from the queue" onClick={() => store.removeImage(id)}><Trash2 size={16} /></button>
          </div>
        </header>

        <div className="stage-wrap">
          <CropStage
            src={original.url} image={original} crop={crop} fit={fit} busy={detecting}
            onFitChange={setFit} onCropChange={change}
          />
          {detecting && <p className="stage-status" role="status"><Loader2 size={15} className="spin" /> Finding the {globals.autoCropMode === 'photo' ? 'photo' : 'page'}</p>}
          <div className="stage-zoom">
            <button type="button" className="icon-btn" aria-pressed={fit.kind === 'image'} title="Show the whole image" aria-label="Show the whole image" onClick={() => setFit({ kind: 'image' })}><Maximize size={16} /></button>
            <button type="button" className="icon-btn" aria-pressed={fit.kind === 'crop'} title="Zoom to the crop" aria-label="Zoom to the crop" onClick={() => setFit({ kind: 'crop', corners: crop.corners })}><Focus size={16} /></button>
          </div>
        </div>

        {suggestions.length > 1 && (
          <div className="found">
            <p>{suggestions.length} photos found</p>
            <div className="found-list">
              {suggestions.map((s, i) => (
                <button
                  key={i} type="button" className="found-item" aria-pressed={s.crop === crop}
                  aria-label={`Use photo ${i + 1}`} onClick={() => applySuggestion(s.crop)}
                >
                  <CropThumbnail src={original.url} crop={s.crop} />
                </button>
              ))}
            </div>
            <button type="button" className="btn" onClick={addAllAsImages}>Make each its own image</button>
          </div>
        )}
      </section>

      <aside className="inspector" aria-label="Settings">
        <div className="inspector-scroll">
          <ResultPreview image={image} crop={crop} config={resizeConfig} />

          <section className="panel">
            <div className="panel-head"><h3>Auto-crop</h3></div>
            <div className="segmented" role="group" aria-label="What to look for">
              {MODES.map(({ mode, label, hint }) => (
                <button key={mode} type="button" title={hint} aria-pressed={globals.autoCropMode === mode} onClick={() => setEditorGlobals({ autoCropMode: mode })}>
                  {label}
                </button>
              ))}
            </div>
            <button type="button" className="btn btn--block" onClick={() => void autoCrop()} disabled={detecting || batchRunning}>
              {detecting ? <Loader2 size={16} className="spin" /> : <ScanFace size={16} />} Find and straighten
              <kbd>A</kbd>
            </button>
            <label className="check">
              <input type="checkbox" checked={globals.autoApplyAutoCrop} onChange={(e) => setEditorGlobals({ autoApplyAutoCrop: e.target.checked })} />
              Run when an image opens
            </label>
          </section>

          <section className="panel">
            <div className="panel-head"><h3>Frame</h3></div>
            <div className="segmented" role="group" aria-label="How the corners move">
              <button type="button" aria-pressed={!crop.free} title="A straight rectangle" onClick={() => change(toRectangle(crop, crop.ratio, original))}>Rectangle</button>
              <button type="button" aria-pressed={crop.free} title="Move each corner to flatten a photo taken at an angle" onClick={() => change({ ...crop, free: true })}>Four corners</button>
            </div>
            <div className="turn-row">
              <button type="button" className="icon-btn icon-btn--box" title="Turn left (Ctrl+←)" aria-label="Turn left" onClick={() => turn(-1)}><RotateCcw size={16} /></button>
              <input
                type="range" min={-45} max={45} step={0.1} aria-label="Straighten"
                value={normaliseDegrees(rotation - quarter)}
                onChange={(e) => {
                  setHeldQuarter(quarter);
                  straighten(quarter + Number(e.target.value), false);
                }}
                onPointerUp={releaseSlider} onKeyUp={releaseSlider} onBlur={() => setHeldQuarter(null)}
              />
              <button type="button" className="icon-btn icon-btn--box" title="Turn right (Ctrl+→)" aria-label="Turn right" onClick={() => turn(1)}><RotateCw size={16} /></button>
              <span className="degrees">
                <NumberInput
                  aria-label="Rotation in degrees" min={-180} max={180} step={0.1} live
                  value={Number(rotation.toFixed(1)) + 0} onChange={(degrees) => straighten(degrees, true)}
                />°
              </span>
            </div>
          </section>

          <RatioPicker
            ratio={crop.ratio} locked={globals.lockedAspectRatio !== null}
            onChange={(ratio) => {
              if (globals.lockedAspectRatio !== null) setEditorGlobals({ lockedAspectRatio: ratio ?? 'free' });
              change(withRatio(crop, ratio, original));
            }}
            onLockChange={(locked) => setEditorGlobals({ lockedAspectRatio: locked ? crop.ratio ?? 'free' : null })}
          />
          <OutputPanel
            config={resizeConfig} onChange={setResize} locked={globals.lockedResizeConfig !== null}
            onLockChange={(locked) => {
              if (!locked) store.setResizeConfig(id, resizeConfig);
              setEditorGlobals({ lockedResizeConfig: locked ? resizeConfig : null });
            }}
          />
        </div>

        <footer className="inspector-foot">
          {hasNext && <button type="button" className="btn" onClick={store.selectNext} disabled={saving}>Skip</button>}
          <button type="button" className="btn btn--primary btn--grow" onClick={() => void save(true)} disabled={saving}>
            {saving && <Loader2 size={16} className="spin" />}
            {hasNext ? 'Save and next' : 'Save'}
            <kbd>Space</kbd>
          </button>
        </footer>
      </aside>
    </>
  );
}
