import { useEffect, useRef, useState } from 'react';
import { FileDown, ImagePlus, Loader2, Minus, Plus, Sparkles, Trash2, WandSparkles } from 'lucide-react';
import toast from 'react-hot-toast';
import { Dialog } from '../components/Dialog';
import { saveBlob } from '../core/exportFiles';
import { safeFileName } from '../renameUtils';
import { EnhanceDialog } from '../enhance/EnhanceDialog';
import { AUTO_ENHANCE, enhanceImage } from '../enhance/enhanceImage';
import { currentAsset, plainAsset } from '../types';
import type { EnhanceSettings, Enhanced, ImageItem } from '../types';
import { LOW_DPI, ArrangePanel } from './ArrangePanel';
import type { ArrangeOptions } from './ArrangePanel';
import { arrange, pagesWith } from './arrange';
import { freeShare, getCell, packGrid, unpackGrid } from './bitGrid';
import { ElementPanel } from './ElementPanel';
import { fitInside, printDpi, resolveSize, sheetSlots } from './layout';
import { LeftoverPanel } from './LeftoverPanel';
import { takenPaper } from './outline';
import { PagePanel } from './PagePanel';
import { PrintCanvas, TRAY_TYPE } from './PrintCanvas';
import { renderPage } from './renderPage';
import { SheetPanel } from './SheetPanel';
import type { SheetRequest } from './SheetPanel';
import { PX_PER_MM, effectivePageSize } from './units';
import type { PrintDocument } from './types';
import { usePrintStudio } from './usePrintStudio';
import '../styles/print.css';

const ZOOM_STEPS = [0.25, 0.33, 0.5, 0.67, 0.75, 1, 1.25, 1.5, 2, 3, 4];
const DPI = [150, 300, 600];
const PAGE_MARGIN_MM = 8;
type Format = 'pdf' | 'png' | 'jpg';

interface Props {
  images: ImageItem[];
  onEnhanced: (id: string, enhanced: Enhanced | null) => void;
  onImport: () => void;
  importing: boolean;
}

