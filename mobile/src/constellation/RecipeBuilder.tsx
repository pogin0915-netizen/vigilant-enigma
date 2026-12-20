import { DEFAULT_RECIPE, RULES, exportRecipe, importRecipe, randomRecipe, sanitizeRecipe, type CombineMode, type Recipe, type RuleId } from "@sonora/core/composition/generators";
import React, { useState } from "react";
import { Modal, Pressable, ScrollView, Share, StyleSheet, Switch, Text, TextInput, View } from "react-native";
import { settings, settingsStore } from "../state/settings";
import { colors, radius, space, type, themed } from "../theme";
import { useStore } from "../util/store";
import { ChipRow, SliderRow } from "../ui/controls";
import { Button, Chip, Icon } from "../ui/kit";

const RULE_LABEL: Record<RuleId, string> = {
  circular: "Circular",
  radial: "Radial",
  spiral: "Spiral",
  orbital: "Orbital",
  organic: "Organic",
  asymmetrical: "Asymmetrical",
  geometric: "Geometric",
  randomized: "Randomized",
  symmetrical: "Symmetrical",
  freeform: "Freeform",
  expanding: "Expanding",
  layered: "Layered",
};

/**
 * Build a layout from rules. Every change is applied to the lyrics view straight away, so the result can be
 * seen above this panel. A recipe positions words (never timing); words you moved by hand stay where you put them.
 */
