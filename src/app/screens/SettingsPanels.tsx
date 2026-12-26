import { EQ_BANDS_HZ, EQ_MAX_DB, EQ_MIN_DB, EQ_PRESETS, matchPreset } from "@/core/audio/eq";
import { PROVIDER_CAPABILITIES } from "@/core/providers/capabilities";
import { getBridge, type UpdateState, type VaultStatus } from "@/shared/bridge";
import { useEffect, useState } from "react";
import { toast } from "../collections";
import { askText } from "../menu";
import { refreshVault, vaultStore } from "../providers";
import { settings, settingsStore } from "../settings";
import { useStore } from "../store";
import { Row, Section, SliderRow, ToggleRow } from "../ui";

const when = (t?: number): string => (t ? new Date(t).toLocaleString() : "never");

// --- Integrations ---------------------------------------------------------------------------------------------------------------

function statusLine(v: VaultStatus | undefined, extra?: string): { text: string; tone: "" | "good" | "bad" } {
  if (!v?.configured) return { text: "Not set up", tone: "" };
  if (v.lastError) return { text: `Saved. Last problem: ${v.lastError}`, tone: "bad" };
  if (v.lastOkAt) return { text: `Working. Last successful request ${when(v.lastOkAt)}.${extra ? ` ${extra}` : ""}`, tone: "good" };
  return { text: "Saved, not tested yet.", tone: "" };
}

function SecretField({ id, label, placeholder, status, help, children, onChanged }: { id: "youtube" | "spotify"; label: string; placeholder: string; status: VaultStatus | undefined; help: React.ReactNode; children?: React.ReactNode; onChanged?: () => void }) {
  const [value, setValue] = useState("");
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const b = getBridge();
  const line = statusLine(status, id === "spotify" && status?.signedIn ? `Signed in${status.accountName ? ` as ${status.accountName}` : ""}.` : undefined);

  const run = async (job: () => Promise<string>) => {
    setBusy(true);
    try {
      setMsg(await job());
    } catch {
      setMsg("Something went wrong. Try again.");
    } finally {
      setBusy(false);
      await refreshVault();
      onChanged?.();
    }
  };

  return (
    <Section title={label}>
      <div className="help">{help}</div>
      {status && !status.encryptionAvailable ? <p className="status warn">This computer cannot encrypt saved keys right now, so Sonora will not save them (it never stores keys as plain text).</p> : null}
      <Row label="Status">
        <span className={`pill ${line.tone}`}>{line.text}</span>
      </Row>
      {status?.configured ? (
        <Row label="Saved value" hint="Only the end is shown. The full value never leaves the encrypted store.">
          <code>{status.masked ?? "unreadable"}</code>
        </Row>
      ) : null}
      <Row label={status?.configured ? "Replace" : "Enter"}>
        <input className="text" type={show ? "text" : "password"} autoComplete="off" spellCheck={false} placeholder={placeholder} value={value} onChange={(e) => setValue(e.target.value)} aria-label={`${label} value`} />
        <button type="button" className="btn small ghost" onClick={() => setShow(!show)}>{show ? "Hide" : "Show"}</button>
        <button type="button" className="btn small" disabled={busy || !value.trim() || !b} onClick={() => void run(async () => {
          const r = await (b as NonNullable<typeof b>).vaultSave(id, value);
          if (r.ok) setValue("");
          return r.ok ? (r.message ?? "Saved.") : (r.error ?? "Not saved.");
        })}>Save</button>
      </Row>
      {children}
      <Row label="Actions">
        <button type="button" className="btn small ghost" disabled={busy || !status?.configured || !b} onClick={() => void run(async () => (await (b as NonNullable<typeof b>).vaultTest(id)).message)}>Test connection</button>
        <button type="button" className="btn small ghost danger" disabled={busy || !status?.configured || !b} onClick={() => void run(async () => ((await (b as NonNullable<typeof b>).vaultRemove(id)) ? "Removed." : "Could not remove it."))}>Remove</button>
      </Row>
      {msg ? <p className="note" role="status">{msg}</p> : null}
    </Section>
  );
}

