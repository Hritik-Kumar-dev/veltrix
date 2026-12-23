import { useEffect, useRef, useState } from 'react';
import { FileDown, ImagePlus, Loader2, Minus, Plus, Trash2, X } from 'lucide-react';
import toast from 'react-hot-toast';
import { Dialog } from '../components/Dialog';
import { saveBlob } from '../core/exportFiles';
import { EnhanceDialog } from '../enhance/EnhanceDialog';
import { AUTO_COLOR, NO_COLOR } from '../enhance/color';
import { enhanceImage, hasQuality, settingsOf } from '../enhance/enhanceImage';
import { safeFileName } from '../renameUtils';
import { currentAsset } from '../types';
import type { EnhanceSettings, Enhanced, ImageItem } from '../types';
import { addToPages, onPiece, packPages, pageLike, shrinkToPage } from './arrange';
import { ElementPanel } from './ElementPanel';
import { countOf, gridFor, pieceName, printDpi, resolveSize } from './layout';
import { PagePanel } from './PagePanel';
import { PassportPanel } from './PassportPanel';
import { PickPanel } from './PickPanel';
import { PiecesPanel } from './PiecesPanel';
import { PrintCanvas, TRAY_TYPE } from './PrintCanvas';
import { QualityPanel } from './QualityPanel';
import { cutLine, placedElements, renderPage } from './renderPage';
import { SavePaperPanel } from './SavePaperPanel';
import type { PackChoice } from './SavePaperPanel';
import { PX_PER_MM, effectivePageSize } from './units';
import type { PaperPiece, PrintDocument, PrintElement } from './types';
import { numberStrips, usePrintStudio } from './usePrintStudio';
import '../styles/print.css';

const ZOOM_STEPS = [0.25, 0.33, 0.5, 0.67, 0.75, 1, 1.25, 1.5, 2, 3, 4];
const DPI = [150, 300, 600];
const NEW_PICTURE_GAP_MM = 2;
type Format = 'pdf' | 'png' | 'jpg';

interface Props {
  images: ImageItem[];
  onEnhanced: (id: string, enhanced: Enhanced | null) => void;
  onImport: () => void;
  importing: boolean;
}

const pagesText = (n: number) => `${n} ${n === 1 ? 'page' : 'pages'}`;

