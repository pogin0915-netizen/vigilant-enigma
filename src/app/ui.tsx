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

export function Icon({ name }: { name: "play" | "pause" | "prev" | "next" | "shuffle" | "repeat" | "repeat-one" | "volume" | "fullscreen" | "library" | "lyrics" | "settings" | "folder" | "refresh" | "close" }) {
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
  };
  const stroke = name === "close";
  return (
    <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
      <path d={p[name]} fill={stroke ? "none" : "currentColor"} stroke={stroke ? "currentColor" : "none"} strokeWidth="2" strokeLinecap="round" />
    </svg>
  );
}
