import { NumberField } from '../components/NumberField';

/** White border in mm that an outline starts with. */
const USUAL_SPACE = 2;

interface Props {
  /** White border in mm between picture and line, or undefined for no line. */
  value: number | undefined;
  disabled?: boolean;
  onChange: (value: number | undefined) => void;
}

/** A line to cut along, for the pictures it is asked for. */
export function CutOutlineField({ value, disabled, onChange }: Props) {
  return (
    <div className="cut-field">
      <label className="check" title="Prints a thin line to cut along. A border of 0 runs right along the picture.">
        <input type="checkbox" checked={value !== undefined} disabled={disabled} onChange={(e) => onChange(e.target.checked ? USUAL_SPACE : undefined)} /> Cutting outline
      </label>
      {value !== undefined && <NumberField label="White border (mm)" value={value} min={0} max={20} step={0.5} onChange={onChange} />}
    </div>
  );
}
