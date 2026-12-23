import { useState } from 'react';

const TYPE = 'application/x-veltrix-item';

/** Drag-and-drop reordering. The list changes only on drop, so a cancelled drag leaves it alone. */
export function useReorder(onMove: (id: string, to: number) => void) {
  const [dragging, setDragging] = useState<string | null>(null);
  const [over, setOver] = useState<number | null>(null);

  const end = () => {
    setDragging(null);
    setOver(null);
  };

  const itemProps = (id: string, index: number) => ({
    draggable: true,
    'data-dragging': dragging === id || undefined,
    'data-over': (dragging !== null && dragging !== id && over === index) || undefined,
    onDragStart: (e: React.DragEvent) => {
      e.dataTransfer.effectAllowed = 'move';
      e.dataTransfer.setData(TYPE, id);
      setDragging(id);
    },
    onDragOver: (e: React.DragEvent) => {
      if (!e.dataTransfer.types.includes(TYPE)) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = 'move';
      setOver(index);
    },
    onDrop: (e: React.DragEvent) => {
      const moved = e.dataTransfer.getData(TYPE);
      if (!moved) return;
      e.preventDefault();
      onMove(moved, index);
      end();
    },
    onDragEnd: end,
  });

  return { itemProps };
}
