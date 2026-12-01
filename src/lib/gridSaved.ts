import { GRID_MAX_LINES, gridKinds, type GridLine } from './grid.ts';
import type { GridManifest } from './gridExport.ts';

/** Comparison video settings (owner decision): sound is none or the cell at one X/Y place of each video. */
export interface GridVideoOptions { enabled: boolean; audio: 'none' | { x: number; y: number } }
/** A saved Grid wizard configuration (`<app data>/grids/<id>.grid.json`) with the record of its last run. */
export interface SavedGrid {
  format: 'deas-grid-config'; version: 1; id: string; name: string;
  lines: GridLine[]; keepGoing: boolean; video: GridVideoOptions; shareSafe: boolean;
  createdAt: string; updatedAt: string;
  /** The last run: every cell with its file (the exported copy when the export succeeded) and signature; `folder` = its export. */
  last?: GridManifest & { folder?: string };
}
export interface SavedGridEntry { id: string; name: string; media?: string | null; cells: number; done: number; updated: number }

export const defaultVideoOptions: GridVideoOptions = { enabled: true, audio: 'none' };
export const gridId = () => `grid-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const str = (v: unknown, max: number) => typeof v === 'string' && v.length <= max;

function line(v: unknown, i: number): GridLine | null {
  if (!isObj(v) || !str(v.values, 20000) || !gridKinds.includes(v.kind as GridLine['kind'])) return null;
  return { id: str(v.id, 40) && v.id ? v.id as string : `line-${i + 1}`, kind: v.kind as GridLine['kind'], values: v.values as string, ...(str(v.find, 2000) ? { find: v.find as string } : {}) };
}
function video(v: unknown): GridVideoOptions {
  if (!isObj(v)) return defaultVideoOptions;
  const a = v.audio;
  const audio = isObj(a) && Number.isInteger(a.x) && Number.isInteger(a.y) && (a.x as number) >= 0 && (a.y as number) >= 0 ? { x: a.x as number, y: a.y as number } : 'none' as const;
  return { enabled: v.enabled !== false, audio };
}
function lastRun(v: unknown): SavedGrid['last'] {
  if (!isObj(v) || v.format !== 'deas-grid' || v.version !== 1 || !Array.isArray(v.cells) || !Array.isArray(v.axes) || !isObj(v.base)) return undefined;
  const cells = v.cells.filter(c => isObj(c) && typeof c.key === 'string' && Array.isArray(c.coords) && Array.isArray(c.labels) && typeof c.state === 'string');
  return { ...(v as unknown as GridManifest & { folder?: string }), cells: cells as unknown as GridManifest['cells'] };
}

/** A saved grid from its text, or null when it is not one this version can read (the native store checked the outer shape). */
export function parseSavedGrid(text: string): SavedGrid | null {
  let v: unknown; try { v = JSON.parse(text); } catch { return null; }
  if (!isObj(v) || v.format !== 'deas-grid-config' || v.version !== 1 || !str(v.id, 80) || !v.id || !str(v.name, 120) || !v.name || !Array.isArray(v.lines) || v.lines.length > GRID_MAX_LINES) return null;
  const lines = v.lines.map(line);
  if (lines.some(l => !l)) return null;
  const last = lastRun(v.last);
  return {
    format: 'deas-grid-config', version: 1, id: v.id as string, name: v.name as string, lines: lines as GridLine[],
    keepGoing: v.keepGoing !== false, video: video(v.video), shareSafe: v.shareSafe === true,
    createdAt: str(v.createdAt, 40) ? v.createdAt as string : '', updatedAt: str(v.updatedAt, 40) ? v.updatedAt as string : '',
    ...(last ? { last } : {}),
  };
}
