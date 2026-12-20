import { commit, newHistory, redo, undo, canRedo, canUndo, type History } from "@sonora/core/composition/history";
import { emptyComposition, type Composition, type PosMap, type ViewState } from "@sonora/core/composition/types";
import { clampView } from "@sonora/core/composition/ops";
import type { Clip } from "@sonora/core/composition/ops";
import { createStore } from "../util/store";
import { settings, settingsStore, type SettingsState } from "./settings";

/**
 * The arrangement of a song: the saved composition, or one built from the older "moved words" list so
 * arrangements made by an earlier version keep working.
 */
export function compositionFor(st: Pick<SettingsState, "compositions" | "manualNodes">, trackId: string): Composition {
  const saved = st.compositions[trackId];
  if (saved) return saved;
  const old = st.manualNodes[trackId];
  const c = emptyComposition("This song");
  if (old) for (const [id, p] of Object.entries(old)) c.nodes[id] = { x: p.x, y: p.y, scale: 1, rotation: 0, locked: false, hidden: false };
  return c;
}

export interface EditorState {
  trackId: string;
  history: History<Composition>;
  selection: string[];
  /** Tapping adds to the selection instead of replacing it. */
  multi: boolean;
  clip: Clip | undefined;
  /** First end of a connection being drawn. */
  linkFrom: string | undefined;
}

export const editorStore = createStore<EditorState>({ trackId: "", history: newHistory(emptyComposition()), selection: [], multi: false, clip: undefined, linkFrom: undefined });

/**
 * What the renderer is showing right now, so toolbar actions know where words are.
 * Updated by the renderer; read by the editor. Positions are normalized to the safe area.
 */
export const sceneBridge: { pos: PosMap; texts: Record<string, string>; sceneIndex: number; hiddenCount: number } = { pos: {}, texts: {}, sceneIndex: 0, hiddenCount: 0 };

export const editor = {
  begin(trackId: string) {
    const c = compositionFor(settingsStore.get(), trackId);
    editorStore.set({ trackId, history: newHistory(c), selection: [], linkFrom: undefined });
  },
  current(): Composition {
    return editorStore.get().history.present;
  },
  /** Apply an edit as one undo step and save it. */
  apply(next: Composition) {
    const s = editorStore.get();
    if (!s.trackId) return;
    const h = commit(s.history, next);
    if (h === s.history) return;
    editorStore.set({ history: h });
    settings.setComposition(s.trackId, h.present);
  },
  /**
   * Change the camera. Moving the camera is not an undo step, and undo/redo never move it, so
   * undoing a word's move does not also jump the view.
   */
  setView(view: ViewState) {
    const s = editorStore.get();
    if (!s.trackId) return;
    const present = { ...s.history.present, view: clampView(view) };
    editorStore.set({ history: { ...s.history, present } });
    settings.setComposition(s.trackId, present);
  },
  undo() {
    const s = editorStore.get();
    const h = undo(s.history);
    if (h === s.history) return;
    const present = { ...h.present, view: s.history.present.view };
    editorStore.set({ history: { ...h, present }, selection: [] });
    settings.setComposition(s.trackId, present);
  },
  redo() {
    const s = editorStore.get();
    const h = redo(s.history);
    if (h === s.history) return;
    const present = { ...h.present, view: s.history.present.view };
    editorStore.set({ history: { ...h, present }, selection: [] });
    settings.setComposition(s.trackId, present);
  },
  canUndo: () => canUndo(editorStore.get().history),
  canRedo: () => canRedo(editorStore.get().history),
  select(ids: string[]) {
    editorStore.set({ selection: ids });
  },
  toggle(id: string) {
    const sel = editorStore.get().selection;
    editorStore.set({ selection: sel.includes(id) ? sel.filter((x) => x !== id) : [...sel, id] });
  },
  setMulti(multi: boolean) {
    editorStore.set({ multi });
  },
  setClip(clip: Clip | undefined) {
    editorStore.set({ clip });
  },
  setLinkFrom(id: string | undefined) {
    editorStore.set({ linkFrom: id });
  },
};
