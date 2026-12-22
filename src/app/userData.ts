import { getBridge } from "@/shared/bridge";
import type { Store } from "./store";

type DocName = "playlists" | "favorites" | "history" | "session" | "searches";

export async function readDoc(name: DocName): Promise<unknown> {
  const b = getBridge();
  try {
    const text = b ? await b.storeLoad(name) : window.localStorage.getItem(`sonora.doc.${name}`);
    return text ? (JSON.parse(text) as unknown) : undefined;
  } catch {
    return undefined;
  }
}

export async function writeDoc(name: DocName, value: unknown): Promise<boolean> {
  const text = JSON.stringify(value);
  const b = getBridge();
  try {
    if (b) return await b.storeSave(name, text);
    window.localStorage.setItem(`sonora.doc.${name}`, text);
    return true;
  } catch {
    return false;
  }
}

/**
 * Load a store from its saved document, then save it whenever it changes. Saving only starts after the load has finished, so an
 * empty store can never overwrite saved data. Returns a function that saves right now (used when the window is closing).
 */
export async function persistDoc<T extends object>(store: Store<T>, name: DocName, load: (raw: unknown) => Partial<T> | undefined, save: (s: T) => unknown, delayMs = 300): Promise<() => void> {
  const loaded = load(await readDoc(name));
  if (loaded) store.set(loaded);
  let timer: ReturnType<typeof setTimeout> | undefined;
  let dirty = false;
  const flush = () => {
    clearTimeout(timer);
    if (!dirty) return;
    dirty = false;
    void writeDoc(name, save(store.get()));
  };
  store.subscribe(() => {
    dirty = true;
    clearTimeout(timer);
    timer = setTimeout(flush, delayMs);
  });
  window.addEventListener("pagehide", flush);
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") flush();
  });
  return flush;
}
