import { EQ_BANDS_HZ, type EqSettings } from "@/core/audio/eq";
import { createStore } from "./store";

/**
 * The audio path for files on this PC:  player -> 5 equalizer bands -> stereo balance -> analyser -> speakers.
 * The analyser is what the spectrum display reads, so the visuals follow the real audio. Sources that cannot pass through it
 * (Deezer previews) play directly and the screens say the spectrum is unavailable for them.
 */
export const graphStore = createStore<{ active: boolean; reason: string }>({ active: false, reason: "Nothing is playing." });

class AudioGraph {
  private ctx: AudioContext | undefined;
  private filters: BiquadFilterNode[] = [];
  private panner: StereoPannerNode | undefined;
  private analyser: AnalyserNode | undefined;
  private source: MediaElementAudioSourceNode | undefined;
  private owner: object | undefined;
  private bins = new Uint8Array(0);
  private wave = new Uint8Array(0);
  private eq: EqSettings | undefined;

  private ensure(): AudioContext {
    if (this.ctx) return this.ctx;
    const ctx = new AudioContext({ latencyHint: "playback" });
    this.filters = EQ_BANDS_HZ.map((hz, i) => {
      const f = ctx.createBiquadFilter();
      f.type = i === 0 ? "lowshelf" : i === EQ_BANDS_HZ.length - 1 ? "highshelf" : "peaking";
      f.frequency.value = hz;
      f.Q.value = 1;
      f.gain.value = 0;
      return f;
    });
    this.panner = ctx.createStereoPanner();
    this.analyser = ctx.createAnalyser();
    this.analyser.fftSize = 2048;
    this.analyser.smoothingTimeConstant = 0.55;
    this.bins = new Uint8Array(this.analyser.frequencyBinCount);
    this.wave = new Uint8Array(this.analyser.fftSize);
    let node: AudioNode = this.filters[0] as BiquadFilterNode;
    for (const f of this.filters.slice(1)) {
      node.connect(f);
      node = f;
    }
    node.connect(this.panner);
    this.panner.connect(this.analyser);
    this.analyser.connect(ctx.destination);
    this.ctx = ctx;
    if (this.eq) this.applyEq(this.eq);
    return ctx;
  }

  /** Route an audio element through the graph. `owner` identifies the backend so only it can detach. */
  attach(el: HTMLAudioElement, owner: object): void {
    const ctx = this.ensure();
    this.detachSource();
    this.source = ctx.createMediaElementSource(el);
    this.source.connect(this.filters[0] as BiquadFilterNode);
    this.owner = owner;
    graphStore.set({ active: true, reason: "" });
  }

  detach(owner: object, reason: string): void {
    if (this.owner !== owner) return;
    this.detachSource();
    this.owner = undefined;
    graphStore.set({ active: false, reason });
  }

  private detachSource(): void {
    try {
      this.source?.disconnect();
    } catch {
      // already disconnected
    }
    this.source = undefined;
  }

  async resume(): Promise<void> {
    if (this.ctx && this.ctx.state === "suspended") await this.ctx.resume().catch(() => undefined);
  }

  applyEq(eq: EqSettings): void {
    this.eq = eq;
    if (!this.ctx) return;
    this.filters.forEach((f, i) => {
      f.gain.value = eq.enabled ? (eq.gains[i] ?? 0) : 0;
    });
    if (this.panner) this.panner.pan.value = eq.enabled ? eq.balance : 0;
  }

  /** Current frequency magnitudes (0..255), or undefined when no audio is routed through the graph. */
  frequency(): { bins: Uint8Array; sampleRate: number; fftSize: number } | undefined {
    if (!this.ctx || !this.analyser || !this.source) return undefined;
    this.analyser.getByteFrequencyData(this.bins);
    return { bins: this.bins, sampleRate: this.ctx.sampleRate, fftSize: this.analyser.fftSize };
  }

  waveform(): Uint8Array | undefined {
    if (!this.ctx || !this.analyser || !this.source) return undefined;
    this.analyser.getByteTimeDomainData(this.wave);
    return this.wave;
  }
}

export const audioGraph = new AudioGraph();