const MATRIX: { id: keyof typeof PROVIDER_CAPABILITIES; name: string; search: string; play: string; visuals: string; note: string }[] = [
  { id: "local", name: "Your music folders", search: "Yes", play: "Yes, full songs", visuals: "Yes", note: "Real spectrum and equalizer apply to these." },
  { id: "ytmusic", name: "YouTube Music", search: "Yes, when turned on (no key)", play: "Full songs, when YouTube allows it", visuals: "Off (terms not verified)", note: "Unofficial interface: it can stop working at any time." },
  { id: "deezer", name: "Deezer", search: "Yes, no key", play: "30-second previews only", visuals: "Off (terms not verified)", note: "Lyrics are not synced for previews." },
  { id: "youtube", name: "YouTube", search: "Yes, with your API key", play: "No (links only)", visuals: "Off", note: "The API does not allow playing the audio." },
  { id: "spotify", name: "Spotify", search: "Yes, after sign-in", play: "No (links only)", visuals: "Never (Spotify policy)", note: "Catalogue only." },
  { id: "soundcloud", name: "SoundCloud", search: "Not built", play: "Not built", visuals: "Off (terms not verified)", note: "Needs API access that SoundCloud grants individually." },
];

export function IntegrationsPanel() {
  const v = useStore(vaultStore);
  const [deezer, setDeezer] = useState("");
  const yt = useStore(settingsStore).youtubeMusic;
  useEffect(() => void refreshVault(), []);
  const find = (id: "youtube" | "spotify") => v.items.find((x) => x.id === id);
  const b = getBridge();
  return (
    <>
      <Section title="YouTube Music" note="Searches YouTube Music and plays its full songs inside Sonora. It uses YouTube's unofficial interface (the same one the open-source InnerTune app uses). No account, key or cookie is used. YouTube can change or block it without notice, some songs will not play, and using it this way may go against YouTube's Terms of Service. Turn it on only if you accept that. The lyric visuals stay off for these songs.">
        <ToggleRow label="Use YouTube Music" hint="Off by default" value={yt} onChange={(v) => settings.set({ youtubeMusic: v })} />
        <p className="note">Adapted from <button type="button" className="link" onClick={() => void b?.openExternal("https://github.com/z-huang/InnerTune")}>InnerTune</button> by Zion Huang and contributors, under the GNU GPL v3.0. Sonora is licensed under the same license; its source code is <button type="button" className="link" onClick={() => void b?.openExternal("https://github.com/pogin0915-netizen/vigilant-enigma")}>public</button>.</p>
      </Section>
      <Section title="Connections" note="Keys you enter here are encrypted with Windows' own protection for your account and stay on this PC. They survive restarts and updates, and are kept until you replace or remove them. They are never shown in full, never sent anywhere except the service they belong to, and never stored in the app files.">
        <Row label="Deezer" hint="Public search, no key needed">
          <button type="button" className="btn small ghost" disabled={!b} onClick={() => void (b as NonNullable<typeof b>).providerSearch("deezer", "test").then((r) => setDeezer(r.ok ? "Deezer answered normally." : r.error))}>Test connection</button>
          {deezer ? <span className="note">{deezer}</span> : null}
        </Row>
        <Row label="LRCLIB lyrics" hint="No key needed. A custom server can be set under Lyrics and timing below.">
          <span className="pill">Built in</span>
        </Row>
      </Section>
      <SecretField
        id="youtube"
        label="YouTube Data API key"
        placeholder="AIza…"
        status={find("youtube")}
        help={
          <ol className="steps">
            <li>Open the Google Cloud Console and create a project.</li>
            <li>Turn on “YouTube Data API v3” for it.</li>
            <li>Create an API key and paste it below. Searches use your own free daily quota (about 100 searches a day).</li>
            <li>YouTube results are links only: the API does not permit playing the audio inside Sonora.</li>
          </ol>
        }
      />
      <SecretField
        id="spotify"
        label="Spotify"
        placeholder="32-character client ID"
        status={find("spotify")}
        help={
          <ol className="steps">
            <li>Open the Spotify Developer Dashboard and create an app.</li>
            <li>Add exactly this Redirect URI to the app: <code>http://127.0.0.1:53682/callback</code></li>
            <li>Paste the app's Client ID below and Save. There is no client secret: Sonora signs in with PKCE and keeps no secret in the app.</li>
            <li>Press Sign in. Spotify results are catalogue links only: Spotify audio cannot be played or used for visuals inside Sonora.</li>
          </ol>
        }
      >
        <Row label="Account">
          <button type="button" className="btn small" disabled={!find("spotify")?.configured || !b} onClick={() => void (b as NonNullable<typeof b>).spotifyConnect().then((r) => { toast(r.ok ? "Signed in to Spotify." : (r.error ?? "Sign-in failed.")); void refreshVault(); })}>Sign in</button>
          <button type="button" className="btn small ghost" disabled={!find("spotify")?.signedIn || !b} onClick={() => void (b as NonNullable<typeof b>).spotifyDisconnect().then(() => { toast("Signed out of Spotify."); void refreshVault(); })}>Sign out</button>
        </Row>
      </SecretField>
      <Section title="What each source can do" note="Only what is built and allowed is switched on.">
        <div className="table-wrap">
          <table className="matrix">
            <thead><tr><th>Source</th><th>Search</th><th>Playback in Sonora</th><th>Lyric visuals</th><th>Note</th></tr></thead>
            <tbody>
              {MATRIX.map((m) => (
                <tr key={m.id}><td>{m.name}</td><td>{m.search}</td><td>{m.play}</td><td>{m.visuals}</td><td>{m.note}</td></tr>
              ))}
            </tbody>
          </table>
        </div>
      </Section>
    </>
  );
}

