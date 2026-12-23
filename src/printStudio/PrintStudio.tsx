import { useEffect, useRef, useState } from 'react';
import { FileDown, ImagePlus, Loader2, Minus, Plus, Trash2, X } from 'lucide-react';
import toast from 'react-hot-toast';
import { Dialog } from '../components/Dialog';
import { saveBlob } from '../core/exportFiles';
import { buildCutout } from '../background/cutout';
import { useBackgroundRemoval } from '../background/useBackgroundRemoval';
import type { ImageStore } from '../hooks/useImageStore';
import { blobToMatte } from '../imaging/pixels';
import { EnhanceDialog } from '../enhance/EnhanceDialog';
import { AUTO_COLOR, NO_COLOR } from '../enhance/color';
import { enhanceImage, hasQuality, settingsOf } from '../enhance/enhanceImage';
import { safeFileName } from '../renameUtils';
import { croppedAsset, currentAsset } from '../types';
import type { EnhanceSettings, ImageItem } from '../types';
import { addToPages, onPiece, packPages, pageLike, shrinkToPage } from './arrange';
import { SHEET_MARGIN_MM, countOf, cutReach, fitOnePage, gridFor, pagesNeeded, pictureBox, pieceName, printDpi, resolveSize } from './layout';
import { nearestFree } from './outline';
import { PagePanel } from './PagePanel';
import { PassportPanel } from './PassportPanel';
import { PickPanel } from './PickPanel';
import { PiecesPanel } from './PiecesPanel';
import { PictureCard } from './PictureCard';
import { PictureTools } from './PictureTools';
import type { PictureActions } from './PictureTools';
import { PrintCanvas, TRAY_TYPE } from './PrintCanvas';
import { cutLine, placedElements, renderPage } from './renderPage';
import { CutOutlineField } from './CutOutlineField';
import { SavePaperPanel } from './SavePaperPanel';
import { PX_PER_MM, effectivePageSize } from './units';
import type { PaperPiece, PrintDocument, PrintElement } from './types';
import { numberStrips, usePrintStudio } from './usePrintStudio';
import '../styles/background.css';
import '../styles/print.css';

const ZOOM_STEPS = [0.25, 0.33, 0.5, 0.67, 0.75, 1, 1.25, 1.5, 2, 3, 4];
const DPI = [150, 300, 600];
type Format = 'pdf' | 'png' | 'jpg';

interface Props {
  store: ImageStore;
  onImport: () => void;
  importing: boolean;
  /** Open a picture in the Background tab, to correct its cut-out by brush. */
  onFixEdges: (id: string) => void;
}

const pagesText = (n: number) => `${n} ${n === 1 ? 'page' : 'pages'}`;

/** Lets React show what was just changed, so that later work sees it. */
const nextRender = () => new Promise((resolve) => { setTimeout(resolve); });

