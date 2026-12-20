import { BUILT_IN_THEMES, checkContrast, derivePalette, exportTheme, importTheme, MAX_THEME_NAME, newThemeId, sanitizeTheme, type AppTheme, type RadiusStyle } from "@sonora/core/theme/appTheme";
import React, { useState } from "react";
import { Pressable, Share, Text, TextInput, View } from "react-native";
import { settings, settingsStore } from "../state/settings";
import { activeTheme, allThemes } from "../state/themes";
import { colors, radius, space, type } from "../theme";
import { ChipRow, ColorField } from "../ui/controls";
import { Button, Chip } from "../ui/kit";
import { useStore } from "../util/store";

const SW = {
  bg: ["#07080c", "#000000", "#120d1f", "#08120d", "#140b08", "#f5f3ee", "#10131c"],
  text: ["#eef1f8", "#ffffff", "#f1eafc", "#e9f5ee", "#1a1c22", "#000000"],
  accent: ["#8fb0ff", "#e6d3a3", "#c4a1ff", "#7fe3c4", "#ffb36b", "#ff6bd6", "#2b5bd7"],
  status: ["#ff7a8a", "#ffc46b", "#ff8a8a", "#b3261e", "#8a5a00"],
} as const;

/**
 * Create, edit, preview, share and delete color themes. The preview card uses the draft colors directly,
 * so you see changes while editing; "Use this theme" applies it to the whole app.
 */
export function ThemeStudio() {
  const st = useStore(settingsStore);
  const themes = allThemes(st);
  const current = activeTheme(st);
  const [draft, setDraft] = useState<AppTheme | undefined>(undefined);
  const [alsoConstellation, setAlso] = useState(true);
  const [text, setText] = useState("");
  const [msg, setMsg] = useState("");
  const builtIn = (id: string) => BUILT_IN_THEMES.some((t) => t.id === id);

  const use = (t: AppTheme) => {
    settings.setThemeId(t.id);
    if (alsoConstellation) settings.setConstellation({ color: t.constellationColor });
    setMsg(`Using “${t.name}”.`);
  };
  const startEdit = (t: AppTheme, asCopy: boolean) => {
    if (asCopy || builtIn(t.id)) setDraft({ ...t, id: newThemeId(asCopy ? `${t.name} copy` : t.name, themes.map((x) => x.id)), name: asCopy ? `${t.name} copy`.slice(0, MAX_THEME_NAME) : t.name });
    else setDraft({ ...t });
    setMsg("");
  };
  const save = () => {
    if (!draft) return;
    const clean = sanitizeTheme(draft, draft);
    settings.saveTheme(clean);
    settings.setThemeId(clean.id);
    if (alsoConstellation) settings.setConstellation({ color: clean.constellationColor });
    setDraft(undefined);
    setMsg(`Saved and using “${clean.name}”.`);
  };

  return (
    <View style={{ paddingHorizontal: space.lg, gap: space.md }}>
      <Text style={type.small}>Using: {current.name}</Text>
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: space.sm }}>
        {themes.map((t) => (
          <Pressable key={t.id} onPress={() => use(t)} accessibilityRole="button" accessibilityLabel={`Use theme ${t.name}`} accessibilityState={{ selected: t.id === current.id }} style={{ borderWidth: 2, borderColor: t.id === current.id ? colors.accent : colors.border, borderRadius: radius.md, padding: 6, gap: 4, minWidth: 96 }}>
            <View style={{ flexDirection: "row", height: 22, borderRadius: 6, overflow: "hidden" }}>
              <View style={{ flex: 2, backgroundColor: t.colors.bg }} />
              <View style={{ flex: 1, backgroundColor: t.colors.text }} />
              <View style={{ flex: 1, backgroundColor: t.colors.accent }} />
            </View>
            <Text style={{ color: colors.text, fontSize: 12 }} numberOfLines={1}>
              {t.name}
            </Text>
          </Pressable>
        ))}
      </View>
      <Toggle label="Also set the constellation color from the theme" value={alsoConstellation} onChange={setAlso} />
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: space.sm }}>
        <Button label="New theme" icon="add" onPress={() => startEdit({ ...current, name: "My theme" }, true)} />
        <Button label="Edit current" kind="ghost" onPress={() => startEdit(current, false)} />
        <Button label="Duplicate" kind="ghost" onPress={() => startEdit(current, true)} />
        {!builtIn(current.id) ? <Button label="Delete" kind="danger" onPress={() => (settings.deleteTheme(current.id), setMsg(`Deleted “${current.name}”.`))} /> : null}
        <Button label="Reset to Midnight" kind="ghost" onPress={() => (settings.setThemeId("midnight"), setMsg("Back to the default theme."))} />
      </View>

      {draft ? <Editor draft={draft} onChange={setDraft} onSave={save} onCancel={() => setDraft(undefined)} /> : null}

      <Text style={type.tiny}>SHARE</Text>
      <Button label="Share / export current theme" icon="share-outline" kind="ghost" onPress={() => Share.share({ message: exportTheme(current) }).catch(() => undefined)} />
      <TextInput value={text} onChangeText={setText} placeholder="Paste an exported theme here" placeholderTextColor={colors.textFaint} multiline style={{ color: colors.text, backgroundColor: colors.surface, borderRadius: radius.md, padding: space.md, borderWidth: 1, borderColor: colors.border, minHeight: 44, maxHeight: 100 }} accessibilityLabel="Theme text to import" />
      <Button
        label="Import theme"
        kind="ghost"
        disabled={text.trim().length === 0}
        onPress={() => {
          const r = importTheme(text, Object.keys(st.customThemes));
          if (r.ok) {
            settings.saveTheme(r.theme);
            setText("");
            setMsg(`Imported “${r.theme.name}”. Tap it to use it.`);
          } else setMsg(r.error);
        }}
      />
      {msg ? <Text style={type.small}>{msg}</Text> : null}
    </View>
  );
}

