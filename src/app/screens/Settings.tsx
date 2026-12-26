import { LAYOUT_KINDS, type ConnectionDensity, type LayoutKind } from "@/core/constellation/types";
import { LATENCY_PRESETS } from "@/core/lyrics/style";
import { BORDER_RANGES } from "@/core/motion/borderLight";
import { FPS_TARGETS, PERF_PROFILES, PROFILES, describeTarget, type FpsTarget, type PerfProfile } from "@/core/perf/profiles";
import { BUILT_IN_PRESETS, DEFAULT_CONSTELLATION } from "@/core/settings/constellation";
import { BUILT_IN_THEMES } from "@/core/theme/appTheme";
import { getBridge } from "@/shared/bridge";
import { useEffect, useState } from "react";
import { perfStore } from "../perfMeter";
import { settings, settingsStore, DEFAULT_SETTINGS } from "../settings";
import { useStore } from "../store";
import { ChoiceRow, Row, Section, SliderRow, ToggleRow } from "../ui";
import { AudioPanel, IntegrationsPanel, LookPanel, UpdatesPanel } from "./SettingsPanels";

const LAYOUT_LABEL: Record<LayoutKind, string> = { growth: "Growth", classic: "Classic", galaxy: "Galaxy", neural: "Neural", orbital: "Orbital", organic: "Organic", radial: "Radial", minimal: "Minimal", freeform: "Freeform" };
const DENSITIES: readonly ConnectionDensity[] = ["sparse", "normal", "dense"];
const SWATCHES = ["#e6d3a3", "#8fb0ff", "#7fe3c4", "#ffb36b", "#ff6bd6", "#ffffff", "#ffd86b", "#b69bff", "#ff7a8a"];
const pct = (v: number) => `${Math.round(v * 100)}%`;

function PerfReadout() {
  const p = useStore(perfStore);
  const s = useStore(settingsStore);
  const snap = p.snapshot;
  const target = describeTarget(s.perf.targetFps, s.perf.profile, snap.displayHz);
  if (!p.live) return <p className="note">Open the lyrics of a playing song to see live numbers here.</p>;
  return (
    <div className="readout" role="status">
      <div><strong>{snap.avgFps.toFixed(0)}</strong> fps drawn</div>
      <div><strong>{snap.lowFps.toFixed(0)}</strong> fps 1% low</div>
      <div><strong>{snap.avgFrameMs.toFixed(1)}</strong> ms per frame (p95 {snap.p95FrameMs.toFixed(1)})</div>
      <div><strong>{snap.jitterMs.toFixed(1)}</strong> ms jitter</div>
      <div><strong>{snap.droppedPct.toFixed(1)}%</strong> frames late</div>
      <div>display <strong>{snap.displayHz ?? "measuring"}</strong>{snap.displayHz ? " Hz" : ""}</div>
      <div>quality step <strong>{p.level}</strong> of {PROFILES[s.perf.profile].maxQuality}</div>
      <p className="note wide">{target.note}</p>
    </div>
  );
}

