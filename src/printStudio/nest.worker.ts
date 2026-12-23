/// <reference lib="webworker" />
import { nest } from './nest.ts';
import type { NestItem, NestOptions, NestSheet } from './nest.ts';

export interface NestRequest { items: NestItem[]; sheets: NestSheet[]; blank: NestSheet; options: NestOptions }

self.onmessage = ({ data }: MessageEvent<NestRequest>) => {
  self.postMessage(nest(data.items, data.sheets, data.blank, data.options));
};