export default function PrintStudio({ store, onImport, importing, onFixEdges }: Props) {
  const { images, setEnhanced: onEnhanced } = store;
  const studio = usePrintStudio();
  const { doc, pages, mode, displayUnit, pieces, packing } = studio;
  const page = effectivePageSize(doc);
  const [exporting, setExporting] = useState<Format | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [busy, setBusy] = useState<'place' | 'pack' | 'shrink' | null>(null);
  /** Pictures improved so far, in pictures, or null when none is being worked on. */
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [pickedIds, setPicked] = useState<string[]>([]);
  const picked = images.filter((image) => pickedIds.includes(image.id));

  const placed = pages.flatMap((p) => placedElements(p, images));
  const timesPlaced = new Map<string, number>();
  for (const { image } of placed) timesPlaced.set(image.id, (timesPlaced.get(image.id) ?? 0) + 1);
  const selectedImage = studio.selected && images.find((image) => image.id === studio.selected!.sourceImageId);
  /** As it is shown: a picture cut out since it was placed has other proportions. */
  const selected = studio.selected && selectedImage
    ? pictureBox(studio.selected, currentAsset(selectedImage).width / currentAsset(selectedImage).height) : null;
  const margin = mode === 'passport' ? Math.min(packing.margin, SHEET_MARGIN_MM) : packing.margin;
  const manual = pages.some((p) => p.manual);
  /** Pictures the light and colour dialog applies to. */
  const [placing, setPlacing] = useState(false);
  const [adjusting, setAdjusting] = useState<ImageItem[]>([]);
  /** Asked when passport photos need more than one page. */
  const [askPages, setAskPages] = useState<{ total: number; pages: number } | null>(null);
  const removal = useBackgroundRemoval(store);
  /** For work that goes on after pictures or pages changed. */
  const latest = useRef({ images, pages, documents: studio.documents, group: doc.group, selectedId: studio.selected?.id ?? null });
  useEffect(() => { latest.current = { images, pages, documents: studio.documents, group: doc.group, selectedId: studio.selected?.id ?? null }; });
  /** Call right after changing the pages: waits until `latest` has the change. */
  const pagesChanged = async () => {
    const before = latest.current.documents;
    for (let tries = 0; tries < 60 && latest.current.documents === before; tries++) await nextRender();
  };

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
  /** Pages stand one below the other. The top of the next one stays in sight, so that nobody misses it. */
  const caption = pages.length > 1 ? 118 : 24;
  const fitZoom = Math.max(0.1, Math.min(
    (room.width - 32) / (Math.max(...sizes.map((s) => s.width_mm)) * PX_PER_MM),
    (room.height - caption) / (Math.max(...sizes.map((s) => s.height_mm)) * PX_PER_MM),
  ));
  const zoom = chosenZoom ?? fitZoom;

  // A picture that went to a page out of sight, or was just added there, is brought into view.
  const selectedPage = pages.find((p) => p.elements.some((el) => el.id === studio.selected?.id))?.id;
  useEffect(() => {
    const area = areaRef.current;
    const picture = area?.querySelector('[data-selected]');
    if (!area || !picture) return;
    const [box, view] = [picture.getBoundingClientRect(), area.getBoundingClientRect()];
    if (box.bottom < view.top || box.top > view.bottom) picture.scrollIntoView({ block: 'center' });
  }, [studio.selected?.id, selectedPage]);

  const addPage = async () => {
    studio.setPages(doc.group, [...pages, pageLike(pages[pages.length - 1])]);
    await nextRender();
    areaRef.current?.querySelector('.sheet:last-of-type')?.scrollIntoView({ block: 'center' });
  };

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

  /** The cutting outline of a picture: as on this layout, or as asked for before it was placed. */
  const cutOf = (image: ImageItem): number | undefined => {
    const here = placed.filter((item) => item.image.id === image.id);
    return here.length ? here.find(({ el }) => el.cutAround !== undefined)?.el.cutAround : studio.cutting[image.id];
  };

  const newElement = (image: ImageItem): PrintElement => {
    const asset = currentAsset(image);
    const size = resolveSize(studio.sizes[image.id], asset.width / asset.height);
    return {
      id: crypto.randomUUID(), sourceImageId: image.id, lockAspect: size.fixed !== 'both', rotation_deg: 0, zIndex: 0,
      x_mm: 0, y_mm: 0, width_mm: size.width_mm, height_mm: size.height_mm,
      cutAround: cutOf(image),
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

  /** Pack all pictures of the layout, `added` ones included. */
  const pack = async (added: PrintElement[], settings = packing, select: string | null = null): Promise<{ pages: number; shrunk: number }> => {
    const { pages: before, images: all, group } = latest.current;
    const [first, ...rest] = before;
    const whole = [{ ...first, elements: [...first.elements, ...added] }, ...rest];
    // Paper lying under another layout is spoken for.
    const taken = new Set(studio.documents.map((d) => d.piece));
    const free = settings.usePieces ? pieces.filter((piece) => !taken.has(piece.number)).sort((a, b) => a.height_mm - b.height_mm) : [];
    const n = whole.reduce((sum, p) => sum + p.elements.length, 0);
    const { gap, turn } = settings;
    const result = await packPages(whole, all, free, { gap, turn, margin: settings.margin, budgetMs: n < 2 ? 200 : Math.min(4500, 1000 + n * 250) });
    if (result.pages.length) studio.setPages(group, result.pages, { cut: true, select });
    return { pages: result.pages.length, shrunk: result.shrunk };
  };

  const warnShrunk = (n: number) => {
    if (n) toast(`${n === 1 ? '1 picture was' : `${n} pictures were`} larger than the paper and had to be made smaller. Choose larger paper under Paper to keep the size.`, { id: 'large', duration: 9000 });
  };

  const placePicked = () => work('place', async () => {
    const added = picked.flatMap((image) => {
      const { copies } = resolveSize(studio.sizes[image.id], 1);
      return Array.from({ length: copies }, () => newElement(image));
    });
    const what = added.length === 1 ? '1 picture' : `${added.length} pictures`;
    announce(`${what} added`);
    let shrunk: number;
    if (manual) {
      const result = await addToPages(pages, added, images, packing.gap, margin);
      studio.setPages(doc.group, result.pages, { select: added.length === 1 ? added[0].id : null });
      shrunk = result.shrunk;
    } else ({ shrunk } = await pack(added, packing, added.length === 1 ? added[0].id : null));
    setPicked([]);
    warnShrunk(shrunk);
  });

  const packAll = () => work('pack', async () => {
    announce(`All ${placed.length} pictures packed`);
    warnShrunk((await pack([])).shrunk);
  });

  /**
   * After a picture was moved, turned or resized: if it now lies on another one or sticks out of the
   * page, bring it to the nearest free place, on another page if there is none on this one.
   */
  const settle = async (id: string, patch: Partial<Omit<PrintElement, 'id'>> = {}, onPage?: string, byHand = true) => {
    const { pages: all, images: list } = latest.current;
    const home = all.find((p) => p.elements.some((el) => el.id === id));
    const image = list.find((item) => item.id === home?.elements.find((el) => el.id === id)?.sourceImageId);
    if (!home || !image) return;
    const asset = currentAsset(image);
    let el = pictureBox({ ...home.elements.find((e) => e.id === id)!, ...patch }, asset.width / asset.height);
    const target = all.find((p) => p.id === onPage) ?? home;
    const paper = effectivePageSize(target);
    const rad = (el.rotation_deg * Math.PI) / 180;
    const [c, n] = [Math.abs(Math.cos(rad)), Math.abs(Math.sin(rad))];
    const round = cutReach(el) * 2 * (c + n);
    const most = Math.min(
      (Math.floor(paper.width_mm - margin * 2) - 0.01 - round) / (el.width_mm * c + el.height_mm * n),
      (Math.floor(paper.height_mm - margin * 2) - 0.01 - round) / (el.width_mm * n + el.height_mm * c),
    );
    if (most < 1) {
      el = {
        ...el, width_mm: el.width_mm * most, height_mm: el.height_mm * most,
        x_mm: el.x_mm + (el.width_mm * (1 - most)) / 2, y_mm: el.y_mm + (el.height_mm * (1 - most)) / 2,
      };
      warnShrunk(1);
    }
    const others = all.filter((p) => p !== target);
    for (const page of [target, ...others, { ...pageLike(target), id: '' }]) {
      const spot = await nearestFree(page, el, list, margin);
      if (!spot) continue;
      const settled = { ...el, ...spot };
      if (page.id) {
        studio.moveToPage(id, page.id, settled);
        if (page !== target) toast(`No room left there. Moved to page ${all.indexOf(page) + 1}.`, { id: 'room' });
      } else {
        studio.setPages(home.group, [
          ...all.map((p) => ({ ...p, elements: p.elements.filter((e) => e.id !== id) })), { ...page, id: crypto.randomUUID(), elements: [settled] },
        ], { select: id });
        toast('No room left there. Moved to a new page.', { id: 'room' });
      }
      break;
    }
    if (byHand) studio.updateLayout(home.group, { manual: true });
  };

  /** From the card: a new size is packed again right away, unless pictures were placed by hand. */
  const changeSelected = (patch: Partial<Omit<PrintElement, 'id'>>) => {
    if (!selected) return;
    const isSize = patch.width_mm !== undefined || patch.height_mm !== undefined;
    if ('cutAround' in patch && manual) {
      studio.updateElement(selected.id, patch);
      if (patch.cutAround !== undefined) void pagesChanged().then(() => settle(selected.id));
      return;
    }
    if ((isSize || 'cutAround' in patch) && !manual && mode === 'free') {
      const { id } = selected;
      studio.updateElement(id, patch);
      void work('pack', async () => {
        await pagesChanged();
        warnShrunk((await pack([], packing, id)).shrunk);
      });
      return;
    }
    // Grow and shrink around the middle, so that a picture does not wander off.
    const middle = isSize ? {
      x_mm: selected.x_mm + (selected.width_mm - (patch.width_mm ?? selected.width_mm)) / 2,
      y_mm: selected.y_mm + (selected.height_mm - (patch.height_mm ?? selected.height_mm)) / 2,
    } : {};
    void settle(selected.id, { ...middle, ...patch }, undefined, patch.lockAspect === undefined);
  };

  /** An outline for the pictures picked on the left. It takes paper too: pack again, or make room by hand. */
  const changeCutting = (cutAround: number | undefined) => {
    const ids = picked.map((image) => image.id);
    const changed = placed.filter(({ image }) => ids.includes(image.id));
    if (changed.length) announce(cutAround === undefined ? 'Cutting outline removed' : 'Cutting outline added');
    studio.setCutting(ids, doc.group, cutAround);
    if (!changed.length || (manual && cutAround === undefined)) return;
    void work('pack', async () => {
      await pagesChanged();
      if (!manual) {
        warnShrunk((await pack([])).shrunk);
        return;
      }
      for (const { el } of changed) {
        await settle(el.id);
        await pagesChanged();
      }
      studio.select(null);
    });
  };

  const duplicate = async (id: string) => {
    const el = pages.flatMap((p) => p.elements).find((e) => e.id === id);
    if (!el) return;
    const copy = { ...el, id: crypto.randomUUID() };
    if (!manual && mode === 'free') return work('pack', async () => { await pack([copy], packing, copy.id); });
    return work('place', async () => {
      const result = await addToPages(pages, [copy], images, packing.gap, margin);
      studio.setPages(doc.group, result.pages, { select: copy.id });
    });
  };

  const dropOn = async (target: PrintDocument, imageId: string, x: number, y: number) => {
    const image = images.find((item) => item.id === imageId);
    if (!image) return;
    const el = newElement(image);
    const zIndex = Math.max(0, ...target.elements.map((other) => other.zIndex)) + 1;
    const dropped = { ...el, zIndex, x_mm: x - el.width_mm / 2, y_mm: y - el.height_mm / 2 };
    studio.setPages(doc.group, pages.map((p) => (p.id === target.id ? { ...p, elements: [...p.elements, dropped] } : p)), { select: el.id });
    setPicked([]);
    await pagesChanged();
    await settle(el.id);
  };

  const shrink = () => work('shrink', async () => {
    const result = await shrinkToPage(pages, images, { gap: packing.gap, turn: packing.turn, margin, budgetMs: 1000 });
    if (!result) {
      toast.error('There are too many pictures for one page');
      return;
    }
    announce(`All ${placed.length} pictures on one page, at ${Math.round(result.scale * 100)}% of their size`);
    studio.setPages(doc.group, [result.page], { cut: true });
  });

  const passportTotal = picked.reduce((sum, image) => sum + countOf(studio.passport, image.id), 0);

  /** Rows of photos over as many pages as it takes. Every photo asked for ends up on one. */
  const makePassport = (passport = studio.passport) => {
    const people = picked.flatMap((image) => Array.from({ length: countOf(passport, image.id) }, () => image));
    const first = gridFor(passport, page);
    const more = pageLike(doc);
    const exact = { ...passport, width_mm: first.width, height_mm: first.height };
    // Later pages may be narrower than this one: no more in a row than fit at the same size.
    const next = gridFor({ ...exact, perRow: Math.max(1, Math.min(passport.perRow, gridFor(exact, effectivePageSize(more)).exactPerRow)) }, effectivePageSize(more));
    const following = next.width > first.width - 0.05 ? next.slots.length : 0;
    if (!first.slots.length || pagesNeeded(first.slots.length, following, people.length) === Infinity) {
      toast.error('This photo size does not fit the paper. Choose a smaller size or larger paper.');
      return;
    }
    const made: PrintDocument[] = [];
    for (let at = 0; at < people.length;) {
      const { slots } = made.length ? next : first;
      const here = people.slice(at, at + slots.length);
      at += here.length;
      made.push({
        ...(made.length ? pageLike(doc) : { ...doc, elements: [] }),
        elements: here.map((image, i) => ({
          id: crypto.randomUUID(), sourceImageId: image.id, x_mm: slots[i].x, y_mm: slots[i].y, width_mm: first.width, height_mm: first.height,
          rotation_deg: 0, lockAspect: true, cover: true, border: passport.border, zIndex: i + 1,
        })),
      });
    }
    announce(`${people.length} photos on ${pagesText(made.length)}`);
    studio.setPages(doc.group, made, { cut: true });
  };

  const startPassport = () => {
    const fits = gridFor(studio.passport, page).slots.length;
    const later = gridFor(studio.passport, effectivePageSize(pageLike(doc))).slots.length;
    if (passportTotal <= fits || !fits) makePassport();
    else setAskPages({ total: passportTotal, pages: pagesNeeded(fits, later, passportTotal) });
  };
  const onePage = askPages && fitOnePage(studio.passport, page, askPages.total);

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

  /** Until the new versions of these pictures have arrived. Gives up soon, as some may not have changed at all. */
  const changesSeen = async (before: ImageItem[]) => {
    const isOld = () => latest.current.images.some((image) => before.includes(image));
    for (let tries = 0; tries < 20 && isOld(); tries++) await new Promise((resolve) => { setTimeout(resolve, 25); });
  };

  /** A picture that changed its outline can be packed tighter. */
  const repack = async (changed: ImageItem[]) => {
    await changesSeen(changed);
    const now = latest.current;
    if (mode !== 'free' || now.pages.some((p) => p.manual)) return;
    if (now.pages.some((p) => p.elements.some((el) => changed.some((image) => image.id === el.sourceImageId)))) await work('pack', async () => { await pack([], packing, latest.current.selectedId); });
  };

  /** Changing the background undoes quality and colour, which come after it: do those again. */
  const improveAgain = async (before: ImageItem[]) => {
    await changesSeen(before);
    const again = before.filter((image) => image.enhanced)
      .flatMap((image) => latest.current.images.find((now) => now.id === image.id && !now.enhanced) ?? []);
    if (again.length) await enhance(again, (image) => settingsOf(before.find((old) => old.id === image.id)!));
  };

  const actions: PictureActions = {
    working: removal.progress ? {
      label: removal.progress.stage === 'download' ? 'Getting the model, once' : 'Cutting out',
      share: (removal.progress.done + (removal.progress.stage === 'download' ? 0 : removal.progress.share)) / removal.progress.total,
    } : progress && { label: 'Improving', share: progress.done / progress.total },
    onQuality: (list, quality) => void enhance(list, (image) => ({ ...settingsOf(image), quality })),
    onAutoColor: (list, on) => void enhance(list, (image) => ({ ...settingsOf(image), ...(on ? AUTO_COLOR : NO_COLOR) })),
    onAdjust: setAdjusting,
    onRemoveBackground: (list) => void (async () => {
      const left = list.filter((image) => !image.cutout);
      // An ID photo keeps its frame, on white. Anything else is trimmed to its subject.
      await removal.run(left.map((image) => image.id), 'auto', mode === 'passport' ? '#ffffff' : null);
      await improveAgain(left);
      await repack(left);
    })(),
    onBackdrop: (list, backdrop) => void (async () => {
      try {
        for (const image of list) {
          if (!image.cutout || image.cutout.backdrop === backdrop) continue;
          const { matte } = await blobToMatte(image.cutout.matte);
          store.setCutout(image.id, await buildCutout(croppedAsset(image), matte, image.cutout.method, backdrop));
        }
      } catch (err) {
        console.error('Could not change the background', err);
        toast.error('The background could not be changed');
      }
      await improveAgain(list);
      await repack(list);
    })(),
    onRestoreBackground: (list) => void (async () => {
      for (const image of list) store.setCutout(image.id, null);
      await improveAgain(list);
      await repack(list);
    })(),
    onFixEdges: (image) => onFixEdges(image.id),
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

  const enhanceImageItem = adjusting.length ? images.find((image) => image.id === adjusting[0].id) : undefined;
  const layouts = studio.documents.filter((d, i, all) => d.mode === mode && all.findIndex((other) => other.group === d.group) === i);

  return (
    <main className="print" data-picking={picked.length > 0 || undefined}>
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

      <aside className="inspector" aria-label="Print settings">
        <div className="inspector-scroll">
          {mode === 'passport' ? (
            <PassportPanel images={picked} settings={studio.passport} page={page} onChange={studio.setPassport} onMake={startPassport} />
          ) : picked.length > 0 ? (
            <PickPanel images={picked} sizes={studio.sizes} unit={displayUnit} busy={busy !== null} onSizes={studio.setSizes} onPlace={() => void placePicked()} />
          ) : !placed.length && <p className="hint print-start">Select pictures, set their size here, and put them on the page.</p>}
          {picked.length > 0 && (
            <section className="panel">
              <PictureTools images={picked} actions={actions} />
              {mode === 'free' && (
                <CutOutlineField value={picked.every((image) => cutOf(image) !== undefined) ? cutOf(picked[0]) : undefined} disabled={busy !== null} onChange={changeCutting} />
              )}
            </section>
          )}
          {mode === 'free' && placed.length > 0 && !picked.length && (
            <SavePaperPanel
              pictures={placed.length} pages={pages.length} pieces={pieces.length} settings={packing} manual={manual} busy={busy}
              onChange={studio.setPacking} onPack={() => void packAll()} onShrink={() => void shrink()}
            />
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
            <div className="pages" data-many={pages.length > 1 || undefined}>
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
                    onUpdate={studio.updateElement} onDelete={studio.deleteElement}
                    onSettle={(id, over) => void settle(id, over ? { x_mm: over.x_mm, y_mm: over.y_mm } : {}, over?.pageId)}
                    onPlacing={setPlacing} onDropImage={(id, x, y) => void dropOn(p, id, x, y)}
                  />
                </figure>
              ))}
              {mode === 'free' && placed.length > 0 && (
                <button type="button" className="chip-btn pages-add" onClick={() => void addPage()}><Plus size={14} /> Add a page</button>
              )}
            </div>
          )}
        </div>
        {selected && selectedImage && !placing && (
          <PictureCard
            key={selected.id} element={selected} image={selectedImage} unit={displayUnit} actions={actions}
            dpi={printDpi(currentAsset(selectedImage), selected.width_mm, selected.height_mm)}
            onChange={changeSelected} onDelete={() => studio.deleteElement(selected.id)} onDuplicate={() => void duplicate(selected.id)}
            onRestack={(direction) => studio.restack(selected.id, direction)} onClose={() => studio.select(null)}
          />
        )}
        {busy && <p className="stage-status" role="status"><Loader2 size={16} className="spin" /> {busy === 'shrink' ? 'Finding the largest size that fits' : 'Finding the tightest fit'}</p>}
      </section>

      {enhanceImageItem && (
        <EnhanceDialog
          key={enhanceImageItem.id} image={enhanceImageItem} others={adjusting.length - 1}
          progress={progress && progress.done / progress.total}
          onApply={(settings, toAll) => {
            void enhance(toAll ? images.filter((image) => adjusting.some((item) => item.id === image.id)) : [enhanceImageItem], (image) => ({ ...settings, quality: settingsOf(image).quality })).then(() => setAdjusting([]));
          }}
          onRemove={() => { onEnhanced(enhanceImageItem.id, null); setAdjusting([]); }}
          onClose={() => setAdjusting([])}
        />
      )}

      {askPages && (
        <Dialog
          title={`${askPages.total} photos do not fit on this page`} onClose={() => setAskPages(null)}
          footer={(
            <>
              {onePage && (
                <button
                  type="button" className="btn"
                  onClick={() => { studio.setPassport({ perRow: onePage.perRow }); makePassport({ ...studio.passport, perRow: onePage.perRow }); setAskPages(null); }}
                >Make them smaller, 1 page</button>
              )}
              <button type="button" className="btn btn--primary" onClick={() => { makePassport(); setAskPages(null); }}>Keep the size, {pagesText(askPages.pages)}</button>
            </>
          )}
        >
          <p>
            {onePage
              ? `On one page each photo would be ${Number(onePage.grid.width.toFixed(1))} × ${Number(onePage.grid.height.toFixed(1))} mm, ${onePage.perRow} in a row.`
              : 'They would get too small on one page.'}
          </p>
        </Dialog>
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
