import { useState } from 'react';

interface InputProps {
  value: number;
  onChange: (value: number) => void;
  min?: number;
  max?: number;
  step?: number;
  /** Whole numbers only. */
  whole?: boolean;
  /** Apply every usable number while typing, not only on Enter or when leaving the field. */
  live?: boolean;
  'aria-label'?: string;
}

/**
 * A number input that never rewrites what is being typed. The limits apply once typing is over, so
 * the field can be cleared, and "-" or "1" can be on the way to "-5" or "12".
 */
export function NumberInput({ value, onChange, min = -Infinity, max = Infinity, step = 1, whole, live, ...rest }: InputProps) {
  const [draft, setDraft] = useState<string | null>(null);

  /** The number typed so far, or null while it is not one yet. */
  const read = (raw: string): number | null => {
    const n = whole ? Math.round(Number(raw)) : Number(raw);
    return raw.trim() && Number.isFinite(n) ? n : null;
  };

  const commit = () => {
    if (draft === null) return;
    const n = read(draft);
    setDraft(null);
    if (n !== null) onChange(Math.min(max, Math.max(min, n)));
  };

  return (
    <input
      type="number" step={step} min={Number.isFinite(min) ? min : undefined} max={Number.isFinite(max) ? max : undefined}
      value={draft ?? String(Number(value.toFixed(2)))}
      onFocus={(e) => e.target.select()}
      onChange={(e) => {
        setDraft(e.target.value);
        const n = read(e.target.value);
        if (live && n !== null && n >= min && n <= max) onChange(n);
      }}
      onBlur={commit} onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }}
      {...rest}
    />
  );
}

export function NumberField({ label, ...input }: { label: string } & Omit<InputProps, 'aria-label'>) {
  return <label className="field"><span>{label}</span><NumberInput {...input} /></label>;
}