export default function PrintStudio({ images, onEnhanced, onImport, importing }: Props) {
  const studio = usePrintStudio();
  const { doc, pages, mode, selected, displayUnit, pieces } = studio;
  const page = effectivePageSize(doc);
  const [exporting, setExporting] = useState<Format | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [busy, setBusy] = useState<'place' | 'pack' | 'shrink' | null>(null);
  const [enhancing, setEnhancing] = useState<string | null>(null);
  /** Pictures improved so far, in pictures, or null when none is being worked on. */
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [pickedIds, setPicked] = useState<string[]>([]);
  const picked = images.filter((image) => pickedIds.includes(image.id));

  const placed = pages.flatMap((p) => placedElements(p, images));
  const timesPlaced = new Map<string, number>();
  for (const { image } of placed) timesPlaced.set(image.id, (timesPlaced.get(image.id) ?? 0) + 1);
  const selectedImage = selected && images.find((image) => image.id === selected.sourceImageId);
  /** What quality and colour apply to: the picture chosen on the page, or those ticked in the tray. */
  const targets = selectedImage ? [selectedImage] : picked;

  // Zoom: null follows the window so that a whole page is always in view.
  const [chosenZoom, setZoom] = useState<number | null>(null);
  const [room, setRoom] = useState({ width: 0, height: 0 });
  const areaRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = areaRef.current;
    if (!el) return;
    const observer = new ResizeObserver(([entry]) => setRoom(entry.contentRect));
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  const sizes = pages.map(effectivePageSize);
  /** Two pages side by side where there is room, so that nothing hides below the edge. */
  const across = pages.length > 1 && room.width > 640 ? 2 : 1;
  const caption = pages.length > 1 ? 56 : 24;
  const fitZoom = Math.max(0.1, Math.min(
    ((room.width - 32) / across - (across - 1) * 11) / (Math.max(...sizes.map((s) => s.width_mm)) * PX_PER_MM),
    (room.height - caption) / (Math.max(...sizes.map((s) => s.height_mm)) * PX_PER_MM),
  ));
  const zoom = chosenZoom ?? fitZoom;

  /** Say what happened, with a way back to the pages as they were. */
  const announce = (message: string) => {
    const before = { documents: studio.documents, active: studio.active, pieces };
    toast((t) => (
      <span className="toast-undo">
        {message}
        <button type="button" className="chip-btn" onClick={() => { studio.restore(before); toast.dismiss(t.id); }}>Undo</button>
      </span>
    ), { id: 'pages', duration: 9000 });
  };

  const newElement = (image: ImageItem): PrintElement => {
    const asset = currentAsset(image);
    const size = resolveSize(studio.sizes[image.id], asset.width / asset.height);
    return {
      id: crypto.randomUUID(), sourceImageId: image.id, lockAspect: size.fixed !== 'both', rotation_deg: 0, zIndex: 0,
      x_mm: 0, y_mm: 0, width_mm: size.width_mm, height_mm: size.height_mm,
    };
  };

  const work = async (kind: 'place' | 'pack' | 'shrink', job: () => Promise<void>) => {
    setBusy(kind);
    try {
      await job();
    } catch (err) {
      console.error('Placing pictures failed', err);
      toast.error('The pictures could not be placed');
    } finally {
      setBusy(null);
    }
  };

  const warnLarge = (n: number) => {
    if (n) toast(`${n === 1 ? '1 picture is' : `${n} pictures are`} larger than the paper. Choose a larger page or a smaller size.`, { id: 'large', duration: 8000 });
  };

  const placePicked = () => work('place', async () => {
    const added = picked.flatMap((image) => {
      const copies = resolveSize(studio.sizes[image.id], 1).copies;
      return Array.from({ length: copies }, () => newElement(image));
    });
    const result = await addToPages(pages, added, images, NEW_PICTURE_GAP_MM);
    announce(`${added.length === 1 ? '1 picture' : `${added.length} pictures`} added. ${pagesText(result.pages.length)} in all.`);
    studio.setPages(doc.group, result.pages, { select: added.length === 1 ? added[0].id : null });
    setPicked([]);
    warnLarge(result.tooLarge);
  });

  const dropOn = (target: PrintDocument, imageId: string, x: number, y: number) => {
    const image = images.find((item) => item.id === imageId);
    if (!image) return;
    const el = newElement(image);
    const zIndex = Math.max(0, ...target.elements.map((other) => other.zIndex)) + 1;
    const dropped = { ...el, zIndex, x_mm: x - el.width_mm / 2, y_mm: y - el.height_mm / 2 };
    studio.setPages(doc.group, pages.map((p) => (p.id === target.id ? { ...p, elements: [...p.elements, dropped] } : p)), { select: el.id });
    setPicked([]);
  };

  const pack = (choice: PackChoice) => work('pack', async () => {
    // Paper lying under another layout is spoken for.
    const taken = new Set(studio.documents.map((d) => d.piece));
    const free = choice.usePieces ? pieces.filter((piece) => !taken.has(piece.number)).sort((a, b) => a.height_mm - b.height_mm) : [];
    const result = await packPages(pages, images, free, { ...choice, budgetMs: 2500 });
    announce(`All ${placed.length} pictures packed on ${pagesText(result.pages.length)}`);
    studio.setPages(doc.group, result.pages, { cut: true });
    warnLarge(result.tooLarge);
  });

  const shrink = (choice: PackChoice) => work('shrink', async () => {
    const result = await shrinkToPage(pages, images, { ...choice, budgetMs: 300 });
    if (!result) {
      toast.error('There are too many pictures for one page');
      return;
    }
    announce(`All ${placed.length} pictures on one page, at ${Math.round(result.scale * 100)}% of their size`);
    studio.setPages(doc.group, [result.page], { cut: true });
  });

  const makePassport = () => {
    const { passport } = studio;
    const people = picked.flatMap((image) => Array.from({ length: countOf(passport, image.id) }, () => image));
    const first = gridFor(passport, page);
    if (!first.slots.length) {
      toast.error('This photo size does not fit the paper');
      return;
    }
    const made: PrintDocument[] = [];
    for (let at = 0; at < people.length;) {
      const base: PrintDocument = made.length ? pageLike(doc) : { ...doc, elements: [] };
      const { slots, exactPerRow } = made.length
        ? gridFor({ ...passport, width_mm: first.width, height_mm: first.height }, effectivePageSize(base)) : first;
      if (!slots.length || (made.length && exactPerRow < 1)) break;
      const here = people.slice(at, at + slots.length);
      at += here.length;
      made.push({
        ...base,
        elements: here.map((image, i) => ({
          id: crypto.randomUUID(), sourceImageId: image.id, x_mm: slots[i].x, y_mm: slots[i].y, width_mm: first.width, height_mm: first.height,
          rotation_deg: 0, lockAspect: true, cover: true, border: passport.border, zIndex: i + 1,
        })),
      });
    }
    announce(`${people.length} photos on ${pagesText(made.length)}`);
    studio.setPages(doc.group, made, { cut: true });
  };

  const saveStrips = (of: PrintDocument[]) => {
    const names = of.filter((p) => cutLine(p, p.elements) && !p.cut?.saved).map((p) => pieceName(p.cut!.piece));
    announce(names.length ? `${names.join(', ')} saved. Find it under Leftover paper.` : 'That paper is used up');
    for (const p of of) studio.savePiece(p.id);
  };

  const exportAs = async (format: Format) => {
    setExporting(format);
    try {
      // A number that is on a real piece of paper already must not be printed again.
      const again = pages.filter((p) => p.cut?.saved).map((p) => p.id);
      const fresh = numberStrips(studio.documents, studio.nextPiece, (d) => again.includes(d.id)).documents.filter((d) => d.group === doc.group);
      if (again.length) studio.numberPages(again);
      const name = safeFileName(pages[0].name, 'layout');
      if (format === 'pdf') saveBlob(await (await import('./pdfExport')).exportToPdf(fresh.filter((p) => p.elements.length), images), `${name}.pdf`);
      else {
        const filled = fresh.filter((p) => p.elements.length);
        for (const [i, p] of filled.entries()) {
          const blob = await renderPage(p, images, format === 'png' ? 'image/png' : 'image/jpeg');
          saveBlob(blob, `${name}${filled.length > 1 ? `-${i + 1}` : ''}.${format}`);
        }
      }
    } catch (err) {
      console.error('Page export failed', err);
      toast.error(format === 'pdf' ? 'The PDF could not be made' : 'The page is too large at this resolution. Lower the dpi.');
    } finally {
      setExporting(null);
    }
  };

  const enhance = async (list: ImageItem[], settingsFor: (image: ImageItem) => EnhanceSettings) => {
    let failed = 0;
    let sharp = 0;
    for (const [i, image] of list.entries()) {
      setProgress({ done: i, total: list.length });
      const settings = settingsFor(image);
      if (settings.quality !== 'original' && hasQuality(image, settings.quality)) sharp++;
      try {
        onEnhanced(image.id, await enhanceImage(image, settings, (_, share) => setProgress({ done: i + share, total: list.length })));
      } catch (err) {
        console.error(`Could not improve ${image.name}`, err);
        failed++;
      }
    }
    setProgress(null);
    if (failed) toast.error(`${failed === 1 ? '1 picture' : `${failed} pictures`} could not be improved. Close other tabs to free memory, then try again.`);
    else if (sharp) toast(`${sharp === 1 ? '1 picture has' : `${sharp} pictures have`} that many pixels already`);
    else toast.success('Done');
  };

  const usePiece = (piece: PaperPiece) => {
    announce(`This page is now ${pieceName(piece.number)}`);
    studio.setPages(doc.group, pages.map((p) => (p.id === doc.id ? onPiece(p, piece) : p)));
  };

  const zoomStep = (direction: 1 | -1) => {
    const next = direction === 1 ? ZOOM_STEPS.find((z) => z > zoom + 0.01) : ZOOM_STEPS.findLast((z) => z < zoom - 0.01);
    if (next) setZoom(next);
  };

  const exportButton = (format: Format, label: string, main = false) => (
    <button
      type="button" className={`btn${main ? ' btn--primary btn--grow' : ''}`}
      disabled={exporting !== null || !placed.length} onClick={() => void exportAs(format)}
    >
      {exporting === format ? <Loader2 size={16} className="spin" /> : main && <FileDown size={16} />} {label}
    </button>
  );

  const enhanceImageItem = images.find((image) => image.id === enhancing);
  const layouts = studio.documents.filter((d, i, all) => d.mode === mode && all.findIndex((other) => other.group === d.group) === i);

  return (
    <main className="print">
      <aside className="tray" aria-label="Images">
        <div className="panel-head">
          <h3>Images</h3>
          <button type="button" className="icon-btn" title="Add images or PDFs" aria-label="Add images or PDFs" onClick={onImport} disabled={importing}>
            {importing ? <Loader2 size={16} className="spin" /> : <ImagePlus size={16} />}
          </button>
        </div>
        {images.length ? (
          <div className="tray-bar">
            <span className="hint">{picked.length ? `${picked.length} selected` : 'Click to select'}</span>
            <button type="button" className="chip-btn" onClick={() => { studio.select(null); setPicked(picked.length ? [] : images.map((image) => image.id)); }}>
              {picked.length ? 'Clear' : 'Select all'}
            </button>
          </div>
        ) : <p className="hint">Add images to print them.</p>}
        <ul className="tray-list">
          {images.map((image) => {
            const isPicked = pickedIds.includes(image.id);
            const times = timesPlaced.get(image.id);
            return (
              <li key={image.id}>
                <button
                  type="button" className="tray-item" title={image.name} aria-label={`Select ${image.name}`} aria-pressed={isPicked} draggable={mode === 'free'}
                  onClick={() => {
                    studio.select(null);
                    setPicked((now) => (isPicked ? now.filter((id) => id !== image.id) : [...now, image.id]));
                  }}
                  onDragStart={(e) => {
                    e.dataTransfer.setData(TRAY_TYPE, image.id);
                    e.dataTransfer.effectAllowed = 'copy';
                  }}
                >
                  <img src={currentAsset(image).thumbUrl} alt="" loading="lazy" draggable={false} />
                </button>
                {times && <span className="tray-times data" title={`${times} on the page`}>×{times}</span>}
              </li>
            );
          })}
        </ul>
      </aside>

      <section className="print-work" aria-label="Page">
        <header className="print-head">
          <div className="segmented print-mode" role="group" aria-label="What to print">
            <button type="button" aria-pressed={mode === 'free'} onClick={() => studio.setMode('free')}>Free layout</button>
            <button type="button" aria-pressed={mode === 'passport'} onClick={() => studio.setMode('passport')}>Passport photos</button>
          </div>
          <select aria-label="Layout" value={doc.group} onChange={(e) => studio.openPage(layouts.find((d) => d.group === e.target.value)!.id)}>
            {layouts.map((d) => <option key={d.group} value={d.group}>{d.name || 'Untitled'}</option>)}
          </select>
          <button type="button" className="icon-btn" title="New layout" aria-label="New layout" onClick={studio.newLayout}><Plus size={16} /></button>
          <button type="button" className="icon-btn icon-btn--danger" title="Delete this layout" aria-label="Delete this layout" onClick={() => setConfirmDelete(true)}><Trash2 size={16} /></button>
          <div className="print-zoom">
            <button type="button" className="icon-btn" title="Zoom out" aria-label="Zoom out" onClick={() => zoomStep(-1)}><Minus size={16} /></button>
            <button type="button" className="chip-btn data" title="Fit the page" aria-pressed={chosenZoom === null} onClick={() => setZoom(null)}>{Math.round(zoom * 100)}%</button>
            <button type="button" className="icon-btn" title="Zoom in" aria-label="Zoom in" onClick={() => zoomStep(1)}><Plus size={16} /></button>
          </div>
        </header>
        <div className="print-area" ref={areaRef}>
          {room.width > 0 && (
            <div className="pages" data-many={pages.length > 1 || undefined} style={{ '--across': across } as React.CSSProperties}>
              {pages.map((p, i) => (
                <figure key={p.id} className="sheet" data-active={p.id === doc.id || undefined} onPointerDownCapture={() => studio.openPage(p.id)}>
                  {pages.length > 1 && (
                    <figcaption>
                      Page {i + 1} of {pages.length}{p.piece && `, on ${pieceName(p.piece)}`}
                      <button type="button" className="icon-btn" title="Delete this page" aria-label={`Delete page ${i + 1}`} onClick={() => { announce(`Page ${i + 1} deleted`); studio.deletePage(p.id); }}><X size={14} /></button>
                    </figcaption>
                  )}
                  <PrintCanvas
                    doc={p} zoom={zoom} images={images} selectedId={selected?.id ?? null}
                    onSelect={(id) => { studio.select(id); if (id) setPicked([]); }}
                    onUpdate={studio.updateElement} onDelete={studio.deleteElement} onMoveToPage={studio.moveToPage}
                    onDropImage={(id, x, y) => dropOn(p, id, x, y)}
                  />
                </figure>
              ))}
              {mode === 'free' && placed.length > 0 && (
                <button type="button" className="chip-btn pages-add" onClick={() => studio.setPages(doc.group, [...pages, pageLike(pages[pages.length - 1])])}><Plus size={14} /> Add a page</button>
              )}
            </div>
          )}
        </div>
      </section>

      <aside className="inspector" aria-label="Print settings">
        <div className="inspector-scroll">
          {selected && selectedImage && (
            <ElementPanel
              key={selected.id} element={selected} unit={displayUnit} dpi={printDpi(currentAsset(selectedImage), selected.width_mm, selected.height_mm)}
              onUpdate={(patch) => studio.updateElement(selected.id, patch)}
              onDelete={() => studio.deleteElement(selected.id)}
              onDuplicate={() => studio.duplicateElement(selected.id)}
              onRestack={(direction) => studio.restack(selected.id, direction)}
            />
          )}
          {mode === 'free' && !selected && (picked.length > 0 ? (
            <PickPanel images={picked} sizes={studio.sizes} unit={displayUnit} busy={busy !== null} onSizes={studio.setSizes} onPlace={() => void placePicked()} />
          ) : (
            <p className="hint print-start">
              {placed.length ? 'Drag a picture on the page to move it. Click it to change its size, quality or colour.' : 'Select pictures on the left. Then set their size and quality, and put them on the page.'}
            </p>
          ))}
          {mode === 'passport' && !selected && (
            <PassportPanel images={picked} settings={studio.passport} page={page} onChange={studio.setPassport} onMake={makePassport} />
          )}
          {targets.length > 0 && (
            <QualityPanel
              images={targets} progress={progress}
              onQuality={(quality) => void enhance(targets, (image) => ({ ...settingsOf(image), quality }))}
              onAutoColor={(on) => void enhance(targets, (image) => ({ ...settingsOf(image), ...(on ? AUTO_COLOR : NO_COLOR) }))}
              onAdjust={() => setEnhancing(targets[0].id)}
            />
          )}
          {mode === 'free' && placed.length > 0 && !picked.length && (
            <SavePaperPanel pictures={placed.length} pages={pages.length} pieces={pieces.length} busy={busy === 'place' ? null : busy} onPack={(c) => void pack(c)} onShrink={(c) => void shrink(c)} />
          )}
          <PiecesPanel
            doc={doc} pieces={pieces}
            onMark={(on) => (on ? studio.numberPages([doc.id]) : studio.updatePage({ cut: undefined }))}
            onPrinted={() => saveStrips([doc])} onUse={usePiece}
            onThrowAway={(piece) => { announce(`${pieceName(piece.number)} removed`); studio.deletePiece(piece.number); }}
          />
          <PagePanel
            doc={doc} unit={displayUnit} pieces={pieces} onUnit={studio.setUnit} onPiece={usePiece}
            onChange={(patch) => (doc.piece ? studio.updatePage({ ...patch, piece: undefined }) : studio.updateLayout(doc.group, patch))}
          />
          <section className="panel">
            <div className="panel-head"><h3>File</h3></div>
            <label className="field"><span>Name</span>
              <input type="text" value={doc.name} spellCheck={false} onChange={(e) => studio.updateLayout(doc.group, { name: e.target.value })} />
            </label>
            <label className="field"><span>PNG and JPG resolution</span>
              <select value={doc.exportSettings.dpi} onChange={(e) => studio.updateLayout(doc.group, { exportSettings: { dpi: Number(e.target.value) } })}>
                {[...new Set([...DPI, doc.exportSettings.dpi])].sort((a, b) => a - b).map((d) => <option key={d} value={d}>{d} dpi</option>)}
              </select>
            </label>
          </section>
        </div>
        <footer className="inspector-foot">
          {exportButton('jpg', 'JPG')}
          {exportButton('png', 'PNG')}
          {exportButton('pdf', pages.length > 1 ? `PDF, ${pages.length} pages` : 'Download PDF', true)}
        </footer>
      </aside>

      {enhanceImageItem && (
        <EnhanceDialog
          key={enhanceImageItem.id} image={enhanceImageItem} others={targets.length - 1}
          progress={progress && progress.done / progress.total}
          onApply={(settings, toAll) => {
            void enhance(toAll ? targets : [enhanceImageItem], (image) => ({ ...settings, quality: settingsOf(image).quality })).then(() => setEnhancing(null));
          }}
          onRemove={() => { onEnhanced(enhanceImageItem.id, null); setEnhancing(null); }}
          onClose={() => setEnhancing(null)}
        />
      )}

      {confirmDelete && (
        <Dialog
          title={`Delete ${doc.name || 'this layout'}?`} onClose={() => setConfirmDelete(false)}
          footer={(
            <>
              <button type="button" className="btn" onClick={() => setConfirmDelete(false)}>Keep it</button>
              <button type="button" className="btn btn--danger" onClick={() => { studio.deleteLayout(doc.group); setConfirmDelete(false); }}>Delete layout</button>
            </>
          )}
        >
          <p>Your images and saved paper stay. Only this arrangement{pages.length > 1 ? ` of ${pages.length} pages` : ''} is lost.</p>
        </Dialog>
      )}
    </main>
  );
}
