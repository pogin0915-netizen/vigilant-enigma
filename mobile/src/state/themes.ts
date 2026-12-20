import { BUILT_IN_THEMES, type AppTheme } from "@sonora/core/theme/appTheme";
import { applyTheme } from "../theme";
import { settingsStore, type SettingsState } from "./settings";

export const allThemes = (st: Pick<SettingsState, "customThemes">): AppTheme[] => [...BUILT_IN_THEMES, ...Object.values(st.customThemes)];

/** The theme in use; falls back to the first built-in if the saved one was deleted. */
export function activeTheme(st: Pick<SettingsState, "customThemes" | "themeId">): AppTheme {
  return allThemes(st).find((t) => t.id === st.themeId) ?? (BUILT_IN_THEMES[0] as AppTheme);
}

/** Apply the saved theme now and again whenever the choice (or the chosen custom theme) changes. */
export function startThemeSync(): () => void {
  let last: AppTheme | undefined;
  const run = () => {
    const t = activeTheme(settingsStore.get());
    if (last && JSON.stringify(last) === JSON.stringify(t)) return;
    last = t;
    applyTheme(t);
  };
  run();
  return settingsStore.subscribe(run);
}
