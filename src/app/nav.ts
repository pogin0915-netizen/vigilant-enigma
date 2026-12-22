import { createStore } from "./store";

export type Tab = "home" | "search" | "library" | "playlists" | "nowplaying" | "lyrics" | "settings";

interface Place {
  tab: Tab;
  query: string;
  playlistId: string | undefined;
}

export const navStore = createStore<Place & { queueOpen: boolean; paletteOpen: boolean; canBack: boolean; canForward: boolean }>({ tab: "home", query: "", playlistId: undefined, queueOpen: false, paletteOpen: false, canBack: false, canForward: false });

// Back and Forward walk through the pages visited in this session.
const trail: Place[] = [{ tab: "home", query: "", playlistId: undefined }];
let at = 0;

const flags = () => ({ canBack: at > 0, canForward: at < trail.length - 1 });

export function go(tab: Tab, extra: { query?: string; playlistId?: string } = {}): void {
  const p: Place = { tab, query: extra.query ?? "", playlistId: extra.playlistId };
  const cur = trail[at];
  if (!cur || cur.tab !== p.tab || cur.query !== p.query || cur.playlistId !== p.playlistId) {
    trail.splice(at + 1);
    trail.push(p);
    at = trail.length - 1;
  }
  navStore.set({ ...p, paletteOpen: false, ...flags() });
}

function step(d: -1 | 1): void {
  const p = trail[at + d];
  if (!p) return;
  at += d;
  navStore.set({ ...p, paletteOpen: false, ...flags() });
}
export const back = (): void => step(-1);
export const forward = (): void => step(1);
export const toggleQueue = (): void => navStore.set((s) => ({ ...s, queueOpen: !s.queueOpen }));
export const togglePalette = (): void => navStore.set((s) => ({ ...s, paletteOpen: !s.paletteOpen }));
