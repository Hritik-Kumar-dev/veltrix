import { IdPhoto } from './IdPhoto';
import { FORM, GLUED } from './scene';
import type { Sitter } from './scene';

const FIELDS = ['Name of student', 'Date of birth', 'Class', "Mother's name", "Father's name", 'Address', '', 'Phone'];
const INK = [
  'M0 0c8-22 16-22 14-4s-12 12-4 2 16-18 20-6 8 10 14-2 14-10 16 2 10 6 18-6m14 6c6-30 20-34 14-8s6 10 16-2 12-6 14 4 12 2 20-8 10 0 14 6 14-4 22-8',
  'M0 0c4-14 10-18 8-2m18-14c-10 4-12 18 0 14m16-20-8 22m24-18c12-4 8 10-2 18h16m10-20-8 22m26-20c-10 6-10 20 2 18s8-20-2-18m24 2-6 16',
  'M0-14h20L8 4m26-16c14 2 10 18-6 16V-14',
  'M0 0c10-26 18-20 12-4s14-20 18-8-2 14 8 6 8-14 16-8 4 14 14 4m12 2c6-26 22-26 18-4s12-8 16-10 4 14 14 6 12-14 20-6',
  'M0 0c12-28 20-22 10-6s12 10 20-2 14-2 14 4 10 4 18-6m14 6c10-30 18-24 12-6s14 2 20-6 6 12 16 4 10-8 20-6',
  'M0 0c8-20 14-18 10-4s12 4 18-6 10 10 20 2 6-10 16-8 6 12 18 2m16 0c4-22 16-22 14-6s14 0 20-8 10 14 22 4 16-6 24-2 10-4 18-8',
  'M0 0c6-16 12-14 10-2s16-14 20-4 8 6 18-4m14 6c8-24 18-18 12-4s16-8 22-2 12-2 20-8',
  'M0-14 4 4M18-14c12 2 6 10 0 10 12 2 6 12-4 8m26-18c-10 4-12 20 2 16s4-18-2-16m18 0h16L64 4m24-18c-14 8 14 14 0 20s4-24 0-20m20 0c-10 6-8 20 2 16s8-18-2-16m22 0-8 18',
];

/** A paper admission form with a passport photo glued to it. */
export function AdmissionForm({ sitter }: { sitter: Sitter }) {
  return (
    <svg width={FORM.width} height={FORM.height} viewBox={`0 0 ${FORM.width} ${FORM.height}`} aria-hidden="true">
      <rect width={FORM.width} height={FORM.height} fill="#efece4" />
      <g fill="#2a2a2e" fontFamily="Geist Variable, sans-serif">
        <text x={70} y={120} fontSize={46} fontWeight={700}>Admission form</text>
        <text x={70} y={162} fontSize={22} fill="#66656a">Session 2026-27</text>
        <path d="M70 194h540" stroke="#2a2a2e" strokeWidth={3} />
        {FIELDS.map((field, i) => (
          <g key={i} transform={`translate(70 ${272 + i * 74})`}>
            <text fontSize={21} fill="#55545a">{field}</text>
            <path d={`M${field ? 178 : 0} 8H${i < 5 ? 540 : 860}`} stroke="#8b8a8e" strokeWidth={1.5} />
            <path d={INK[i]} transform={`translate(${field ? 200 : 30} -2) scale(1.25)`} fill="none" stroke="#27408b" strokeWidth={2.6} strokeLinecap="round" />
          </g>
        ))}
        <g transform="translate(70 910)" fontSize={18} fill="#66656a">
          <path d="M0 0h860v210H0Zm0 52h860M260 0v210M560 0v210M0 104h860M0 156h860" fill="none" stroke="#8b8a8e" strokeWidth={1.5} />
          <text x={16} y={33}>Previous school</text><text x={276} y={33}>Year</text><text x={576} y={33}>Marks</text>
        </g>
        <text x={70} y={1218} fontSize={19} fill="#66656a">Signature of parent</text>
        <path d="M640 1212h290" stroke="#8b8a8e" strokeWidth={1.5} />
        <path d="M0 0c20-50 34-40 18-8s30-30 34-10 8 10 24-8 6 26 30 4 30-6 60-16" transform="translate(690 1204)" fill="none" stroke="#27408b" strokeWidth={3} strokeLinecap="round" />
      </g>
      <g transform={`translate(${GLUED.x} ${GLUED.y}) rotate(${GLUED.angle}) scale(${GLUED.scale})`}>
        <rect x={5} y={8} width={350} height={450} fill="#000" opacity={0.18} />
        <IdPhoto sitter={sitter} />
      </g>
    </svg>
  );
}
