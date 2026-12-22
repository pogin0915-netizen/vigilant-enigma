import type { Track } from "@/core/providers/types";
import { getBridge } from "@/shared/bridge";
import { useEffect, useState } from "react";

const cache = new Map<string, string | null>();
const pending = new Map<string, Promise<string | null>>();

/** The cover for a track: cover art read from the file for local songs, the service's picture for others. */
export function coverFor(track: Track): Promise<string | null> {
  if (track.provider !== "local") return Promise.resolve(track.artworkUrl ?? null);
  const hit = cache.get(track.id);
  if (hit !== undefined) return Promise.resolve(hit);
  let p = pending.get(track.id);
  if (!p) {
    const b = getBridge();
    p = (b ? b.coverFor(track.providerTrackId) : Promise.resolve(null))
      .catch(() => null)
      .then((c) => {
        cache.set(track.id, c);
        if (cache.size > 150) cache.delete(cache.keys().next().value as string);
        pending.delete(track.id);
        return c;
      });
    pending.set(track.id, p);
  }
  return p;
}

export function useCover(track: Track | undefined): string | null {
  const [src, setSrc] = useState<string | null>(track && track.provider !== "local" ? (track.artworkUrl ?? null) : null);
  useEffect(() => {
    let live = true;
    setSrc(track && track.provider !== "local" ? (track.artworkUrl ?? null) : (cache.get(track?.id ?? "") ?? null));
    if (track) void coverFor(track).then((c) => live && setSrc(c));
    return () => {
      live = false;
    };
  }, [track?.id]);
  return src;
}

/** The most vivid average colour of a picture, or undefined if it cannot be read (pictures from other servers cannot). */
export async function dominantColor(src: string): Promise<string | undefined> {
  try {
    const img = new Image();
    img.src = src;
    await img.decode();
    const c = document.createElement("canvas");
    c.width = c.height = 24;
    const g = c.getContext("2d", { willReadFrequently: true });
    if (!g) return undefined;
    g.drawImage(img, 0, 0, 24, 24);
    const d = g.getImageData(0, 0, 24, 24).data;
    let best: [number, number, number] | undefined;
    let bestScore = 0;
    let r = 0, gr = 0, b = 0, n = 0;
    for (let i = 0; i < d.length; i += 4) {
      const R = d[i] as number, G = d[i + 1] as number, B = d[i + 2] as number;
      const mx = Math.max(R, G, B), mn = Math.min(R, G, B);
      const sat = mx === 0 ? 0 : (mx - mn) / mx;
      const score = sat * (mx / 255) * (mx < 40 ? 0.2 : 1);
      r += R; gr += G; b += B; n++;
      if (score > bestScore) { bestScore = score; best = [R, G, B]; }
    }
    const pick = bestScore > 0.15 && best ? best : ([r / n, gr / n, b / n] as [number, number, number]);
    // lift very dark colours so they stay readable on a dark background
    const lift = Math.max(pick[0], pick[1], pick[2]) < 110 ? 110 / Math.max(1, Math.max(pick[0], pick[1], pick[2])) : 1;
    return "#" + pick.map((v) => Math.min(255, Math.round(v * lift)).toString(16).padStart(2, "0")).join("");
  } catch {
    return undefined;
  }
}
