import { DebugLog, type LogLevel } from "@sonora/core/diag/log";
import { useSyncExternalStore } from "react";

/** App-wide debug log (last 300 lines, in memory only; secrets are removed before a line is stored). */
export const debugLog = new DebugLog(300, "info");

export function useDebugLogVersion(): number {
  return useSyncExternalStore(
    (l) => debugLog.subscribe(l),
    () => debugLog.getVersion(),
    () => debugLog.getVersion(),
  );
}

export const LOG_LEVELS: LogLevel[] = ["debug", "info", "warn", "error"];
