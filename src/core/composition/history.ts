/** Undo/redo as plain values. `commit` once per user gesture (a whole drag is one step). */
export interface History<T> {
  past: T[];
  present: T;
  future: T[];
}

export const newHistory = <T>(initial: T): History<T> => ({ past: [], present: initial, future: [] });

export function commit<T>(h: History<T>, next: T, limit = 100): History<T> {
  if (Object.is(next, h.present)) return h;
  const past = [...h.past, h.present];
  while (past.length > limit) past.shift();
  return { past, present: next, future: [] };
}

export function undo<T>(h: History<T>): History<T> {
  const prev = h.past[h.past.length - 1];
  if (prev === undefined) return h;
  return { past: h.past.slice(0, -1), present: prev, future: [h.present, ...h.future] };
}

export function redo<T>(h: History<T>): History<T> {
  const next = h.future[0];
  if (next === undefined) return h;
  return { past: [...h.past, h.present], present: next, future: h.future.slice(1) };
}

export const canUndo = <T>(h: History<T>): boolean => h.past.length > 0;
export const canRedo = <T>(h: History<T>): boolean => h.future.length > 0;

/** Replace the current value without creating a history step (e.g. loading a different song). */
export const reset = <T>(value: T): History<T> => newHistory(value);
