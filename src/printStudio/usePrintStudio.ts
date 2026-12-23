import { useEffect, useMemo, useState } from 'react';
import { loadSettings, saveSettings } from '../core/storage';
import { getCell, unpackGrid } from './bitGrid';
import { MIN_STRIP, PAGE_MARGIN_MM, blankStrip } from './layout';
import type { DisplayUnit, PackSettings, PaperPiece, PassportSettings, PrintDocument, PrintElement, PrintMode, PrintSize } from './types';
import { createDocument, effectivePageSize } from './units';

const STORAGE_KEY = 'narayan_print_studio';

interface Saved {
  /** Every page. Pages of one layout stand next to each other. */
  documents: PrintDocument[];
  mode: PrintMode;
  /** The page last worked on, for each mode. */
  active: Record<PrintMode, string | null>;
  displayUnit: DisplayUnit;
  /** By image id. */
  sizes: Record<string, PrintSize>;
  /** Blank paper kept for later. */
  pieces: PaperPiece[];
  /** Numbers are never used twice, as they are written on real paper. */
  nextPiece: number;
  passport: PassportSettings;
  packing: PackSettings;
  /** Pictures that get a cutting outline, by image id, with the white border inside it in mm. */
  cutting: Record<string, number>;
}

interface State extends Saved {
  selectedId: string | null;
}

const EMPTY: Saved = {
  documents: [], mode: 'free', active: { free: null, passport: null }, displayUnit: 'mm', sizes: {}, pieces: [], nextPiece: 1,
  passport: { width_mm: 35, height_mm: 45, perRow: 6, gap: 1, border: true, copies: 6, counts: {} },
  packing: { gap: 1, margin: PAGE_MARGIN_MM, turn: true, usePieces: false },
  cutting: {},
};

/** Pages as earlier versions saved them. */
type OldDocument = Omit<PrintDocument, 'elements'> & { used?: string; elements: (PrintElement & { batch?: string })[] };

function upgrade(saved: Saved): Saved {
  const pieces = [...saved.pieces];
  let { nextPiece } = saved;
  const groups = new Map<string, string>();
  const documents = (saved.documents as OldDocument[]).flatMap(({ used, ...old }): PrintDocument[] => {
    if (old.group) return [old];
    const batch = old.elements.find((el) => el.batch)?.batch;
    const group = (batch && groups.get(batch)) || old.id;
    if (batch) groups.set(batch, group);
    if (used) {
      // Part-printed sheets were kept whole. Only the blank strip below the printing is worth keeping.
      const grid = unpackGrid(used);
      let last = grid.height;
      while (last > 0 && !Array.from({ length: grid.width }, (_, x) => getCell(grid, x, last - 1)).some(Boolean)) last--;
      const { width_mm, height_mm } = effectivePageSize(old);
      if (height_mm - last >= MIN_STRIP) {
        pieces.push({ number: nextPiece++, width_mm, height_mm: height_mm - last, savedAt: new Date().toISOString() });
      }
      if (!old.elements.length) return [];
    }
    return [{ ...old, group, mode: 'free' }];
  });
  // Pages of one layout stand together.
  const order = [...new Set(documents.map((doc) => doc.group))];
  return { ...saved, pieces, nextPiece, documents: order.flatMap((group) => documents.filter((doc) => doc.group === group)) };
}

/** Make sure there is a page to work on in the current mode. */
function withPage(state: State): State {
  const { mode } = state;
  if (state.documents.some((doc) => doc.id === state.active[mode] && doc.mode === mode)) return state;
  const doc = state.documents.find((d) => d.mode === mode);
  if (doc) return { ...state, active: { ...state.active, [mode]: doc.id } };
  const made = createDocument(mode === 'free' ? 'Layout 1' : 'Passport 1', mode);
  return { ...state, documents: [...state.documents, made], active: { ...state.active, [mode]: made.id } };
}

const loadState = (): State => withPage({ ...upgrade(loadSettings<Saved>(STORAGE_KEY, EMPTY)), selectedId: null });

const topOf = (doc: PrintDocument) => Math.max(0, ...doc.elements.map((el) => el.zIndex));
type ElementPatch = Partial<Omit<PrintElement, 'id'>>;
export type Snapshot = Pick<Saved, 'documents' | 'active' | 'pieces'>;

/** Give pages a number for their blank rest, where there is a rest and no number still to be used. */
export function numberStrips(pages: PrintDocument[], next: number, isPage: (doc: PrintDocument) => boolean): { documents: PrintDocument[]; nextPiece: number } {
  let nextPiece = next;
  const documents = pages.map((doc) => {
    if (!isPage(doc) || (doc.cut && !doc.cut.saved) || !blankStrip(effectivePageSize(doc).height_mm, doc.elements)) return doc;
    return { ...doc, cut: { piece: nextPiece++ } };
  });
  return { documents, nextPiece };
}

