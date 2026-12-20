import { CONNECTION_FIELDS, mask, type ConnectionField } from "@sonora/core/connections/fields";
import React, { useState } from "react";
import { Linking, Text, TextInput, View } from "react-native";
import { debugLog } from "../platform/diag";
import { connectionsStore, saveConnection } from "../state/connections";
import { colors, radius, space, type } from "../theme";
import { Button } from "../ui/kit";
import { useStore } from "../util/store";

/**
 * Enter your own keys and addresses by hand. They are saved in the phone's secure storage only.
 * Each field says honestly what the app does with it today.
 */
export function Connections() {
  const c = useStore(connectionsStore);
  return (
    <View style={{ paddingHorizontal: space.lg, gap: space.lg }}>
      <Text style={type.small}>Type or paste values here yourself. They stay on this phone (secure storage) and are never sent to Claude, put in the repository, or included in exported settings. Never enter a client secret anywhere.</Text>
      {CONNECTION_FIELDS.map((f) => (
        <FieldEditor key={f.id} field={f} saved={c.values[f.id]} />
      ))}
    </View>
  );
}

function FieldEditor({ field, saved }: { field: ConnectionField; saved: string | undefined }) {
  const [text, setText] = useState("");
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);
  const secret = field.kind !== "url";

  const save = async (value: string) => {
    setBusy(true);
    const r = await saveConnection(field.id, value);
    setBusy(false);
    if (r.ok) {
      setText("");
      setMsg(value.trim() === "" ? "Removed." : "Saved.");
      debugLog.info("connections", `${field.id}: ${value.trim() === "" ? "removed" : "saved"}`);
    } else setMsg(r.error);
  };

  const test = async () => {
    if (!saved) return;
    setBusy(true);
    try {
      const ctl = new AbortController();
      const timer = setTimeout(() => ctl.abort(), 8000);
      const res = await fetch(`${saved}/search?track_name=test`, { signal: ctl.signal }).finally(() => clearTimeout(timer));
      setMsg(res.ok ? "The server answered. It looks compatible." : `The server answered with an error (${res.status}).`);
    } catch (e) {
      setMsg(`Could not reach it: ${e instanceof Error ? e.message : "network error"}`);
    }
    setBusy(false);
  };

  return (
    <View style={{ gap: space.sm, padding: space.md, borderRadius: radius.md, borderWidth: 1, borderColor: colors.border }}>
      <Text style={type.h2}>{field.service}</Text>
      <Text style={type.body}>{field.label}</Text>
      <Text style={type.small}>{field.help}</Text>
      <Text style={[type.tiny, { color: field.usage === "used" ? colors.accent : colors.warn }]}>{field.usageNote}</Text>
      <Text style={type.small}>{saved ? `Saved: ${field.kind === "url" ? saved : mask(saved)}` : "Not set"}</Text>
      <TextInput
        value={text}
        onChangeText={(t) => {
          setText(t);
          setMsg("");
        }}
        placeholder={saved ? "Enter a new value to replace it" : "Paste it here"}
        placeholderTextColor={colors.textFaint}
        autoCapitalize="none"
        autoCorrect={false}
        secureTextEntry={secret}
        accessibilityLabel={field.label}
        style={{ color: colors.text, backgroundColor: colors.surface, borderRadius: radius.md, paddingHorizontal: space.md, paddingVertical: 10, borderWidth: 1, borderColor: colors.border }}
      />
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: space.sm }}>
        <Button label="Save" disabled={busy || text.trim() === ""} onPress={() => void save(text)} />
        {saved ? <Button label="Remove" kind="danger" disabled={busy} onPress={() => void save("")} /> : null}
        {saved && field.id === "lrclib-url" ? <Button label="Test" kind="ghost" disabled={busy} onPress={() => void test()} /> : null}
        {field.helpUrl ? <Button label="Open the page to get one" icon="open-outline" kind="ghost" onPress={() => void Linking.openURL(field.helpUrl as string)} /> : null}
      </View>
      {msg ? <Text style={type.small}>{msg}</Text> : null}
    </View>
  );
}
