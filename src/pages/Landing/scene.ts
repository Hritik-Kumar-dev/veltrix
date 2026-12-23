/** The drawn admission form of the landing page, and the people on its photos. */

export const FORM = { width: 1000, height: 1300 };
/** Where the photo is glued on: a little crooked, as they are. */
export const GLUED = { x: 676, y: 196, scale: 0.68, angle: 4 };

export const A4 = { width: 210, height: 297 };

export interface Sitter {
  backdrop: string;
  skin: string;
  hair: string;
  shirt: string;
  style: 'short' | 'plaits' | 'bob' | 'curly';
}

export const SITTERS: Sitter[] = [
  { backdrop: '#8fb8d8', skin: '#b97c56', hair: '#1f1816', shirt: '#f3f1ea', style: 'plaits' },
  { backdrop: '#e9e6df', skin: '#8a5638', hair: '#17120f', shirt: '#35507a', style: 'short' },
  { backdrop: '#5f8fb8', skin: '#dda980', hair: '#3a241a', shirt: '#7c2f38', style: 'bob' },
  { backdrop: '#c9d7dc', skin: '#6d4129', hair: '#120e0c', shirt: '#e4ddcb', style: 'curly' },
  { backdrop: '#7fa9c9', skin: '#c98f68', hair: '#241a15', shirt: '#2f4a3f', style: 'short' },
];