export default function PrintStudio({ images, onEnhanced, onImport, importing }: Props) {
  const studio = usePrintStudio();
  const { doc, selected, displayUnit } = studio;
  const page = effectivePageSize(doc);
  const [exporting, setExporting] = useState<Format | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [mode, setMode] = useState<'arrange' | 'sheet'>('arrange');
  const [arranging, setArranging] = useState(false);
  const [enhancing, setEnhancing] = useState<string | null>(null);
  /** Pictures improved so far, in pictures, or null when none is being worked on. */
  const [enhanced, setEnhanced] = useState<{ done: number; total: number } | null>(null);
  /** Images ticked in the tray. None ticked means all of them. */
  const [picked, setPicked] = useState<string[]>([]);
  const sheetImages = picked.length ? images.filter((image) => picked.includes(image.id)) : images;

  // Zoom: null follows the window so that the whole page is always in view.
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
  const fitZoom = Math.max(0.1, Math.min(
    (room.width - 48) / (page.width_mm * PX_PER_MM), (room.height - 48) / (page.height_mm * PX_PER_MM),
  ));
  const zoom = chosenZoom ?? fitZoom;

  const place = (imageId: string, at?: { x: number; y: number }) => {
    const image = images.find((item) => item.id === imageId);
    if (!image) return;
    const { width, height } = currentAsset(image);
    const size = fitInside(width / height, page.width_mm * 0.4, page.height_mm * 0.4);
    const center = at ?? { x: page.width_mm / 2, y: page.height_mm / 2 };
    studio.addElements([{
      sourceImageId: imageId, lockAspect: true, rotation_deg: 0,
      x_mm: center.x - size.width / 2, y_mm: center.y - size.height / 2,
      width_mm: size.width, height_mm: size.height,
    }]);
  };

  const fillSheet = ({ width, height, gap, copies }: SheetRequest) => {
    const used = doc.used ? unpackGrid(doc.used) : null;
    const isFree = (x: number, y: number) => {
      for (let cy = Math.floor(y); used && cy < y + height; cy++) for (let cx = Math.floor(x); cx < x + width; cx++) if (getCell(used, cx, cy)) return false;
      return true;
    };
    const slots = sheetSlots({
      pageWidth: page.width_mm, pageHeight: page.height_mm, width, height, gap, margin: PAGE_MARGIN_MM,
    }).filter((slot) => isFree(slot.x, slot.y));
    const wanted = sheetImages.flatMap((image) => Array.from({ length: copies }, () => image));
    if (!slots.length) {
      toast.error('This photo size does not fit the page');
      return;
    }
    studio.clearPage();
    studio.addElements(wanted.slice(0, slots.length).map((image, i) => {
      // Never stretch a face: photos of other proportions sit centred in their slot.
      const asset = currentAsset(image);
      const size = fitInside(asset.width / asset.height, width, height);
      return {
        sourceImageId: image.id, lockAspect: true, rotation_deg: 0,
        x_mm: slots[i].x + (width - size.width) / 2, y_mm: slots[i].y + (height - size.height) / 2,
        width_mm: size.width, height_mm: size.height,
      };
    }));
    if (wanted.length > slots.length) {
      toast(`${slots.length} fit on this page. ${wanted.length - slots.length} left out.`);
    }
  };

  const exportAs = async (format: Format) => {
    setExporting(format);
    try {
      const blob = format === 'pdf'
        ? await (await import('./pdfExport')).exportToPdf(pages, images)
        : await renderPage(doc, images, format === 'png' ? 'image/png' : 'image/jpeg');
      saveBlob(blob, `${safeFileName(doc.name, 'layout')}.${format}`);
    } catch (err) {
      console.error('Page export failed', err);
      toast.error(format === 'pdf' ? 'The PDF could not be made' : 'The page is too large at this resolution. Lower the dpi.');
    } finally {
      setExporting(null);
    }
  };

  /** Pages arranged in one go are printed in one go. */
  const pages = pagesWith(doc, studio.documents);
  const leftovers = studio.documents.filter((other) => other.used && other.id !== doc.id).length;

  /** Say what happened, with a way back to the pages as they were. */
  const announce = (message: string, before: PrintDocument[], activeId: string) => toast((t) => (
    <span className="toast-undo">
      {message}
      <button type="button" className="chip-btn" onClick={() => { studio.setDocuments(before, activeId); toast.dismiss(t.id); }}>Undo</button>
    </span>
  ), { id: 'pages', duration: 9000 });

  const runArrange = async (options: ArrangeOptions) => {
    setArranging(true);
    const before = studio.documents;
    try {
      const jobs = sheetImages.map((image) => {
        const asset = currentAsset(image);
        const size = resolveSize(studio.sizes[image.id], asset.width / asset.height);
        return { image, width_mm: size.width_mm, height_mm: size.height_mm, lockAspect: size.fixed !== 'both', copies: size.copies };
      }).filter((job) => job.copies > 0);
      const result = await arrange({ ...options, jobs, documents: before, docId: doc.id, images });
      if (result.placed) {
        studio.setDocuments(result.documents, result.activeId);
        const sheets = `${result.pages} ${result.pages === 1 ? 'page' : 'pages'}`;
        announce(`${result.placed} ${result.placed === 1 ? 'picture' : 'pictures'} on ${sheets}${result.leftovers ? `, ${result.leftovers} of them leftover paper` : ''}`, before, doc.id);
      }
      if (result.tooLarge.length) {
        toast.error(`Too large for this page: ${result.tooLarge.map((image) => image.name).join(', ')}`, { duration: 8000 });
      }
    } catch (err) {
      console.error('Arranging failed', err);
      toast.error('The pictures could not be arranged');
    } finally {
      setArranging(false);
    }
  };

  const markPrinted = async () => {
    const before = studio.documents;
    const used = packGrid(await takenPaper(doc, images));
    studio.setDocuments(before.map((other) => (other.id === doc.id ? { ...other, used, elements: [] } : other)), doc.id);
    announce(`Sheet kept, ${Math.round(freeShare(used) * 100)}% of it still free`, before, doc.id);
  };

  const startFresh = () => {
    const before = studio.documents;
    studio.setDocuments(before.map((other) => (other.id === doc.id ? { ...other, used: undefined } : other)), doc.id);
    announce('Now a new, blank sheet', before, doc.id);
  };

  const enhanceAll = async (list: ImageItem[], settingsFor: (image: ImageItem) => EnhanceSettings) => {
    let failed = 0;
    for (const [i, image] of list.entries()) {
      setEnhanced({ done: i, total: list.length });
      try {
        onEnhanced(image.id, await enhanceImage(image, settingsFor(image), (_, share) => setEnhanced({ done: i + share, total: list.length })));
      } catch (err) {
        console.error(`Could not improve ${image.name}`, err);
        failed++;
      }
    }
    setEnhanced(null);
    if (failed) toast.error(`${failed === 1 ? '1 picture' : `${failed} pictures`} could not be improved. Close other tabs to free memory, then try again.`);
    else toast.success(list.length === 1 ? 'Picture improved' : `${list.length} pictures improved`);
  };

  /** Colour for every picture, and more pixels for those that need them at their printed size. */
  const autoSettings = (image: ImageItem): EnhanceSettings => {
    const asset = plainAsset(image);
    const size = resolveSize(studio.sizes[image.id], asset.width / asset.height);
    return { ...AUTO_ENHANCE, enlarge: printDpi(asset, size.width_mm, size.height_mm) < LOW_DPI * 1.4 };
  };

  const enhanceImageItem = images.find((image) => image.id === enhancing);
  const selectedImage = selected && images.find((image) => image.id === selected.sourceImageId);
  const adjustable = selectedImage ?? sheetImages[0];

  const zoomStep = (direction: 1 | -1) => {
    const next = direction === 1 ? ZOOM_STEPS.find((z) => z > zoom + 0.01) : ZOOM_STEPS.findLast((z) => z < zoom - 0.01);
    if (next) setZoom(next);
  };

  const exportButton = (format: Format, label: string, main = false) => (
    <button
      type="button" className={`btn${main ? ' btn--primary btn--grow' : ''}`}
      disabled={exporting !== null || !doc.elements.length} onClick={() => void exportAs(format)}
    >
      {exporting === format ? <Loader2 size={16} className="spin" /> : main && <FileDown size={16} />} {label}
    </button>
  );

  return (
    <main className="print">
      <aside className="tray" aria-label="Images">
        <div className="panel-head">
          <h3>Images</h3>
          <button type="button" className="icon-btn" title="Add images or PDFs" aria-label="Add images or PDFs" onClick={onImport} disabled={importing}>
            {importing ? <Loader2 size={16} className="spin" /> : <ImagePlus size={16} />}
          </button>
        </div>
        {images.length ? <p className="hint">Click to place on the page. Tick to use only some of them.</p>
          : <p className="hint">Add images to place them on the page.</p>}
        <ul className="tray-list">
          {images.map((image) => (
            <li key={image.id}>
              <button
                type="button" className="tray-item" title={image.name} aria-label={`Place ${image.name}`} draggable
                onClick={() => place(image.id)}
                onDragStart={(e) => {
                  e.dataTransfer.setData(TRAY_TYPE, image.id);
                  e.dataTransfer.effectAllowed = 'copy';
                }}
              >
                <img src={currentAsset(image).thumbUrl} alt="" loading="lazy" draggable={false} />
              </button>
              <input
                type="checkbox" className="tray-pick" aria-label={`Use only ticked images: ${image.name}`} checked={picked.includes(image.id)}
                onChange={(e) => setPicked((now) => (e.target.checked ? [...now, image.id] : now.filter((p) => p !== image.id)))}
              />
            </li>
          ))}
        </ul>
      </aside>

      <section className="print-work" aria-label="Page">
        <header className="print-head">
          <select aria-label="Layout" value={doc.id} onChange={(e) => studio.openDocument(e.target.value)}>
            {studio.documents.map((d) => <option key={d.id} value={d.id}>{d.name || 'Untitled'}{d.used ? ` (leftover, ${Math.round(freeShare(d.used) * 100)}% free)` : ''}</option>)}
          </select>
          <button type="button" className="icon-btn" title="New layout" aria-label="New layout" onClick={studio.newDocument}><Plus size={16} /></button>
          <button type="button" className="icon-btn icon-btn--danger" title="Delete this layout" aria-label="Delete this layout" onClick={() => setConfirmDelete(true)}><Trash2 size={16} /></button>
          <div className="print-zoom">
            <button type="button" className="icon-btn" title="Zoom out" aria-label="Zoom out" onClick={() => zoomStep(-1)}><Minus size={16} /></button>
            <button type="button" className="chip-btn data" title="Fit the page" aria-pressed={chosenZoom === null} onClick={() => setZoom(null)}>{Math.round(zoom * 100)}%</button>
            <button type="button" className="icon-btn" title="Zoom in" aria-label="Zoom in" onClick={() => zoomStep(1)}><Plus size={16} /></button>
          </div>
        </header>
        <div className="print-area" ref={areaRef}>
          {room.width > 0 && (
            <PrintCanvas
              doc={doc} zoom={zoom} images={images} selectedId={selected?.id ?? null}
              onSelect={studio.select} onUpdate={studio.updateElement} onDelete={studio.deleteElement}
              onDropImage={(id, x, y) => place(id, { x, y })}
            />
          )}
        </div>
      </section>

      <aside className="inspector" aria-label="Page settings">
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
          <section className="panel">
            <div className="segmented" role="group" aria-label="Fill the page">
              <button type="button" aria-pressed={mode === 'arrange'} onClick={() => setMode('arrange')}>Save paper</button>
              <button type="button" aria-pressed={mode === 'sheet'} onClick={() => setMode('sheet')}>ID photo sheet</button>
            </div>
            {mode === 'arrange' ? (
              <ArrangePanel
                images={sheetImages} sizes={studio.sizes} unit={displayUnit} leftovers={leftovers} busy={arranging}
                onSizes={studio.setSizes} onArrange={(options) => void runArrange(options)}
              />
            ) : <SheetPanel count={sheetImages.length} onFill={fillSheet} />}
          </section>
          <section className="panel">
            <div className="panel-head">
              <h3>Picture quality</h3>
              {enhanced && <span className="data panel-value">{Math.min(enhanced.total, Math.floor(enhanced.done) + 1)}/{enhanced.total}</span>}
            </div>
            <p className="hint">Corrects dull or yellow colour, sharpens, and redraws pictures too small for their print size.</p>
            <div className="field-row">
              <button
                type="button" className="btn btn--grow" disabled={!sheetImages.length || enhanced !== null}
                onClick={() => void enhanceAll(sheetImages, autoSettings)}
              >
                {enhanced ? <Loader2 size={16} className="spin" /> : <WandSparkles size={16} />} {enhanced ? 'Improving' : `Improve ${sheetImages.length > 1 ? `all ${sheetImages.length}` : ''}`}
              </button>
              <button type="button" className="btn" disabled={!adjustable || enhanced !== null} title={adjustable ? `Adjust ${adjustable.name}` : undefined} onClick={() => setEnhancing(adjustable?.id ?? null)}>
                <Sparkles size={16} /> Adjust
              </button>
            </div>
          </section>
          <LeftoverPanel doc={doc} onPrinted={() => void markPrinted()} onFresh={startFresh} />
          <PagePanel doc={doc} unit={displayUnit} onUnit={studio.setUnit} onChange={studio.updateDocument} />
          <section className="panel">
            <div className="panel-head"><h3>File</h3></div>
            <label className="field"><span>Name</span>
              <input type="text" value={doc.name} spellCheck={false} onChange={(e) => studio.updateDocument({ name: e.target.value })} />
            </label>
            <label className="field"><span>PNG and JPG resolution</span>
              <select value={doc.exportSettings.dpi} onChange={(e) => studio.updateDocument({ exportSettings: { dpi: Number(e.target.value) } })}>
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
          key={enhanceImageItem.id} image={enhanceImageItem} others={sheetImages.length - (sheetImages.includes(enhanceImageItem) ? 1 : 0)}
          progress={enhanced && enhanced.done / enhanced.total}
          onApply={(settings, toAll) => {
            const list = toAll ? [enhanceImageItem, ...sheetImages.filter((image) => image.id !== enhanceImageItem.id)] : [enhanceImageItem];
            void enhanceAll(list, () => settings).then(() => setEnhancing(null));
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
              <button type="button" className="btn btn--danger" onClick={() => { studio.deleteDocument(); setConfirmDelete(false); }}>Delete layout</button>
            </>
          )}
        >
          <p>Your images stay in the queue. Only this page arrangement is lost.</p>
        </Dialog>
      )}
    </main>
  );
}
