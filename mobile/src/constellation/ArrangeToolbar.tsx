import { alignNodes, copyNodes, distributeNodes, duplicateNodes, expandSelection, getXform, group as groupNodes, pasteClip, removeNodes, resetAll, resetNodes, restoreNodes, rotateBy, scaleBy, setGrid, setLocked, ungroup, unlink, zoomAt, type AlignMode } from "@sonora/core/composition/ops";
import { exportComposition, importComposition } from "@sonora/core/composition/serialize";
import React, { useState } from "react";
import { Pressable, ScrollView, Share, StyleSheet, Text, TextInput, View } from "react-native";
import { editor, editorStore, sceneBridge } from "../state/editor";
import { settings, settingsStore } from "../state/settings";
import { colors, radius, space, type, themed } from "../theme";
import { useStore } from "../util/store";
import { Button, Chip, Icon, type IconName } from "../ui/kit";
import { RecipeBuilder } from "./RecipeBuilder";

type Tab = "edit" | "arrange" | "view" | "layouts";
const TABS: { id: Tab; label: string }[] = [
  { id: "edit", label: "Edit" },
  { id: "arrange", label: "Align" },
  { id: "view", label: "View" },
  { id: "layouts", label: "Layouts" },
];

/**
 * Everything needed to arrange words by hand. Each button is one undoable step.
 * Words are chosen by tapping them; dragging moves the chosen words; two fingers zoom and pan.
 */