export function SettingsScreen() {
  const s = useStore(settingsStore);
  const cs = s.constellation;
  const set = settings.setConstellation;
  const [version, setVersion] = useState<string | null>(null);
  const [url, setUrl] = useState(s.lrclibUrl);
  const [urlErr, setUrlErr] = useState("");
  useEffect(() => {
    void getBridge()?.getVersion().then(setVersion);
  }, []);

  const saveUrl = () => {
    const v = url.trim().replace(/\/+$/, "");
    if (v !== "" && !/^https:\/\/[^\s/]+[^\s]*$/.test(v)) {
      setUrlErr("Use an https address, like https://lrclib.example.com/api");
      return;
    }
    setUrlErr("");
    settings.set({ lrclibUrl: v });
  };

  return (
    <div className="screen settings">
      <header className="screen-head">
        <h1>Settings</h1>
      </header>
      <div className="settings-body">
        <Section title="Appearance">
          <ChoiceRow label="Theme" options={BUILT_IN_THEMES.map((t) => ({ id: t.id, label: t.name }))} value={s.themeId} onChange={(id) => {
            settings.set({ themeId: id });
            const t = BUILT_IN_THEMES.find((x) => x.id === id);
            if (t) set({ color: t.constellationColor });
          }} />
        </Section>

        <LookPanel />
        <IntegrationsPanel />
        <UpdatesPanel />
        <AudioPanel />

        <Section title="Constellation">
          <Row label="Looks">
            <div className="chips">
              {BUILT_IN_PRESETS.map((p) => (
                <button key={p.id} type="button" className="chip" onClick={() => settings.set({ constellation: { ...p.settings } })}>
                  {p.name}
                </button>
              ))}
            </div>
          </Row>
          <ChoiceRow label="Arrangement" options={LAYOUT_KINDS.map((k) => ({ id: k, label: LAYOUT_LABEL[k] }))} value={cs.layout} onChange={(v) => set({ layout: v })} />
          <ChoiceRow label="Connections" options={DENSITIES.map((d) => ({ id: d, label: d[0]?.toUpperCase() + d.slice(1) }))} value={cs.density} onChange={(v) => set({ density: v })} />
          <Row label="Color">
            <div className="swatches">
              {SWATCHES.map((c) => (
                <button key={c} type="button" className={`swatch ${cs.color.toLowerCase() === c ? "on" : ""}`} style={{ background: c }} aria-label={`Color ${c}`} aria-pressed={cs.color.toLowerCase() === c} onClick={() => set({ color: c })} />
              ))}
            </div>
          </Row>
          <SliderRow label="Text size" value={cs.fontScale} min={0.6} max={1.6} step={0.05} onChange={(v) => set({ fontScale: v })} format={pct} />
          <SliderRow label="Glow" value={cs.glow} min={0} max={2} step={0.05} onChange={(v) => set({ glow: v })} format={pct} />
          <SliderRow label="Animation speed" hint="0% freezes decorative motion; lyric timing is not affected" value={cs.animationSpeed} min={0} max={2} step={0.05} onChange={(v) => set({ animationSpeed: v })} format={pct} />
          <SliderRow label="Time to shrink after singing" value={cs.pastFadeMs} min={100} max={3000} step={50} onChange={(v) => set({ pastFadeMs: v })} format={(v) => `${(v / 1000).toFixed(2)} s`} />
          <SliderRow label="Connection reach" hint="How far a connection line may stretch" value={cs.lineReach} min={0.15} max={1} step={0.05} onChange={(v) => set({ lineReach: v })} format={(v) => (v >= 1 ? "no limit" : pct(v))} />
          <ToggleRow label="Starfield" value={cs.starfield} onChange={(v) => set({ starfield: v })} />
          <ToggleRow label="Sparks around the active word" value={cs.particles} onChange={(v) => set({ particles: v })} />
        </Section>

        <Section title="Screen-edge light" note="It reacts to when words are sung (the lyrics' timing), not to the sound itself: Sonora does not analyse the audio.">
          <ToggleRow label="Show it" value={cs.edgeGlow} onChange={(v) => set({ edgeGlow: v })} />
          {cs.edgeGlow ? (
            <>
              <ChoiceRow label="Style" options={[{ id: "line", label: "Running line" }, { id: "glow", label: "Soft glow" }] as const} value={cs.edgeStyle} onChange={(v) => set({ edgeStyle: v })} />
              {cs.edgeStyle === "line" ? (
                <>
                  <SliderRow label="Beat strength" hint="Brightness, thickness and tail growth on each word. 0% is a steady line" value={cs.borderIntensity} min={0} max={1} step={0.05} onChange={(v) => set({ borderIntensity: v })} format={(v) => (v === 0 ? "steady" : pct(v))} />
                  <SliderRow label="Beat jump" hint="How far it steps forward on each word" value={cs.borderJump} min={0} max={BORDER_RANGES.jump[1]} step={0.005} onChange={(v) => set({ borderJump: v })} format={(v) => (v === 0 ? "none" : `${(v * 100).toFixed(1)}% of the border`)} />
                  <SliderRow label="Tail length" value={cs.borderTail} min={BORDER_RANGES.tail[0]} max={BORDER_RANGES.tail[1]} step={0.01} onChange={(v) => set({ borderTail: v })} format={(v) => `${Math.round(v * 100)}% of the border`} />
                  <SliderRow label="Drift speed" hint="How fast it circles between words. 0 holds it still" value={cs.borderSpeed} min={0} max={BORDER_RANGES.speed[1]} step={0.1} onChange={(v) => set({ borderSpeed: v })} format={(v) => (v === 0 ? "still" : `${v.toFixed(1)}×`)} />
                  <SliderRow label="Line thickness" value={cs.borderWidth} min={BORDER_RANGES.width[0]} max={BORDER_RANGES.width[1]} step={0.5} onChange={(v) => set({ borderWidth: v })} format={(v) => v.toFixed(1)} />
                </>
              ) : (
                <SliderRow label="Soft glow reach" value={cs.edgeReach} min={0.3} max={3} step={0.05} onChange={(v) => set({ edgeReach: v })} format={pct} />
              )}
            </>
          ) : null}
        </Section>

        <Section title="Motion">
          <SliderRow label="Word movement" hint="A gentle drift and tilt so words are never completely still" value={s.motion.wobble} min={0} max={1} step={0.05} onChange={(v) => settings.setMotion({ wobble: v })} format={(v) => (v === 0 ? "still" : pct(v))} />
          <SliderRow label="Pop size when sung" value={s.motion.popSize} min={1} max={3} step={0.1} onChange={(v) => settings.setMotion({ popSize: v })} format={(v) => `${v.toFixed(1)}×`} />
          <SliderRow label="Floating specks" value={s.motion.particles} min={0} max={60} step={1} onChange={(v) => settings.setMotion({ particles: v })} />
          <ToggleRow label="Depth" hint="Near words bigger, slow parallax sway" value={s.motion.mode === "depth"} onChange={(v) => settings.setMotion({ mode: v ? "depth" : "flat" })} />
          {s.motion.mode === "depth" ? <SliderRow label="Depth strength" value={s.motion.intensity} min={0} max={1} step={0.05} onChange={(v) => settings.setMotion({ intensity: v })} format={pct} /> : null}
          <ToggleRow label="Reduce motion" hint="Words appear without pops, drifting or the running border" value={s.reducedMotion} onChange={(v) => settings.set({ reducedMotion: v })} />
        </Section>

        <Section title="Lyrics and timing">
          <ToggleRow label="Estimate word timing" hint="Spreads a line's time over its words. Always labelled “estimated”; real word timing is never invented" value={s.estimateWordTiming} onChange={(v) => settings.set({ estimateWordTiming: v })} />
          <SliderRow label="Words appear early by" hint="A dot shows just before a word is sung" value={s.sync.anticipationMs} min={0} max={1000} step={25} onChange={(v) => settings.setSync({ anticipationMs: v })} format={(v) => `${v} ms`} />
          <SliderRow label="Timing for every song" hint="If lyrics are always late or early on your speakers or headphones" value={s.sync.globalOffsetMs} min={-3000} max={3000} step={10} onChange={(v) => settings.setSync({ globalOffsetMs: v })} format={(v) => `${v > 0 ? "+" : ""}${v} ms`} />
          <Row label="Output delay presets">
            <div className="chips">
              {LATENCY_PRESETS.map((p) => (
                <button key={p.id} type="button" className={`chip ${s.sync.globalOffsetMs === p.offsetMs ? "active" : ""}`} onClick={() => settings.setSync({ globalOffsetMs: p.offsetMs })}>
                  {p.label}
                </button>
              ))}
            </div>
          </Row>
          <Row label="Lyrics server" hint="Leave empty for the public LRCLIB. Or an LRCLIB-compatible https address">
            <input className="text" type="url" placeholder="https://lrclib.net/api" value={url} onChange={(e) => setUrl(e.target.value)} onBlur={saveUrl} onKeyDown={(e) => e.key === "Enter" && saveUrl()} aria-label="Lyrics server address" />
            {urlErr ? <span className="err">{urlErr}</span> : null}
          </Row>
        </Section>

        <Section title="Performance" note="Settings here only change how much Sonora draws. Whether you reach a high frame rate depends on your monitor and graphics card.">
          <ChoiceRow<PerfProfile> label="Profile" hint={PROFILES[s.perf.profile].description} options={PERF_PROFILES.map((p) => ({ id: p, label: PROFILES[p].label }))} value={s.perf.profile} onChange={(v) => settings.setPerf({ profile: v })} />
          <ChoiceRow<FpsTarget> label="Frame rate limit" hint="A cap, not a promise: the display decides what can be shown" options={FPS_TARGETS.map((f) => ({ id: f, label: f === "auto" ? "Auto" : `${f}` }))} value={s.perf.targetFps} onChange={(v) => settings.setPerf({ targetFps: v })} />
          <ToggleRow label="Show numbers on the lyrics screen" value={s.perf.overlay} onChange={(v) => settings.setPerf({ overlay: v })} />
          <PerfReadout />
        </Section>

        <Section title="About">
          <p className="note">Sonora {version ? `desktop ${version}` : "(running in a browser)"}. Lyrics come from LRCLIB. Your music stays on this computer.</p>
          <p className="note">Sonora is free software under the GNU General Public License v3.0. YouTube Music support is adapted from InnerTune by Zion Huang and InnerTune contributors (GPL-3.0). See LICENSE, docs/INNERTUNE_ATTRIBUTION.md and THIRD_PARTY_LICENSES.md in the source code: https://github.com/pogin0915-netizen/vigilant-enigma</p>
          <div className="row-actions">
            <button type="button" className="btn ghost small" onClick={() => settings.set({ constellation: DEFAULT_CONSTELLATION, motion: DEFAULT_SETTINGS.motion, perf: DEFAULT_SETTINGS.perf, sync: DEFAULT_SETTINGS.sync })}>
              Reset visual settings
            </button>
          </div>
        </Section>
      </div>
    </div>
  );
}
