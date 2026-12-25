import { useEffect, useRef, useState, type FocusEvent, type ReactNode } from "react";
import { Orb } from "./Agent";
import { Icon } from "./common";

type HeaderProps = {
  /** Short status of where this page runs. */
  chip: ReactNode;
  /** The centre control: studio stages, or the links between the studio and the labs. */
  nav: ReactNode;
  /** Everything secondary lives here. `close` shuts the menu after an item has done its work. */
  menu: (close: () => void) => ReactNode;
  onMenuClose?: () => void;
};

/** Floating header shared by both pages: brand orb, centre control, status and one menu. */
export function Header({ chip, nav, menu, onMenuClose }: HeaderProps) {
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);

  function close(refocus = false) {
    setOpen(false);
    onMenuClose?.();
    if (refocus) button.current?.focus();
  }

  useEffect(() => {
    if (!open) return;
    const outside = (event: PointerEvent) => {
      const target = event.target as Node;
      if (!panel.current?.contains(target) && !button.current?.contains(target)) close();
    };
    const key = (event: KeyboardEvent) => { if (event.key === "Escape") close(true); };
    document.addEventListener("pointerdown", outside);
    document.addEventListener("keydown", key);
    panel.current?.querySelector<HTMLElement>("a[href], button, select, input")?.focus({ preventScroll: true });
    return () => { document.removeEventListener("pointerdown", outside); document.removeEventListener("keydown", key); };
  }, [open]);

  useTouchFeel();

  function leave(event: FocusEvent) {
    const next = event.relatedTarget as Node | null;
    if (next && !panel.current?.contains(next) && !button.current?.contains(next)) close();
  }

  return <>
    <header className="topbar">
      <div className="brand"><Orb size="mini" /><span className="wordmark">Skill Compiler</span></div>
      {nav}
      <div className="topbar-end">
        <span className="status-chip"><i /><span>{chip}</span></span>
        <button ref={button} type="button" className="menu-button" aria-haspopup="dialog" aria-expanded={open}
          aria-controls="app-menu" onClick={() => open ? close() : setOpen(true)}>
          <Icon name={open ? "close" : "menu"} /><span className="sr-only">Menu</span>
        </button>
      </div>
    </header>
    <div ref={panel} id="app-menu" role="dialog" aria-label="Menu" className={open ? "menu open" : "menu"} inert={!open} onBlur={leave}>
      {menu(() => close())}
    </div>
  </>;
}

type ToastProps = { notice: string; sticky: boolean; onDismiss: () => void };

/** Notices leave on their own after a few seconds, unless they report a problem or the person is reading them. */
export function Toast(props: ToastProps) {
  return props.notice ? <Notice key={props.notice} {...props} /> : null;
}

function Notice({ notice, sticky, onDismiss }: ToastProps) {
  const [held, setHeld] = useState(false);
  useEffect(() => {
    if (sticky || held) return;
    const timer = setTimeout(onDismiss, 4000);
    return () => clearTimeout(timer);
  }, [sticky, held, onDismiss]);
  return <div className="toast" onPointerEnter={() => setHeld(true)} onPointerLeave={() => setHeld(false)}
    onFocus={() => setHeld(true)} onBlur={() => setHeld(false)}>
    <p role="status" className="notice">{notice}</p>
    <button type="button" className="icon-button" aria-label="Dismiss notice" onClick={onDismiss}><Icon name="close" /></button>
  </div>;
}

/** A short tap on phones for primary actions, and cards that lean toward a fine pointer. */
function useTouchFeel() {
  useEffect(() => {
    const tap = (event: MouseEvent) => {
      if ((event.target as Element).closest?.(".btn.primary") && "vibrate" in navigator) navigator.vibrate(8);
    };
    document.addEventListener("click", tap);
    const fine = matchMedia("(hover: hover) and (pointer: fine)").matches && !matchMedia("(prefers-reduced-motion: reduce)").matches;
    let last: HTMLElement | null = null;
    const tilt = (event: PointerEvent) => {
      const card = (event.target as Element).closest?.<HTMLElement>("[data-tilt]") ?? null;
      if (last && last !== card) for (const name of ["--rx", "--ry", "--gx", "--gy"]) last.style.removeProperty(name);
      last = card;
      if (!card) return;
      const box = card.getBoundingClientRect();
      const x = (event.clientX - box.left) / box.width, y = (event.clientY - box.top) / box.height;
      card.style.setProperty("--ry", ((x - .5) * 7).toFixed(2) + "deg");
      card.style.setProperty("--rx", ((.5 - y) * 7).toFixed(2) + "deg");
      card.style.setProperty("--gx", (x * 100).toFixed(1) + "%");
      card.style.setProperty("--gy", (y * 100).toFixed(1) + "%");
    };
    if (fine) document.addEventListener("pointermove", tilt, { passive: true });
    return () => { document.removeEventListener("click", tap); document.removeEventListener("pointermove", tilt); };
  }, []);
}