export function ArrangeToolbar({ onClose }: { onClose: () => void }) {
  const ed = useStore(editorStore);
  const st = useStore(settingsStore);
  const [tab, setTab] = useState<Tab>("edit");
  const [recipeOpen, setRecipeOpen] = useState(false);
  const comp = ed.history.present;
  const sel = ed.selection;
  const has = sel.length > 0;
  const all = Object.keys(sceneBridge.pos);
  const apply = editor.apply;
  const act = (fn: (c: typeof comp) => typeof comp) => () => apply(fn(editor.current()));
  const lockedAny = sel.some((id) => getXform(comp, id).locked);
  const groupedAny = sel.some((id) => getXform(comp, id).groupId !== undefined);
  const hidden = Object.entries(comp.nodes).filter(([, n]) => n.hidden).map(([id]) => id);

  return (
    <View style={styles.bar}>
      <View style={styles.head}>
        <View style={{ flexDirection: "row", gap: space.sm, flex: 1, flexWrap: "wrap" }}>
          {TABS.map((t) => (
            <Chip key={t.id} label={t.label} active={tab === t.id} onPress={() => setTab(t.id)} />
          ))}
        </View>
        <Button label="Done" kind="ghost" onPress={onClose} />
      </View>
      <Text style={type.tiny}>{has ? `${sel.length} chosen` : "Tap a word to choose it. Drag to move. Two fingers zoom and pan."}</Text>

      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.row}>
        {tab === "edit" ? (
          <>
            <Tool icon="arrow-undo" label="Undo" disabled={!editor.canUndo()} onPress={editor.undo} />
            <Tool icon="arrow-redo" label="Redo" disabled={!editor.canRedo()} onPress={editor.redo} />
            <Tool icon="layers-outline" label="Several" active={ed.multi} onPress={() => editor.setMulti(!ed.multi)} />
            <Tool icon="albums-outline" label="All words" onPress={() => editor.select(all)} />
            <Tool icon="remove-circle-outline" label="Choose none" disabled={!has} onPress={() => editor.select([])} />
            <Tool icon="add-circle-outline" label="Bigger" disabled={!has} onPress={act((c) => scaleBy(c, sel, 1.15))} />
            <Tool icon="remove-outline" label="Smaller" disabled={!has} onPress={act((c) => scaleBy(c, sel, 1 / 1.15))} />
            <Tool icon="refresh-outline" label="Turn right" disabled={!has} onPress={act((c) => rotateBy(c, sel, 15))} />
            <Tool icon="refresh-outline" label="Turn left" disabled={!has} onPress={act((c) => rotateBy(c, sel, -15))} />
            <Tool icon="copy-outline" label="Copy" disabled={!has} onPress={() => editor.setClip(copyNodes(comp, sel, sceneBridge.pos, sceneBridge.texts))} />
            <Tool
              icon="clipboard-outline"
              label="Paste"
              disabled={!ed.clip || ed.clip.items.length === 0}
              onPress={() => {
                if (!ed.clip) return;
                const r = pasteClip(editor.current(), ed.clip, { x: 0.5, y: 0.5 }, sceneBridge.sceneIndex);
                apply(r.comp);
                editor.select(r.ids);
              }}
            />
            <Tool
              icon="duplicate-outline"
              label="Duplicate"
              disabled={!has}
              onPress={() => {
                const r = duplicateNodes(editor.current(), sel, sceneBridge.pos, sceneBridge.texts, sceneBridge.sceneIndex);
                apply(r.comp);
                if (r.ids.length > 0) editor.select(r.ids);
              }}
            />
            <Tool icon="trash-outline" label="Delete" disabled={!has} onPress={() => (apply(removeNodes(editor.current(), sel)), editor.select([]))} />
            <Tool icon="eye-outline" label={`Show hidden (${hidden.length})`} disabled={hidden.length === 0} onPress={act((c) => restoreNodes(c, hidden))} />
          </>
        ) : null}

        {tab === "arrange" ? (
          <>
            {(["left", "centerH", "right", "top", "middleV", "bottom"] as AlignMode[]).map((m) => (
              <Tool key={m} icon={ALIGN_ICON[m]} label={ALIGN_LABEL[m]} disabled={sel.length < 2} onPress={act((c) => alignNodes(c, sel, m, sceneBridge.pos))} />
            ))}
            <Tool icon="swap-horizontal" label="Space across" disabled={sel.length < 3} onPress={act((c) => distributeNodes(c, sel, "h", sceneBridge.pos))} />
            <Tool icon="swap-vertical" label="Space down" disabled={sel.length < 3} onPress={act((c) => distributeNodes(c, sel, "v", sceneBridge.pos))} />
            <Tool icon={lockedAny ? "lock-open-outline" : "lock-closed-outline"} label={lockedAny ? "Unlock" : "Lock"} disabled={!has} onPress={act((c) => setLocked(c, sel, !lockedAny))} />
            <Tool icon="link-outline" label="Group" disabled={sel.length < 2} onPress={act((c) => groupNodes(c, sel, `g${Date.now().toString(36)}`))} />
            <Tool icon="unlink-outline" label="Ungroup" disabled={!groupedAny} onPress={act((c) => ungroup(c, sel))} />
            <Tool icon="git-commit-outline" label={ed.linkFrom ? "Pick 2nd word" : "Connect"} active={!!ed.linkFrom} disabled={sel.length !== 1 && !ed.linkFrom} onPress={() => editor.setLinkFrom(ed.linkFrom ? undefined : sel[0])} />
            <Tool icon="cut-outline" label="Disconnect" disabled={sel.length !== 2} onPress={act((c) => unlink(c, sel[0] as string, sel[1] as string))} />
            <Tool icon="grid-outline" label="Grid" active={comp.grid.enabled} onPress={act((c) => setGrid(c, { enabled: !c.grid.enabled }))} />
            <Tool icon="magnet-outline" label="Snap" active={comp.grid.snap} onPress={act((c) => setGrid(c, { snap: !c.grid.snap, enabled: c.grid.enabled || !c.grid.snap }))} />
            <Tool icon="resize-outline" label={`Cell ${Math.round(comp.grid.size * 100)}%`} onPress={act((c) => setGrid(c, { size: c.grid.size >= 0.2 ? 0.04 : Math.round((c.grid.size + 0.04) * 100) / 100 }))} />
          </>
        ) : null}

        {tab === "view" ? (
          <>
            <Tool icon="add" label="Zoom in" onPress={() => editor.setView(zoomAt(comp.view, 1.25, 0.5, 0.5))} />
            <Tool icon="remove" label="Zoom out" onPress={() => editor.setView(zoomAt(comp.view, 0.8, 0.5, 0.5))} />
            <Tool icon="scan-outline" label="Reset view" onPress={() => editor.setView({ zoom: 1, panX: 0, panY: 0 })} />
            <Tool icon="refresh-circle-outline" label="Reset chosen" disabled={!has} onPress={act((c) => resetNodes(c, expandSelection(c, sel)))} />
            <Tool icon="nuclear-outline" label="Reset all" onPress={act((c) => resetAll(c))} />
          </>
        ) : null}

        {tab === "layouts" ? (
          <>
            <Tool icon="sparkles-outline" label={st.recipe ? "Recipe (on)" : "Recipe"} active={!!st.recipe} onPress={() => setRecipeOpen(true)} />
          </>
        ) : null}
      </ScrollView>

      {tab === "layouts" ? <Layouts trackId={ed.trackId} /> : null}
      <RecipeBuilder visible={recipeOpen} onClose={() => setRecipeOpen(false)} />
    </View>
  );
}

