/**
 * A Composition is the user's hand-made arrangement for ONE song: where each word sits, how big it is,
 * how it is rotated, which words are locked or grouped, extra connections, and the camera (zoom/pan).
 * Positions are normalized to the safe area of the screen (0..1) and are STAR positions, the same
 * convention the Growth layout uses for pinned words.
 */
export const COMPOSITION_VERSION = 1;

export interface Pos {
  x: number;
  y: number;
}
export type PosMap = Record<string, Pos>;

export interface NodeXform {
  /** Pinned position; undefined means "let the layout decide". Both or neither. */
  x?: number;
  y?: number;
  scale: number;
  /** Degrees, -180..180. */
  rotation: number;
  locked: boolean;
  hidden: boolean;
  groupId?: string;
}

/** A word-like node the user added (duplicate or paste). It has no lyric timing; it belongs to one phrase. */
export interface ExtraNode {
  id: string;
  text: string;
  x: number;
  y: number;
  scale: number;
  rotation: number;
  /** Scene (phrase) index it appears in. */
  scene: number;
  locked: boolean;
  groupId?: string;
}

export interface Link {
  a: string;
  b: string;
}

export interface ViewState {
  zoom: number;
  /** Pan as a fraction of the screen size. */
  panX: number;
  panY: number;
}

export interface GridSettings {
  enabled: boolean;
  snap: boolean;
  /** Grid cell as a fraction of the safe area (0.02..0.25). */
  size: number;
}

export interface Composition {
  version: number;
  name: string;
  nodes: Record<string, NodeXform>;
  extras: Record<string, ExtraNode>;
  /** Connections the user drew. */
  add: Link[];
  /** Automatic connections the user removed. */
  remove: Link[];
  view: ViewState;
  grid: GridSettings;
}

export const DEFAULT_XFORM: NodeXform = { scale: 1, rotation: 0, locked: false, hidden: false };
export const DEFAULT_VIEW: ViewState = { zoom: 1, panX: 0, panY: 0 };
export const DEFAULT_GRID: GridSettings = { enabled: false, snap: false, size: 0.08 };

export const LIMITS = { scaleMin: 0.4, scaleMax: 3, zoomMin: 0.5, zoomMax: 3, posMin: -0.25, posMax: 1.25, maxNodes: 600, maxExtras: 200, maxLinks: 600, maxText: 60 } as const;

export function emptyComposition(name = "My layout"): Composition {
  return { version: COMPOSITION_VERSION, name, nodes: {}, extras: {}, add: [], remove: [], view: { ...DEFAULT_VIEW }, grid: { ...DEFAULT_GRID } };
}
