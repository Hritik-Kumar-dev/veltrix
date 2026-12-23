import { useEffect, useMemo, useState } from 'react';
import { loadSettings, saveSettings } from '../core/storage';
import type { DisplayUnit, PrintDocument, PrintElement, PrintSize } from './types';
import { createDocument } from './units';

const STORAGE_KEY = 'narayan_print_studio';

interface Saved {
  documents: PrintDocument[];
  activeDocId: string | null;
  displayUnit: DisplayUnit;
  /** By image id. */
  sizes: Record<string, PrintSize>;
}

interface State extends Saved {
  selectedId: string | null;
}

function loadState(): State {
  const saved = loadSettings<Saved>(STORAGE_KEY, { documents: [], activeDocId: null, displayUnit: 'mm', sizes: {} });
  const documents = saved.documents.length ? saved.documents : [createDocument('Layout 1')];
  const known = documents.some((doc) => doc.id === saved.activeDocId);
  return { ...saved, documents, activeDocId: known ? saved.activeDocId : documents[0].id, selectedId: null };
}

const topOf = (doc: PrintDocument) => Math.max(0, ...doc.elements.map((el) => el.zIndex));

export function usePrintStudio() {
  const [state, setState] = useState<State>(loadState);
  const { documents, activeDocId, displayUnit, selectedId, sizes } = state;

  useEffect(
    () => saveSettings(STORAGE_KEY, { documents, activeDocId, displayUnit, sizes } satisfies Saved),
    [documents, activeDocId, displayUnit, sizes],
  );

  const actions = useMemo(() => {
    const editDoc = (edit: (doc: PrintDocument) => PrintDocument, selected?: string | null) =>
      setState((now) => ({
        ...now,
        documents: now.documents.map((doc) => (doc.id === now.activeDocId ? edit(doc) : doc)),
        selectedId: selected === undefined ? now.selectedId : selected,
      }));

    const editElement = (id: string, patch: Partial<Omit<PrintElement, 'id'>>) =>
      editDoc((doc) => ({ ...doc, elements: doc.elements.map((el) => (el.id === id ? { ...el, ...patch } : el)) }));

    return {
      newDocument: () => setState((now) => {
        const doc = createDocument(`Layout ${now.documents.length + 1}`);
        return { ...now, documents: [...now.documents, doc], activeDocId: doc.id, selectedId: null };
      }),
      openDocument: (id: string) => setState((now) => ({ ...now, activeDocId: id, selectedId: null })),
      deleteDocument: () => setState((now) => {
        const rest = now.documents.filter((doc) => doc.id !== now.activeDocId);
        const next = rest.length ? rest : [createDocument('Layout 1')];
        return { ...now, documents: next, activeDocId: next[0].id, selectedId: null };
      }),
      updateDocument: (patch: Partial<Omit<PrintDocument, 'id' | 'elements'>>) => editDoc((doc) => ({ ...doc, ...patch })),
      setUnit: (unit: DisplayUnit) => setState((now) => ({ ...now, displayUnit: unit })),
      setSizes: (patch: Record<string, PrintSize>) => setState((now) => ({ ...now, sizes: { ...now.sizes, ...patch } })),
      /** Replace pages as a whole, after arranging or printing. */
      setDocuments: (next: PrintDocument[], activeId: string) =>
        setState((now) => ({ ...now, documents: next, activeDocId: activeId, selectedId: null })),
      select: (id: string | null) => setState((now) => ({ ...now, selectedId: id })),

      addElements: (added: Omit<PrintElement, 'id' | 'zIndex'>[]) => {
        const elements = added.map((el) => ({ ...el, id: crypto.randomUUID() }));
        editDoc((doc) => {
          const top = topOf(doc);
          return { ...doc, elements: [...doc.elements, ...elements.map((el, i) => ({ ...el, zIndex: top + 1 + i }))] };
        }, elements.length === 1 ? elements[0].id : null);
      },
      updateElement: editElement,
      deleteElement: (id: string) =>
        editDoc((doc) => ({ ...doc, elements: doc.elements.filter((el) => el.id !== id) }), null),
      clearPage: () => editDoc((doc) => ({ ...doc, elements: [] }), null),
      duplicateElement: (id: string) => {
        const copyId = crypto.randomUUID();
        editDoc((doc) => {
          const el = doc.elements.find((e) => e.id === id);
          if (!el) return doc;
          const copy = { ...el, id: copyId, x_mm: el.x_mm + 5, y_mm: el.y_mm + 5, zIndex: topOf(doc) + 1 };
          return { ...doc, elements: [...doc.elements, copy] };
        }, copyId);
      },
      /** Swap places with the next element up (+1) or down (-1). */
      restack: (id: string, direction: 1 | -1) => editDoc((doc) => {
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

  const doc = documents.find((d) => d.id === activeDocId) ?? documents[0];
  return {
    documents, doc, displayUnit, sizes, ...actions,
    selected: doc.elements.find((el) => el.id === selectedId) ?? null,
  };
}