/** Save the arrangement by name, load a saved one, and move arrangements in or out as text. */
function Layouts({ trackId }: { trackId: string }) {
  const st = useStore(settingsStore);
  const [name, setName] = useState("");
  const [text, setText] = useState("");
  const [msg, setMsg] = useState("");
  const names = Object.keys(st.savedLayouts);
  return (
    <View style={{ gap: space.sm }}>
      <View style={{ flexDirection: "row", gap: space.sm }}>
        <TextInput value={name} onChangeText={setName} placeholder="Name this arrangement" placeholderTextColor={colors.textFaint} style={styles.input} accessibilityLabel="Arrangement name" />
        <Button
          label="Save"
          onPress={() => {
            settings.saveLayout(name, editor.current());
            setName("");
            setMsg("Saved.");
          }}
        />
      </View>
      {names.length > 0 ? (
        <View style={styles.wrap}>
          {names.map((n) => (
            <View key={n} style={{ flexDirection: "row", gap: 4 }}>
              <Chip
                label={n}
                onPress={() => {
                  const l = st.savedLayouts[n];
                  if (l) {
                    editor.apply({ ...l, view: editor.current().view });
                    setMsg(`Loaded “${n}”. Words in other songs keep their own ids, so only words with matching ids move.`);
                  }
                }}
              />
              <Pressable onPress={() => settings.deleteLayout(n)} accessibilityRole="button" accessibilityLabel={`Delete ${n}`} hitSlop={8}>
                <Icon name="close-circle-outline" size={20} color={colors.textDim} />
              </Pressable>
            </View>
          ))}
        </View>
      ) : (
        <Text style={type.small}>No saved arrangements yet.</Text>
      )}
      <View style={{ flexDirection: "row", gap: space.sm }}>
        <Button label="Share / export" icon="share-outline" kind="ghost" onPress={() => Share.share({ message: exportComposition(editor.current()) }).catch(() => undefined)} />
        <Button label="Remove from this song" kind="danger" onPress={() => (settings.clearComposition(trackId), editor.begin(trackId))} />
      </View>
      <TextInput value={text} onChangeText={setText} placeholder="Paste an exported arrangement here" placeholderTextColor={colors.textFaint} multiline style={[styles.input, { minHeight: 44, maxHeight: 90 }]} accessibilityLabel="Arrangement text to import" />
      <Button
        label="Import"
        kind="ghost"
        disabled={text.trim().length === 0}
        onPress={() => {
          const r = importComposition(text);
          if (r.ok) {
            editor.apply({ ...r.composition, view: editor.current().view });
            setText("");
            setMsg("Imported.");
          } else setMsg(r.error);
        }}
      />
      {msg ? <Text style={type.small}>{msg}</Text> : null}
    </View>
  );
}

const ALIGN_ICON: Record<AlignMode, IconName> = { left: "arrow-back-outline", centerH: "remove-outline", right: "arrow-forward-outline", top: "arrow-up-outline", middleV: "reorder-two-outline", bottom: "arrow-down-outline" };
const ALIGN_LABEL: Record<AlignMode, string> = { left: "Left", centerH: "Center", right: "Right", top: "Top", middleV: "Middle", bottom: "Bottom" };

function Tool({ icon, label, onPress, disabled, active }: { icon: IconName; label: string; onPress: () => void; disabled?: boolean; active?: boolean }) {
  return (
    <Pressable onPress={onPress} disabled={disabled} accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ disabled, selected: active }} style={[styles.tool, active && styles.toolOn, disabled && { opacity: 0.35 }]}>
      <Icon name={icon} size={20} color={active ? colors.accent : colors.text} />
      <Text style={styles.toolLabel} numberOfLines={1}>
        {label}
      </Text>
    </Pressable>
  );
}

const styles = themed(() => ({
  bar: { backgroundColor: "#0d0f16", paddingHorizontal: space.lg, paddingTop: space.sm, paddingBottom: space.md, gap: space.sm, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border, maxHeight: "52%" },
  head: { flexDirection: "row", alignItems: "center", gap: space.sm },
  row: { gap: space.sm, paddingVertical: space.xs },
  wrap: { flexDirection: "row", flexWrap: "wrap", gap: space.sm },
  tool: { minWidth: 64, alignItems: "center", gap: 2, paddingVertical: 6, paddingHorizontal: 8, borderRadius: radius.md, borderWidth: 1, borderColor: colors.border },
  toolOn: { borderColor: colors.accent },
  toolLabel: { color: colors.textDim, fontSize: 11 },
  input: { flex: 1, color: colors.text, backgroundColor: colors.surface, borderRadius: radius.md, paddingHorizontal: space.md, paddingVertical: 8, borderWidth: 1, borderColor: colors.border },
}));
