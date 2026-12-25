import type { Notice } from "@sonora/core/playback/remotePlay";
import { createStore } from "../util/store";

/** A short message about starting a streamed song ("Getting it…", or why it cannot play). */
export const noticeStore = createStore<{ notice: Notice | undefined }>({ notice: undefined });

let clearTimer: ReturnType<typeof setTimeout> | undefined;
export function showNotice(n: Notice | undefined): void {
  if (clearTimer) clearTimeout(clearTimer);
  clearTimer = undefined;
  noticeStore.set({ notice: n });
  if (n?.kind === "error") clearTimer = setTimeout(() => noticeStore.set({ notice: undefined }), 8000);
}
