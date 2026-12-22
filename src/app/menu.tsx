import { useEffect, useRef, useState } from "react";
import { toastStore } from "./collections";
import { createStore, useStore } from "./store";

export interface MenuItem {
  label: string;
  onClick?: () => void;
  disabled?: boolean;
  danger?: boolean;
  separator?: boolean;
}

const menuStore = createStore<{ open: { x: number; y: number; items: MenuItem[] } | undefined }>({ open: undefined });

export function openMenu(e: { clientX: number; clientY: number; preventDefault(): void }, items: MenuItem[]): void {
  e.preventDefault();
  menuStore.set({ open: { x: e.clientX, y: e.clientY, items: items.filter((i) => i.separator || i.label) } });
}

export function openMenuAt(el: HTMLElement, items: MenuItem[]): void {
  const r = el.getBoundingClientRect();
  menuStore.set({ open: { x: r.left, y: r.bottom + 4, items } });
}

export function MenuHost() {
  const { open } = useStore(menuStore);
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState({ x: 0, y: 0 });
  useEffect(() => {
    if (!open) return;
    const close = () => menuStore.set({ open: undefined });
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") close();
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        e.preventDefault();
        const btns = [...(ref.current?.querySelectorAll<HTMLButtonElement>("button:not(:disabled)") ?? [])];
        const i = btns.indexOf(document.activeElement as HTMLButtonElement);
        btns[(i + (e.key === "ArrowDown" ? 1 : -1) + btns.length) % btns.length]?.focus();
      }
    };
    window.addEventListener("click", close);
    window.addEventListener("blur", close);
    window.addEventListener("keydown", key);
    window.addEventListener("resize", close);
    return () => {
      window.removeEventListener("click", close);
      window.removeEventListener("blur", close);
      window.removeEventListener("keydown", key);
      window.removeEventListener("resize", close);
    };
  }, [open]);
  useEffect(() => {
    if (!open || !ref.current) return;
    const r = ref.current.getBoundingClientRect();
    setPos({ x: Math.max(4, Math.min(open.x, window.innerWidth - r.width - 4)), y: Math.max(4, Math.min(open.y, window.innerHeight - r.height - 4)) });
    ref.current.querySelector<HTMLButtonElement>("button:not(:disabled)")?.focus();
  }, [open]);
  if (!open) return null;
  return (
    <div className="menu" role="menu" ref={ref} style={{ left: pos.x, top: pos.y }} onClick={(e) => e.stopPropagation()}>
      {open.items.map((it, i) =>
        it.separator ? (
          <hr key={i} />
        ) : (
          <button key={i} type="button" role="menuitem" disabled={it.disabled} className={it.danger ? "danger" : ""} onClick={() => { menuStore.set({ open: undefined }); it.onClick?.(); }}>
            {it.label}
          </button>
        ),
      )}
    </div>
  );
}

// --- a small text prompt (window.prompt does not exist in the desktop shell) ----------------------------------------------

const promptStore = createStore<{ req: { title: string; initial: string; confirm: string; resolve: (v: string | null) => void } | undefined }>({ req: undefined });

export const askText = (title: string, initial = "", confirm = "Save"): Promise<string | null> => new Promise((resolve) => promptStore.set({ req: { title, initial, confirm, resolve } }));

export function PromptHost() {
  const { req } = useStore(promptStore);
  const [v, setV] = useState("");
  useEffect(() => {
    if (req) setV(req.initial);
  }, [req]);
  if (!req) return null;
  const done = (val: string | null) => {
    promptStore.set({ req: undefined });
    req.resolve(val);
  };
  return (
    <div className="scrim" onMouseDown={() => done(null)}>
      <form className="dialog" role="dialog" aria-modal="true" aria-label={req.title} onMouseDown={(e) => e.stopPropagation()} onSubmit={(e) => { e.preventDefault(); done(v.trim() === "" ? null : v); }}>
        <h2>{req.title}</h2>
        <input className="text" autoFocus value={v} onChange={(e) => setV(e.target.value)} onKeyDown={(e) => e.key === "Escape" && done(null)} maxLength={80} />
        <div className="row-actions">
          <button type="submit" className="btn" disabled={v.trim() === ""}>{req.confirm}</button>
          <button type="button" className="btn ghost" onClick={() => done(null)}>Cancel</button>
        </div>
      </form>
    </div>
  );
}

export function ToastHost() {
  const t = useStore(toastStore);
  const [shown, setShown] = useState("");
  useEffect(() => {
    if (!t.text) return;
    setShown(t.text);
    const h = setTimeout(() => setShown(""), 3200);
    return () => clearTimeout(h);
  }, [t.id, t.text]);
  return shown ? <div className="toast" role="status">{shown}</div> : null;
}
