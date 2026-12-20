import { CONNECTION_FIELDS, fieldById, validateField } from "@sonora/core/connections/fields";
import * as SecureStore from "expo-secure-store";
import { createStore } from "../util/store";

/**
 * Keys and addresses entered by hand. They live only in the phone's secure storage (Android Keystore backed):
 * never in the repository, the settings export, the debug log or normal app storage.
 */
export interface ConnectionsState {
  values: Record<string, string>;
  loaded: boolean;
}

export const connectionsStore = createStore<ConnectionsState>({ values: {}, loaded: false });

const keyFor = (id: string) => `sonora.conn.${id}`;

export async function hydrateConnections(): Promise<void> {
  const values: Record<string, string> = {};
  for (const f of CONNECTION_FIELDS) {
    try {
      const v = await SecureStore.getItemAsync(keyFor(f.id));
      if (v) {
        // anything that no longer passes validation is ignored rather than trusted
        const ok = validateField(f.kind, v);
        if (ok.ok && ok.value) values[f.id] = ok.value;
      }
    } catch {
      // unreadable value: treated as not set
    }
  }
  connectionsStore.set({ values, loaded: true });
}

export type SaveResult = { ok: true } | { ok: false; error: string };

/** Validate and save. An empty value removes the entry. */
export async function saveConnection(id: string, raw: string): Promise<SaveResult> {
  const f = fieldById(id);
  if (!f) return { ok: false, error: "Unknown field." };
  const v = validateField(f.kind, raw);
  if (!v.ok) return v;
  try {
    if (v.value === "") await SecureStore.deleteItemAsync(keyFor(id));
    else await SecureStore.setItemAsync(keyFor(id), v.value);
  } catch (e) {
    return { ok: false, error: `Could not save to secure storage: ${e instanceof Error ? e.message : "unknown error"}` };
  }
  connectionsStore.set((s) => {
    const values = { ...s.values };
    if (v.value === "") delete values[id];
    else values[id] = v.value;
    return { values };
  });
  return { ok: true };
}

export const connectionValue = (id: string): string | undefined => connectionsStore.get().values[id];