const numbered = (state: State, isPage: (doc: PrintDocument) => boolean): State =>
  ({ ...state, ...numberStrips(state.documents, state.nextPiece, isPage) });

export function usePrintStudio() {
  const [state, setState] = useState<State>(loadState);
  const { documents, mode, active, displayUnit, selectedId, sizes, pieces, nextPiece, passport, packing, cutting } = state;

  useEffect(
    () => saveSettings(STORAGE_KEY, { documents, mode, active, displayUnit, sizes, pieces, nextPiece, passport, packing, cutting } satisfies Saved),
    [documents, mode, active, displayUnit, sizes, pieces, nextPiece, passport, packing, cutting],
  );

  const actions = useMemo(() => {
    const edit = (change: (now: State) => State) => setState((now) => withPage(change(now)));
    const editDocs = (isPage: (doc: PrintDocument, now: State) => boolean, change: (doc: PrintDocument) => PrintDocument) =>
      edit((now) => ({ ...now, documents: now.documents.map((doc) => (isPage(doc, now) ? change(doc) : doc)) }));
    const holds = (id: string) => (doc: PrintDocument) => doc.elements.some((el) => el.id === id);
    const isActive = (doc: PrintDocument, now: State) => doc.id === now.active[now.mode];
    const activate = (now: State, id: string | null): State => ({ ...now, active: { ...now.active, [now.mode]: id }, selectedId: null });

    return {
      setMode: (next: PrintMode) => edit((now) => ({ ...now, mode: next, selectedId: null })),
      newLayout: () => edit((now) => {
        const word = now.mode === 'free' ? 'Layout' : 'Passport';
        let n = 1;
        while (now.documents.some((doc) => doc.name === `${word} ${n}`)) n++;
        const doc = createDocument(`${word} ${n}`, now.mode);
        return activate({ ...now, documents: [...now.documents, doc] }, doc.id);
      }),
      openPage: (id: string) => edit((now) => (now.active[now.mode] === id ? now : activate(now, id))),
      deleteLayout: (group: string) => edit((now) => activate({ ...now, documents: now.documents.filter((doc) => doc.group !== group) }, null)),
      deletePage: (id: string) => edit((now) => {
        const page = now.documents.find((doc) => doc.id === id);
        const rest = now.documents.filter((doc) => doc.id !== id);
        return activate({ ...now, documents: rest }, rest.find((doc) => doc.group === page?.group)?.id ?? null);
      }),
      /** Swap the pages of a layout for others, and number what can be cut off them. */
      setPages: (group: string, pages: PrintDocument[], { cut = false, select = null }: { cut?: boolean; select?: string | null } = {}) => edit((now) => {
        const at = now.documents.findIndex((doc) => doc.group === group);
        const rest = now.documents.filter((doc) => doc.group !== group);
        rest.splice(at < 0 ? rest.length : at, 0, ...pages);
        const open = pages.find((doc) => doc.id === now.active[now.mode]) ?? pages[0];
        const next = { ...activate({ ...now, documents: rest }, (select && pages.find(holds(select))?.id) || open?.id), selectedId: select };
        if (!cut) return next;
        // Open the page with the cutting line: that is where the next step is.
        const marked = numbered(next, (doc) => doc.group === group);
        const strip = marked.documents.find((doc) => doc.group === group && doc.cut && blankStrip(effectivePageSize(doc).height_mm, doc.elements));
        return strip && !select ? activate(marked, strip.id) : marked;
      }),
      restore: (before: Snapshot) => edit((now) => ({ ...now, ...before, selectedId: null })),
      updatePage: (patch: Partial<Pick<PrintDocument, 'page' | 'portrait' | 'piece' | 'cut'>>) => editDocs(isActive, (doc) => ({ ...doc, ...patch })),
      updateLayout: (group: string, patch: Partial<Pick<PrintDocument, 'name' | 'exportSettings' | 'page' | 'portrait' | 'manual'>>) =>
        editDocs((doc) => doc.group === group, (doc) => ({ ...doc, ...patch })),
      numberPages: (ids: string[]) => edit((now) => numbered(now, (doc) => ids.includes(doc.id))),
      /** The page was printed: its paper is used up, and the strip cut off it becomes a new piece. */
      savePiece: (docId: string) => edit((now) => {
        const doc = now.documents.find((d) => d.id === docId);
        if (!doc) return now;
        const { width_mm, height_mm } = effectivePageSize(doc);
        const strip = doc.cut && !doc.cut.saved ? blankStrip(height_mm, doc.elements) : null;
        const left = now.pieces.filter((piece) => piece.number !== doc.piece);
        return {
          ...now,
          pieces: strip ? [...left, { number: doc.cut!.piece, width_mm, height_mm: Math.floor(strip.height), savedAt: new Date().toISOString() }] : left,
          documents: now.documents.map((d) => (d.id === docId && strip ? { ...d, cut: { ...d.cut!, saved: true } } : d)),
        };
      }),
      deletePiece: (number: number) => edit((now) => ({ ...now, pieces: now.pieces.filter((piece) => piece.number !== number) })),

      setUnit: (unit: DisplayUnit) => edit((now) => ({ ...now, displayUnit: unit })),
      setSizes: (patch: Record<string, PrintSize>) => edit((now) => ({ ...now, sizes: { ...now.sizes, ...patch } })),
      setPassport: (patch: Partial<PassportSettings>) => edit((now) => ({ ...now, passport: { ...now.passport, ...patch } })),
      setPacking: (patch: Partial<PackSettings>) => edit((now) => ({ ...now, packing: { ...now.packing, ...patch } })),
      /** Give all copies of these pictures a cutting outline, now and when placed later, or take it away. */
      setCutting: (imageIds: string[], group: string, cutAround: number | undefined) => edit((now) => {
        const others = Object.entries(now.cutting).filter(([id]) => !imageIds.includes(id));
        return {
          ...now, cutting: Object.fromEntries(cutAround === undefined ? others : [...others, ...imageIds.map((id) => [id, cutAround] as const)]),
          documents: now.documents.map((doc) => (doc.group === group
            ? { ...doc, elements: doc.elements.map((el) => (imageIds.includes(el.sourceImageId) ? { ...el, cutAround } : el)) } : doc)),
        };
      }),
      select: (id: string | null) => edit((now) => {
        const page = id && now.documents.find(holds(id));
        return { ...now, active: page ? { ...now.active, [now.mode]: page.id } : now.active, selectedId: id };
      }),

      updateElement: (id: string, patch: ElementPatch) => editDocs(holds(id), (doc) => (
        { ...doc, elements: doc.elements.map((el) => (el.id === id ? { ...el, ...patch } : el)) })),
      /** Carry a picture over to another page. On the same page it only changes. */
      moveToPage: (id: string, pageId: string, patch: ElementPatch) => edit((now) => {
        const el = now.documents.find(holds(id))?.elements.find((e) => e.id === id);
        if (!el) return now;
        return activateKeeping(now, pageId, id, now.documents.map((doc) => {
          const elements = doc.elements.filter((e) => e.id !== id);
          return doc.id === pageId ? { ...doc, elements: [...elements, { ...el, ...patch, zIndex: topOf(doc) + 1 }] } : { ...doc, elements };
        }));
      }),
      deleteElement: (id: string) => edit((now) => ({
        ...now, selectedId: null,
        documents: now.documents.map((doc) => (holds(id)(doc) ? { ...doc, elements: doc.elements.filter((el) => el.id !== id) } : doc)),
      })),
      duplicateElement: (id: string) => {
        const copyId = crypto.randomUUID();
        edit((now) => ({
          ...now, selectedId: copyId,
          documents: now.documents.map((doc) => {
            const el = doc.elements.find((e) => e.id === id);
            if (!el) return doc;
            return { ...doc, elements: [...doc.elements, { ...el, id: copyId, x_mm: el.x_mm + 5, y_mm: el.y_mm + 5, zIndex: topOf(doc) + 1 }] };
          }),
        }));
      },
      /** Swap places with the next element up (+1) or down (-1). */
      restack: (id: string, direction: 1 | -1) => editDocs(holds(id), (doc) => {
        const order = [...doc.elements].sort((a, b) => a.zIndex - b.zIndex);
        const at = order.findIndex((el) => el.id === id);
        const other = order[at + direction];
        if (at < 0 || !other) return doc;
        [order[at], order[at + direction]] = [other, order[at]];
        const rank = new Map(order.map((el, i) => [el.id, i + 1]));
        return { ...doc, elements: doc.elements.map((el) => ({ ...el, zIndex: rank.get(el.id) ?? el.zIndex })) };
      }),
    };
  }, []);

  const doc = documents.find((d) => d.id === active[mode])!;
  const pages = documents.filter((d) => d.group === doc.group);
  return {
    documents, active, pages, doc, mode, displayUnit, sizes, pieces, nextPiece, passport, packing, cutting, ...actions,
    selected: pages.flatMap((page) => page.elements).find((el) => el.id === selectedId) ?? null,
  };
}

const activateKeeping = (now: State, pageId: string, selectedId: string, documents: PrintDocument[]): State =>
  ({ ...now, documents, selectedId, active: { ...now.active, [now.mode]: pageId } });
