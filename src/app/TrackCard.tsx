import type { Track } from "@/core/providers/types";
import { trackMenu } from "./actions";
import { useCover } from "./cover";
import { openMenu } from "./menu";
import { Icon } from "./ui";

export function TrackCard({ track, onPlay }: { track: Track; onPlay: () => void }) {
  const src = useCover(track);
  return (
    <button type="button" className="card" onClick={onPlay} onContextMenu={(e) => openMenu(e, trackMenu([track]))} title={`${track.title} - ${track.artists.join(", ")}`}>
      <span className="card-art">{src ? <img src={src} alt="" loading="lazy" /> : <Icon name="note" />}</span>
      <strong>{track.title}</strong>
      <small>{track.artists.join(", ") || "Unknown artist"}</small>
    </button>
  );
}
