import type { ReactNode } from "react";

export function Section({ title, children, note }: { title: string; children: ReactNode; note?: string }) {
  return (
    <section className="section">
      <h2>{title}</h2>
      {note ? <p className="note">{note}</p> : null}
      <div className="section-body">{children}</div>
    </section>
  );
}

export function Row({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <div className="row">
      <div className="row-label">
        <span>{label}</span>
        {hint ? <small>{hint}</small> : null}
      </div>
      <div className="row-control">{children}</div>
    </div>
  );
}

/** A slider over a real range; `format` shows the current value. */
export function SliderRow({ label, hint, value, min, max, step, onChange, format }: { label: string; hint?: string; value: number; min: number; max: number; step: number; onChange: (v: number) => void; format?: (v: number) => string }) {
  return (
    <Row label={label} {...(hint ? { hint } : {})}>
      <input type="range" aria-label={label} min={min} max={max} step={step} value={value} onChange={(e) => onChange(Number(e.target.value))} />
      <span className="value">{format ? format(value) : String(value)}</span>
    </Row>
  );
}

export function ToggleRow({ label, hint, value, onChange }: { label: string; hint?: string; value: boolean; onChange: (v: boolean) => void }) {
  return (
    <Row label={label} {...(hint ? { hint } : {})}>
      <button type="button" role="switch" aria-checked={value} aria-label={label} className={`switch ${value ? "on" : ""}`} onClick={() => onChange(!value)}>
        <span />
      </button>
    </Row>
  );
}

export function ChoiceRow<T extends string | number>({ label, hint, options, value, onChange }: { label: string; hint?: string; options: readonly { id: T; label: string }[]; value: T; onChange: (v: T) => void }) {
  return (
    <Row label={label} {...(hint ? { hint } : {})}>
      <div className="chips">
        {options.map((o) => (
          <button key={String(o.id)} type="button" className={`chip ${o.id === value ? "active" : ""}`} aria-pressed={o.id === value} onClick={() => onChange(o.id)}>
            {o.label}
          </button>
        ))}
      </div>
    </Row>
  );
}

export const fmtTime = (ms: number): string => {
  const s = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
};