function Editor({ draft, onChange, onSave, onCancel }: { draft: AppTheme; onChange: (t: AppTheme) => void; onSave: () => void; onCancel: () => void }) {
  const p = derivePalette(draft);
  const warnings = checkContrast(draft);
  const c = (k: keyof AppTheme["colors"]) => (hex: string) => onChange({ ...draft, colors: { ...draft.colors, [k]: hex } });
  return (
    <View style={{ gap: space.md, padding: space.md, borderRadius: radius.md, borderWidth: 1, borderColor: colors.accent }}>
      <Text style={type.h2}>Edit theme</Text>
      <TextInput value={draft.name} onChangeText={(name) => onChange({ ...draft, name: name.slice(0, MAX_THEME_NAME) })} placeholder="Theme name" placeholderTextColor={colors.textFaint} style={{ color: colors.text, backgroundColor: colors.surface, borderRadius: radius.md, paddingHorizontal: space.md, paddingVertical: 8, borderWidth: 1, borderColor: colors.border }} accessibilityLabel="Theme name" />

      {/* Live preview with the draft colors. Not the real app, a sample of it. */}
      <View accessibilityLabel="Theme preview" style={{ backgroundColor: p.bg, borderRadius: radius.md, padding: space.md, gap: space.sm, borderWidth: 1, borderColor: p.border }}>
        <Text style={{ color: p.text, fontSize: 18, fontWeight: "700" }}>Now playing</Text>
        <Text style={{ color: p.textDim, fontSize: 13 }}>Artist name · Album</Text>
        <View style={{ backgroundColor: p.surface, borderRadius: radius.md, padding: space.sm, borderWidth: 1, borderColor: p.border }}>
          <Text style={{ color: p.text }}>A card or list row</Text>
          <Text style={{ color: p.textFaint, fontSize: 11 }}>Faint detail text</Text>
        </View>
        <View style={{ flexDirection: "row", gap: space.sm, alignItems: "center" }}>
          <View style={{ backgroundColor: p.accentSoft, borderColor: p.accent, borderWidth: 1, borderRadius: radius.pill, paddingHorizontal: 12, paddingVertical: 5 }}>
            <Text style={{ color: p.accent, fontWeight: "600", fontSize: 13 }}>Active chip</Text>
          </View>
          <Text style={{ color: p.warn, fontSize: 12 }}>Warning</Text>
          <Text style={{ color: p.danger, fontSize: 12 }}>Error</Text>
        </View>
        <View style={{ height: 4, borderRadius: 2, backgroundColor: p.surfaceStrong }}>
          <View style={{ width: "40%", height: 4, borderRadius: 2, backgroundColor: p.accent }} />
        </View>
        <View style={{ height: 8, borderRadius: 4, backgroundColor: draft.constellationColor, width: 40 }} accessibilityLabel="Constellation color sample" />
      </View>

      {warnings.length > 0 ? (
        <View style={{ gap: 2 }}>
          {warnings.map((w) => (
            <Text key={w.what} style={{ color: colors.warn, fontSize: 12 }}>
              {w.what}: contrast {w.ratio}:1, below the recommended {w.min}:1. It may be hard to read.
            </Text>
          ))}
        </View>
      ) : (
        <Text style={type.small}>Contrast looks readable.</Text>
      )}

      <ColorField label="Background" value={draft.colors.bg} swatches={SW.bg} onChange={c("bg")} />
      <ColorField label="Text" value={draft.colors.text} swatches={SW.text} onChange={c("text")} />
      <ColorField label="Accent" value={draft.colors.accent} swatches={SW.accent} onChange={c("accent")} />
      <ColorField label="Warning" value={draft.colors.warn} swatches={SW.status} onChange={c("warn")} />
      <ColorField label="Error" value={draft.colors.danger} swatches={SW.status} onChange={c("danger")} />
      <ColorField label="Constellation color" value={draft.constellationColor} swatches={SW.accent} onChange={(constellationColor) => onChange({ ...draft, constellationColor })} />
      <ChipRow<RadiusStyle> label="Corners" options={[{ id: "sharp", label: "Sharp" }, { id: "normal", label: "Normal" }, { id: "round", label: "Round" }]} value={draft.radius} onChange={(r) => onChange({ ...draft, radius: r })} />
      <View style={{ flexDirection: "row", gap: space.sm }}>
        <Button label="Save and use" onPress={onSave} />
        <Button label="Cancel" kind="ghost" onPress={onCancel} />
      </View>
    </View>
  );
}

function Toggle({ label, value, onChange }: { label: string; value: boolean; onChange: (v: boolean) => void }) {
  return (
    <Pressable onPress={() => onChange(!value)} accessibilityRole="switch" accessibilityState={{ checked: value }} accessibilityLabel={label} style={{ flexDirection: "row", alignItems: "center", gap: space.md }}>
      <Chip label={value ? "On" : "Off"} active={value} onPress={() => onChange(!value)} />
      <Text style={[type.body, { flex: 1 }]}>{label}</Text>
    </Pressable>
  );
}