// --- Updates --------------------------------------------------------------------------------------------------------------------

const UPDATE_TEXT: Record<UpdateState["status"], string> = { idle: "Not checked yet this session.", checking: "Checking…", available: "A new version is available.", "not-available": "You have the newest version.", downloading: "Downloading…", downloaded: "Ready to install.", error: "The last check failed." };

export function UpdatesPanel() {
  const [u, setU] = useState<UpdateState | null>(null);
  const b = getBridge();
  useEffect(() => {
    if (!b) return;
    void b.updateState().then(setU);
    return b.onUpdate(setU);
  }, []);
  if (!b || !u) return <Section title="Updates"><p className="note">Updates work only in the installed desktop app.</p></Section>;
  return (
    <Section title="Updates" note="Sonora looks for new builds on its own download page and checks each download's fingerprint before installing. Your keys, library, playlists and settings are stored outside the program files and are not touched by an update.">
      <Row label="Version"><span>Installed {u.currentVersion}{u.latestVersion ? ` · newest ${u.latestVersion}` : ""}</span></Row>
      <Row label="Channel"><span>Stable (the only channel: no beta builds are published)</span></Row>
      <Row label="Status"><span className={`pill ${u.status === "error" ? "bad" : u.status === "available" || u.status === "downloaded" ? "good" : ""}`}>{u.supported ? UPDATE_TEXT[u.status] : "Not available here"}</span></Row>
      {!u.supported && u.reason ? <p className="note">{u.reason}</p> : null}
      {u.error ? <p className="status error">{u.error}</p> : null}
      {u.status === "downloading" ? <Row label="Download"><progress max={100} value={u.progressPercent ?? 0} /><span className="value">{u.progressPercent ?? 0}%</span></Row> : null}
      {u.releaseNotes ? <Row label="What's new"><span className="note">{u.releaseNotes}</span></Row> : null}
      <Row label="Last checked"><span>{when(u.lastCheckedAt)}</span></Row>
      <ToggleRow label="Check automatically" hint="At start and every few hours" value={u.prefs.autoCheck} onChange={(v) => void b.updatePrefs({ autoCheck: v }).then(setU)} />
      <ToggleRow label="Download automatically" hint="Otherwise you choose when to download" value={u.prefs.autoDownload} onChange={(v) => void b.updatePrefs({ autoDownload: v }).then(setU)} />
      <Row label="Actions">
        <button type="button" className="btn small" disabled={!u.supported || u.status === "checking" || u.status === "downloading"} onClick={() => void b.updateCheck().then((s) => s && setU(s))}>Check now</button>
        <button type="button" className="btn small ghost" disabled={u.status !== "available"} onClick={() => void b.updateDownload().then((s) => s && setU(s))}>Download</button>
        <button type="button" className="btn small" disabled={u.status !== "downloaded"} onClick={() => void b.updateInstall()}>Restart to install</button>
      </Row>
    </Section>
  );
}

// --- Audio ----------------------------------------------------------------------------------------------------------------------