export function Icon({ name }: { name: "play" | "pause" | "prev" | "next" | "shuffle" | "repeat" | "repeat-one" | "volume" | "fullscreen" | "library" | "lyrics" | "settings" | "folder" | "refresh" | "close" | "home" | "search" | "playlist" | "note" | "queue" | "heart" | "heart-on" | "plus" | "dots" | "up" | "down" | "trash" | "link" | "sidebar" | "left" | "right" }) {
  const p: Record<string, string> = {
    play: "M8 5v14l11-7z",
    pause: "M6 5h4v14H6zM14 5h4v14h-4z",
    prev: "M6 6h2v12H6zM9.5 12 18 6v12z",
    next: "M16 6h2v12h-2zM6 18V6l8.5 6z",
    shuffle: "M16 3h5v5l-2-2-4.6 4.6-1.4-1.4L17.6 4.6zM3 7h4.6l7 7H21v2h-7.4l-7-7H3zM3 15h3.6l2.4-2.4 1.4 1.4L7.4 17H3zM14.4 14.4l1.4-1.4L19 16.4 21 14.4V20h-5.6l2-2z",
    repeat: "M7 7h10v3l4-4-4-4v3H5v6h2zM17 17H7v-3l-4 4 4 4v-3h12v-6h-2z",
    "repeat-one": "M7 7h10v3l4-4-4-4v3H5v6h2zM17 17H7v-3l-4 4 4 4v-3h12v-6h-2zM11 9.5h1.5v5H11v-3.5l-1 .5v-1.2z",
    volume: "M4 9v6h4l5 4V5L8 9zM16 8.5a4.5 4.5 0 0 1 0 7v-7z",
    fullscreen: "M4 4h6v2H6v4H4zM14 4h6v6h-2V6h-4zM4 14h2v4h4v2H4zM18 14h2v6h-6v-2h4z",
    library: "M4 4h3v16H4zM9 4h3v16H9zM14.3 5.2l2.9-.8 3.3 15.5-2.9.8z",
    lyrics: "M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8zM18 15l.9 2.1L21 18l-2.1.9L18 21l-.9-2.1L15 18l2.1-.9z",
    settings: "M19.4 13a7.9 7.9 0 0 0 0-2l2-1.6-2-3.4-2.4 1a7.6 7.6 0 0 0-1.7-1L15 3.5h-4l-.4 2.5a7.6 7.6 0 0 0-1.7 1l-2.4-1-2 3.4 2 1.6a7.9 7.9 0 0 0 0 2l-2 1.6 2 3.4 2.4-1c.5.4 1.1.7 1.7 1l.4 2.5h4l.4-2.5c.6-.3 1.2-.6 1.7-1l2.4 1 2-3.4zM13 15.5a3.5 3.5 0 1 1 0-7 3.5 3.5 0 0 1 0 7z",
    folder: "M3 6h7l2 2h9v11H3z",
    refresh: "M17.6 6.4A8 8 0 1 0 20 12h-2a6 6 0 1 1-1.8-4.2L13 11h8V3z",
    close: "M6 6l12 12M18 6 6 18",
    home: "M12 3 3 11h2.5v9h4.5v-6h4v6h4.5v-9H21z",
    search: "M10.5 3a7.5 7.5 0 0 1 5.9 12.1l4.3 4.3-1.4 1.4-4.3-4.3A7.5 7.5 0 1 1 10.5 3zm0 2a5.5 5.5 0 1 0 0 11 5.5 5.5 0 0 0 0-11z",
    playlist: "M3 6h13v2H3zM3 11h13v2H3zM3 16h8v2H3zM18 10v6.3a2.5 2.5 0 1 0 2 2.4V13h2v-2z",
    note: "M9 3v11.3A3.5 3.5 0 1 0 11 17.5V7h6V3z",
    queue: "M3 6h14v2H3zM3 11h14v2H3zM3 16h9v2H3zM15 15l6 3.5-6 3.5z",
    heart: "M12 20.5 10.9 19.5C6.4 15.4 3.5 12.8 3.5 9.5 3.5 7 5.5 5 8 5c1.4 0 2.8.7 4 2 1.2-1.3 2.6-2 4-2 2.5 0 4.5 2 4.5 4.5 0 3.3-2.9 5.900-7.400 10zM12 18.300c3.800-3.400 6-5.500 6-8.800 0-1.400-1.100-2.500-2.500-2.500-1 0-2.100.6-3.100 2h-.8c-1-1.400-2.100-2-3.100-2-1.400 0-2.500 1.100-2.500 2.500 0 3.300 2.200 5.400 6 8.800z",
    "heart-on": "M12 20.5 10.900 19.500C6.400 15.400 3.500 12.800 3.500 9.500 3.500 7 5.500 5 8 5c1.400 0 2.800.7 4 2 1.200-1.300 2.600-2 4-2 2.500 0 4.500 2 4.500 4.500 0 3.300-2.900 5.900-7.400 10z",
    plus: "M11 5h2v6h6v2h-6v6h-2v-6H5v-2h6z",
    dots: "M5 10.500a1.500 1.500 0 1 1 0 3 1.500 1.500 0 0 1 0-3zM12 10.500a1.500 1.500 0 1 1 0 3 1.500 1.500 0 0 1 0-3zM19 10.500a1.500 1.500 0 1 1 0 3 1.500 1.500 0 0 1 0-3z",
    up: "M12 7l6 7H6z",
    down: "M12 17 6 10h12z",
    trash: "M8 4h8l1 2h4v2H3V6h4zM5 9h14l-1 11H6z",
    link: "M10 6H6a3 3 0 0 0-3 3v9a3 3 0 0 0 3 3h9a3 3 0 0 0 3-3v-4h-2v4a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1h4zM14 3h7v7h-2V6.400l-8.300 8.300-1.400-1.400L17.600 5H14z",
    left: "M15.500 5 8.500 12l7 7-1.500 1.500L5.500 12 14 3.500z",
    right: "M8.500 5l7 7-7 7 1.500 1.500L18.500 12 10 3.500z",
    sidebar: "M4 5h16v14H4zm2 2v10h3V7zm5 0v10h7V7z",
  };
  const stroke = name === "close";
  return (
    <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
      <path d={p[name]} fill={stroke ? "none" : "currentColor"} stroke={stroke ? "currentColor" : "none"} strokeWidth="2" strokeLinecap="round" />
    </svg>
  );
}
