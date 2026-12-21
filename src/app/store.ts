import { useSyncExternalStore } from "react";

/** A tiny observable store: enough for app state without pulling in a library. */
export interface Store<T> {
  get(): T;
  set(next: Partial<T> | ((s: T) => T)): void;
  subscribe(listener: () => void): () => void;
}

export function createStore<T extends object>(initial: T): Store<T> {
  let state = initial;
  const listeners = new Set<() => void>();
  return {
    get: () => state,
    set(next) {
      state = typeof next === "function" ? next(state) : { ...state, ...next };
      for (const l of listeners) l();
    },
    subscribe(l) {
      listeners.add(l);
      return () => listeners.delete(l);
    },
  };
}

export function useStore<T>(store: Store<T>): T {
  return useSyncExternalStore(store.subscribe, store.get);
}

/** Load a store's saved value (through `sanitize`) and save it whenever it changes. Storage failures are ignored. */
export function persist<T extends object>(store: Store<T>, key: string, sanitize: (raw: unknown) => Partial<T> | undefined, delayMs = 250): void {
  try {
    const raw = window.localStorage.getItem(key);
    if (raw) {
      const v = sanitize(JSON.parse(raw));
      if (v) store.set(v);
    }
  } catch {
    // unreadable or blocked storage: start from defaults
  }
  let timer: ReturnType<typeof setTimeout> | undefined;
  store.subscribe(() => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      try {
        window.localStorage.setItem(key, JSON.stringify(store.get()));
      } catch {
        // storage full or blocked
      }
    }, delayMs);
  });
}
