import { StatusBar } from "expo-status-bar";
import React, { Component, useEffect, useState, type ReactNode } from "react";
import { ActivityIndicator, BackHandler, Pressable, Text, View } from "react-native";
import { SafeAreaProvider, useSafeAreaInsets } from "react-native-safe-area-context";
import { debugLog } from "./platform/diag";
import { hydrateConnections } from "./state/connections";
import { hydrateLibrary } from "./state/library";
import { nav, navStore, type Tab } from "./state/nav";
import { noticeStore } from "./state/playbackNotice";
import { hydrateSettings, settingsStore } from "./state/settings";
import { isDarkTheme } from "@sonora/core/theme/appTheme";
import { activeTheme, startThemeSync } from "./state/themes";
import { colors, radius, space, themed, type, useThemeVersion } from "./theme";
import { useStore } from "./util/store";
import { Glass, Icon, type IconName } from "./ui/kit";
import { FullscreenLyrics } from "./screens/FullscreenLyrics";
import { HomeScreen } from "./screens/Home";
import { LibraryScreen } from "./screens/Library";
import { LyricsScreen } from "./screens/LyricsScreen";
import { MiniPlayer, PlayerSheet } from "./screens/PlayerSheet";
import { SearchScreen } from "./screens/Search";
import { SettingsScreen } from "./screens/Settings";

const TABS: { id: Tab; label: string; icon: IconName; iconOn: IconName }[] = [
  { id: "home", label: "Home", icon: "home-outline", iconOn: "home" },
  { id: "search", label: "Search", icon: "search-outline", iconOn: "search" },
  { id: "library", label: "Library", icon: "library-outline", iconOn: "library" },
  { id: "lyrics", label: "Lyrics", icon: "sparkles-outline", iconOn: "sparkles" },
  { id: "settings", label: "Settings", icon: "settings-outline", iconOn: "settings" },
];

class ErrorBoundary extends Component<{ children: ReactNode }, { error: Error | undefined }> {
  override state = { error: undefined as Error | undefined };
  static getDerivedStateFromError(error: Error) {
    return { error };
  }
  override render() {
    if (!this.state.error) return this.props.children;
    return (
      <View style={styles.crash}>
        <Text style={type.title}>Something went wrong</Text>
        <Text style={[type.small, { textAlign: "center" }]}>{this.state.error.message}</Text>
        <Pressable onPress={() => this.setState({ error: undefined })} accessibilityRole="button" style={styles.retry}>
          <Text style={{ color: "#0a0d16", fontWeight: "700" }}>Try again</Text>
        </Pressable>
      </View>
    );
  }
}

function Screen({ tab }: { tab: Tab }) {
  switch (tab) {
    case "home":
      return <HomeScreen />;
    case "search":
      return <SearchScreen />;
    case "library":
      return <LibraryScreen />;
    case "lyrics":
      return <LyricsScreen />;
    case "settings":
      return <SettingsScreen />;
  }
}

/** "Getting it from YouTube Music…" or why a streamed song could not play. */
function NoticeBanner() {
  const { notice } = useStore(noticeStore);
  if (!notice) return null;
  return (
    <Glass style={styles.notice} intensity={50}>
      <Text accessibilityLiveRegion="polite" style={[type.small, { color: notice.kind === "error" ? colors.warn : colors.text }]}>
        {notice.message}
      </Text>
    </Glass>
  );
}

function Shell() {
  const nv = useStore(navStore);
  const insets = useSafeAreaInsets();

  useEffect(() => {
    const sub = BackHandler.addEventListener("hardwareBackPress", () => nav.back());
    return () => sub.remove();
  }, []);

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg, paddingTop: insets.top }}>
      {/*
        Screen and dock share one column. The dock is in the layout flow (not absolutely positioned), so the screen
        area is exactly the space above it and nothing scrollable can end up underneath. Left/right insets keep both
        clear of a display cutout in landscape; the dock adds the bottom (gesture / 3-button navigation) inset itself.
      */}
      <View style={{ flex: 1, paddingLeft: insets.left, paddingRight: insets.right }}>
        <View style={{ flex: 1 }}>
          <ErrorBoundary>
            <Screen tab={nv.tab} />
          </ErrorBoundary>
        </View>
        <View style={[styles.dock, { paddingBottom: insets.bottom }]}>
          <NoticeBanner />
          <MiniPlayer />
          <Glass style={styles.tabs} intensity={50}>
            {TABS.map((t) => {
              const on = nv.tab === t.id;
              return (
                <Pressable key={t.id} onPress={() => nav.tab(t.id)} accessibilityRole="tab" accessibilityState={{ selected: on }} accessibilityLabel={t.label} style={styles.tab}>
                  <View style={[styles.tabPill, on && { backgroundColor: colors.accentSoft }]}>
                    <Icon name={on ? t.iconOn : t.icon} size={22} color={on ? colors.accent : colors.textDim} />
                  </View>
                  <Text style={{ fontSize: 10.5, fontWeight: on ? "700" : "500", color: on ? colors.accent : colors.textDim, marginTop: 2 }}>{t.label}</Text>
                </Pressable>
              );
            })}
          </Glass>
        </View>
      </View>
      <PlayerSheet />
      {nv.fullscreen ? <FullscreenLyrics /> : null}
    </View>
  );
}

export default function App() {
  const [ready, setReady] = useState(false);
  const themeVersion = useThemeVersion();
  useEffect(() => {
    // Load saved library and settings before the first screen so nothing flashes empty.
    let stop: (() => void) | undefined;
    void Promise.all([hydrateLibrary(), hydrateSettings(), hydrateConnections()]).finally(() => {
      debugLog.setMinLevel(settingsStore.get().verboseLogs ? "debug" : "info");
      debugLog.info("app", "started");
      stop = startThemeSync();
      setReady(true);
    });
    return () => stop?.();
  }, []);
  const dark = isDarkTheme(activeTheme(settingsStore.get()));

  return (
    <SafeAreaProvider>
      <StatusBar style={dark ? "light" : "dark"} />
      <ErrorBoundary>
        {ready ? (
          <Shell key={themeVersion} />
        ) : (
          <View style={styles.crash}>
            <ActivityIndicator color={colors.accent} />
          </View>
        )}
      </ErrorBoundary>
    </SafeAreaProvider>
  );
}

const styles = themed(() => ({
  // One spacing unit (space.sm) between the mini-player, the tab bar and the screen edge.
  dock: { gap: space.sm, paddingTop: space.xs },
  notice: { marginHorizontal: space.sm, paddingHorizontal: space.lg, paddingVertical: space.sm, borderRadius: radius.lg },
  tabs: { flexDirection: "row", marginHorizontal: space.sm, marginBottom: space.sm, borderRadius: 22, paddingVertical: space.sm },
  tab: { flex: 1, alignItems: "center", paddingVertical: 2 },
  tabPill: { paddingHorizontal: 18, paddingVertical: 4, borderRadius: 999 },
  crash: { flex: 1, backgroundColor: colors.bg, alignItems: "center", justifyContent: "center", padding: space.xl, gap: space.lg },
  retry: { backgroundColor: colors.accent, paddingHorizontal: 20, paddingVertical: 12, borderRadius: 999 },
}));
