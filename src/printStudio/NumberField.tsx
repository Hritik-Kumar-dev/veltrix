import { useState } from 'react';

interface Props {
  label: string;
  value: number;
  onChange: (value: number) => void;
  min?: number;
  step?: number;
}

/** A number input that keeps what is being typed until it is confirmed, and follows outside changes. */
export function NumberField({ label, value, onChange, min, step = 1 }: Props) {
  const [draft, setDraft] = useState<string | null>(null);
  const shown = String(Number(value.toFixed(2)));

  const commit = () => {
    if (draft === null) return;
    const n = Number(draft);
    setDraft(null);
    if (draft.trim() && Number.isFinite(n)) onChange(Math.max(min ?? -Infinity, n));
  };

  return (
    <label className="field"><span>{label}</span>
      <input
        type="number" min={min} step={step} value={draft ?? shown}
        onChange={(e) => setDraft(e.target.value)} onBlur={commit}
        onKeyDown={(e) => { if (e.key === 'Enter') commit(); }}
      />
    </label>
  );
}