export function AudioPanel() {
  const s = useStore(settingsStore);
  const eq = s.eq;
  const all = [...EQ_PRESETS, ...s.customPresets];
  const setEq = (p: Partial<typeof eq>) => {
    const gains = p.gains ?? eq.gains;
    settings.set({ eq: { ...eq, ...p, gains, presetId: p.presetId ?? matchPreset(gains, all) } });
  };
  return (
    <Section title="Audio" note="The equalizer and the spectrum work on songs from your folders. Deezer previews play directly and cannot pass through them. Crossfade, gapless playback, playback speed, ReplayGain and output-device choice are not built yet.">
      <ToggleRow label="Read the audio for the spectrum and equalizer" hint="Turn off to play files directly if you ever hear a problem" value={s.audioAnalysis} onChange={(v) => settings.set({ audioAnalysis: v })} />
      <ToggleRow label="Equalizer" value={eq.enabled} onChange={(v) => setEq({ enabled: v })} />
      <Row label="Preset">
        <div className="chips">
          {all.map((p) => (
            <button key={p.id} type="button" className={`chip ${eq.presetId === p.id ? "active" : ""}`} onClick={() => setEq({ gains: [...p.gains], presetId: p.id, enabled: true })}>{p.name}</button>
          ))}
          <button type="button" className="chip" onClick={() => void askText("Name this preset", "", "Save").then((n) => {
            if (!n) return;
            settings.set({ customPresets: [...s.customPresets.filter((c) => c.name !== n), { id: `custom-${Date.now()}`, name: n.slice(0, 30), gains: [...eq.gains], custom: true as const }].slice(-30) });
            toast(`Saved preset “${n}”.`);
          })}>Save as preset…</button>
          {s.customPresets.length > 0 ? <button type="button" className="chip" onClick={() => settings.set({ customPresets: [] })}>Delete my presets</button> : null}
        </div>
      </Row>
      {EQ_BANDS_HZ.map((hz, i) => (
        <SliderRow key={hz} label={hz >= 1000 ? `${hz / 1000} kHz` : `${hz} Hz`} value={eq.gains[i] ?? 0} min={EQ_MIN_DB} max={EQ_MAX_DB} step={0.5} onChange={(v) => setEq({ gains: eq.gains.map((g, j) => (j === i ? v : g)) })} format={(v) => `${v > 0 ? "+" : ""}${v} dB`} />
      ))}
      <SliderRow label="Balance" value={eq.balance} min={-1} max={1} step={0.05} onChange={(v) => setEq({ balance: v })} format={(v) => (v === 0 ? "centre" : v < 0 ? `${Math.round(-v * 100)}% left` : `${Math.round(v * 100)}% right`)} />
      <SliderRow label="Spectrum bars" value={s.visualizer.bars} min={16} max={96} step={8} onChange={(v) => settings.set({ visualizer: { ...s.visualizer, bars: v } })} />
      <SliderRow label="Spectrum sensitivity" value={s.visualizer.sensitivity} min={0.5} max={2} step={0.1} onChange={(v) => settings.set({ visualizer: { ...s.visualizer, sensitivity: v } })} format={(v) => `${v.toFixed(1)}×`} />
    </Section>
  );
}

// --- Look -----------------------------------------------------------------------------------------------------------------------

const ACCENTS = ["#8fb0ff", "#e6d3a3", "#7fe3c4", "#ffb36b", "#ff6bd6", "#c4a1ff", "#ff7a8a", "#ffd86b"];

export function LookPanel() {
  const s = useStore(settingsStore);
  return (
    <Section title="Colors and layout">
      <ToggleRow label="Take the accent color from the cover art" hint="Works for covers inside your music files" value={s.dynamicAccent} onChange={(v) => settings.set({ dynamicAccent: v })} />
      <Row label="Accent color" hint={s.dynamicAccent ? "The cover's color is used while a song plays" : "Overrides the theme's accent"}>
        <div className="swatches">
          <button type="button" className={`chip ${s.accentOverride === "" ? "active" : ""}`} onClick={() => settings.set({ accentOverride: "" })}>Theme</button>
          {ACCENTS.map((c) => (
            <button key={c} type="button" className={`swatch ${s.accentOverride === c ? "on" : ""}`} style={{ background: c }} aria-label={`Accent ${c}`} aria-pressed={s.accentOverride === c} onClick={() => settings.set({ accentOverride: c })} />
          ))}
          <input type="color" aria-label="Custom accent color" value={s.accentOverride || "#8fb0ff"} onChange={(e) => settings.set({ accentOverride: e.target.value })} />
        </div>
      </Row>
      <SliderRow label="Cover glow behind Now Playing" value={s.artworkGlow} min={0} max={1} step={0.05} onChange={(v) => settings.set({ artworkGlow: v })} format={(v) => (v === 0 ? "off" : `${Math.round(v * 100)}%`)} />
      <ToggleRow label="Compact sidebar" hint="Icons only" value={s.sidebarCompact} onChange={(v) => settings.set({ sidebarCompact: v })} />
      <ToggleRow label="Notifications" hint="Short messages for things like added songs and sleep timer" value={s.notifications} onChange={(v) => settings.set({ notifications: v })} />
    </Section>
  );
}