export function RecipeBuilder({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  const st = useStore(settingsStore);
  const active = st.recipe;
  const r: Recipe = active ?? DEFAULT_RECIPE;
  const [name, setName] = useState("");
  const [text, setText] = useState("");
  const [msg, setMsg] = useState("");
  const set = (p: Partial<Recipe>) => settings.setRecipe(sanitizeRecipe({ ...r, ...p }));
  const toggleRule = (id: RuleId) => {
    const has = r.rules.some((x) => x.rule === id);
    const rules = has ? r.rules.filter((x) => x.rule !== id) : [...r.rules, { rule: id, weight: 0.7 }];
    if (rules.length > 0) set({ rules });
  };
  const weight = (id: RuleId, w: number) => set({ rules: r.rules.map((x) => (x.rule === id ? { ...x, weight: w } : x)) });
  const saved = Object.keys(st.savedRecipes);
  const uses = (id: RuleId) => r.rules.some((x) => x.rule === id);

  return (
    <Modal transparent animationType="slide" visible={visible} onRequestClose={onClose}>
      <Pressable style={styles.top} onPress={onClose} accessibilityLabel="Close layout recipe" />
      <View style={styles.sheet}>
        <View style={styles.head}>
          <Text style={type.h2}>Layout recipe</Text>
          <Button label="Done" kind="ghost" onPress={onClose} />
        </View>
        <ScrollView contentContainerStyle={{ gap: space.md, paddingBottom: space.xxl }}>
          <View style={styles.line}>
            <Text style={[type.body, { flex: 1 }]}>{active ? "Recipe is on for every song" : "Recipe is off (turn on by changing anything below)"}</Text>
            <Switch value={!!active} onValueChange={(v) => settings.setRecipe(v ? r : undefined)} trackColor={{ true: colors.accent, false: "rgba(255,255,255,0.18)" }} thumbColor="#fff" accessibilityLabel="Use recipe" />
          </View>
          <Button label="Surprise me" icon="dice-outline" onPress={() => settings.setRecipe(randomRecipe((Date.now() ^ 0x5bd1e995) >>> 0))} />

          <Text style={type.tiny}>RULES (pick one or several)</Text>
          <View style={styles.wrap}>
            {RULES.map((id) => (
              <Chip key={id} label={RULE_LABEL[id]} active={uses(id)} onPress={() => toggleRule(id)} />
            ))}
          </View>
          {r.rules.length > 1 ? <ChipRow<CombineMode> label="How rules combine" options={[{ id: "blend", label: "Blend them" }, { id: "mix", label: "Each word picks one" }]} value={r.mode} onChange={(mode) => set({ mode })} /> : null}
          {r.rules.map((x) => (
            <SliderRow key={x.rule} label={`${RULE_LABEL[x.rule]} weight`} value={x.weight} min={0.05} max={1} step={0.05} onChange={(w) => weight(x.rule, w)} format={(v) => `${Math.round(v * 100)}%`} />
          ))}
          <SliderRow label="Spread" value={r.spread} min={0.3} max={1} step={0.05} onChange={(spread) => set({ spread })} format={(v) => `${Math.round(v * 100)}%`} />
          <SliderRow label="Wobble" value={r.jitter} min={0} max={0.35} step={0.01} onChange={(jitter) => set({ jitter })} format={(v) => v.toFixed(2)} />
          <SliderRow label="Turn the whole shape" value={r.rotation} min={-180} max={180} step={5} onChange={(rotation) => set({ rotation })} format={(v) => `${v}°`} />
          {uses("spiral") ? <SliderRow label="Spiral turns" value={r.turns} min={0.5} max={5} step={0.1} onChange={(turns) => set({ turns })} format={(v) => v.toFixed(1)} /> : null}
          {uses("radial") ? <SliderRow label="Arms" value={r.arms} min={2} max={10} step={1} onChange={(arms) => set({ arms })} /> : null}
          {uses("orbital") ? <SliderRow label="Rings" value={r.rings} min={1} max={6} step={1} onChange={(rings) => set({ rings })} /> : null}
          {uses("geometric") ? <SliderRow label="Sides" value={r.sides} min={3} max={10} step={1} onChange={(sides) => set({ sides })} /> : null}
          <SliderRow label="Seed (changes the random parts)" value={r.seed} min={1} max={999} step={1} onChange={(seed) => set({ seed })} />
          <View style={styles.line}>
            <Text style={[type.body, { flex: 1 }]}>Push overlapping words apart</Text>
            <Switch value={r.relax} onValueChange={(relax) => set({ relax })} trackColor={{ true: colors.accent, false: "rgba(255,255,255,0.18)" }} thumbColor="#fff" accessibilityLabel="Push overlapping words apart" />
          </View>

          <Text style={type.tiny}>SAVE AND SHARE</Text>
          <View style={{ flexDirection: "row", gap: space.sm }}>
            <TextInput value={name} onChangeText={setName} placeholder="Name this recipe" placeholderTextColor={colors.textFaint} style={styles.input} accessibilityLabel="Recipe name" />
            <Button
              label="Save"
              onPress={() => {
                settings.saveRecipe(name, r);
                setName("");
                setMsg("Saved.");
              }}
            />
          </View>
          {saved.length > 0 ? (
            <View style={styles.wrap}>
              {saved.map((n) => (
                <View key={n} style={{ flexDirection: "row", gap: 4 }}>
                  <Chip label={n} onPress={() => settings.setRecipe(st.savedRecipes[n])} />
                  <Pressable onPress={() => settings.deleteRecipe(n)} accessibilityRole="button" accessibilityLabel={`Delete recipe ${n}`} hitSlop={8}>
                    <Icon name="close-circle-outline" size={20} color={colors.textDim} />
                  </Pressable>
                </View>
              ))}
            </View>
          ) : null}
          <Button label="Share / export recipe" icon="share-outline" kind="ghost" onPress={() => Share.share({ message: exportRecipe(r) }).catch(() => undefined)} />
          <TextInput value={text} onChangeText={setText} placeholder="Paste an exported recipe here" placeholderTextColor={colors.textFaint} multiline style={[styles.input, { minHeight: 44, maxHeight: 90 }]} accessibilityLabel="Recipe text to import" />
          <Button
            label="Import recipe"
            kind="ghost"
            disabled={text.trim().length === 0}
            onPress={() => {
              const res = importRecipe(text);
              if (res.ok) {
                settings.setRecipe(res.recipe);
                setText("");
                setMsg("Imported.");
              } else setMsg(res.error);
            }}
          />
          {msg ? <Text style={type.small}>{msg}</Text> : null}
        </ScrollView>
      </View>
    </Modal>
  );
}

const styles = themed(() => ({
  top: { flex: 1 },
  sheet: { maxHeight: "58%", backgroundColor: "#0d0f16", borderTopLeftRadius: radius.lg, borderTopRightRadius: radius.lg, paddingHorizontal: space.xl, paddingTop: space.lg },
  head: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: space.sm },
  wrap: { flexDirection: "row", flexWrap: "wrap", gap: space.sm },
  line: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: space.md },
  input: { flex: 1, color: colors.text, backgroundColor: colors.surface, borderRadius: radius.md, paddingHorizontal: space.md, paddingVertical: 8, borderWidth: 1, borderColor: colors.border },
}));
