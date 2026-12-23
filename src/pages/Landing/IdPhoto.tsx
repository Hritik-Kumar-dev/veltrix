import type { Sitter } from './scene';

const HAIR_BACK = {
  short: 'M98 168C92 82 138 54 176 54s84 28 78 114l-14 26H112Z',
  plaits: 'M96 190C84 88 130 52 175 52s91 36 79 138c10 40 14 90 6 140-8 14-26 12-30-2l-6-120H126l-6 120c-4 14-22 16-30 2-8-50-4-100 6-140Z',
  bob: 'M90 262C74 110 122 48 176 48s102 62 84 214c-20 12-42 8-54-4h-62c-12 12-34 16-54 4Z',
  curly: 'M88 196c-22-14-20-46-4-58-10-30 14-56 36-54 10-28 44-36 62-22 26-12 54 6 58 28 26 4 38 34 24 56 14 20 8 46-12 52l-20 14H108Z',
};
const HAIR_FRONT = {
  short: 'M106 158c-4-60 30-86 70-86 42 0 74 26 68 86-8-22-18-34-28-40-30 6-62 2-80-8-14 10-24 24-30 48Z',
  plaits: 'M104 172c-4-62 32-100 71-100s75 38 71 100c-12-34-36-62-71-92-35 30-59 58-71 92Z',
  bob: 'M102 190c-8-76 30-118 74-118 46 0 80 40 72 118-8-32-20-50-34-60-34-2-66-14-82-28-6 30-18 54-30 88Z',
  curly: 'M106 156c-6-46 26-80 69-80s76 34 70 80c-6-14-12-22-20-26-8 6-20 6-28-2-12 8-28 8-38 0-10 8-24 10-34 2-8 6-14 14-19 26Z',
};

/** A drawn passport photo, 350 × 450. */
export function IdPhoto({ sitter: { backdrop, skin, hair, shirt, style } }: { sitter: Sitter }) {
  return (
    <g>
      <rect width={350} height={450} fill={backdrop} />
      <path d="M0 0h350v450H230C290 330 250 120 0 40Z" fill="#fff" opacity={0.13} />
      <path d={HAIR_BACK[style]} fill={hair} />
      <path d="M142 262h66v66c0 22-66 22-66 0Z" fill={skin} />
      <path d="M142 276c18 20 48 20 66 0v30c-20 18-48 16-66-6Z" fill="#000" opacity={0.2} />
      <path d="M22 450c4-84 46-110 118-134 16 34 54 34 70 0 72 24 114 50 118 134Z" fill={shirt} />
      <path d="M140 316c8 24 20 38 35 46 15-8 27-22 35-46l16 10c-6 30-22 52-51 66-29-14-45-36-51-66Z" fill="#000" opacity={0.13} />
      <path d="M124 324l18-12c6 24 18 38 33 48l-24 26c-14-16-24-36-27-62ZM226 324l-18-12c-6 24-18 38-33 48l24 26c14-16 24-36 27-62Z" fill={shirt} />
      <path d="M175 360l-24 26M175 360l24 26" stroke="#000" strokeOpacity={0.2} strokeWidth={2} fill="none" />
      <path d="M100 182c-12-4-14 32 6 40ZM250 182c12-4 14 32-6 40Z" fill={skin} />
      <path d="M104 160c0-60 32-86 71-86s71 26 71 86c2 66-26 126-71 126s-73-60-71-126Z" fill={skin} />
      <path d="M200 78c30 12 46 38 46 82 2 66-26 126-71 126 38-20 56-70 52-130-2-34-10-60-27-78Z" fill="#000" opacity={0.09} />
      <path d={HAIR_FRONT[style]} fill={hair} />
      <g fill="none" stroke={hair} strokeLinecap="round" strokeWidth={6}>
        <path d="M126 166c10-7 22-7 32-1M192 165c10-6 22-6 32 1" />
      </g>
      <g fill="#fbf8f3">
        <path d="M128 186c8-9 22-9 30 0-8 7-22 7-30 0ZM192 186c8-9 22-9 30 0-8 7-22 7-30 0Z" />
      </g>
      <g fill="#1a1210"><circle cx={143} cy={185} r={6.5} /><circle cx={207} cy={185} r={6.5} /></g>
      <path d="M174 190c-3 14-8 24-6 30 4 5 12 5 16 1" fill="none" stroke="#000" strokeOpacity={0.28} strokeWidth={3.5} strokeLinecap="round" />
      <path d="M150 244c16 8 34 8 50 0-6 15-15 19-25 19s-19-4-25-19Z" fill="#8f3f3a" />
      {style === 'plaits' && <path d="M88 306h30M232 306h30" stroke="#b3323a" strokeWidth={10} strokeLinecap="round" />}
    </g>
  );
}
