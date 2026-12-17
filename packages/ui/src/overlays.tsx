import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { Check, ChevronRight } from "lucide-react";

/* ------------------------------------------------------------------ */
/* Tiny external store helper                                          */
/* ------------------------------------------------------------------ */

function createStore<T>(initial: T) {
  let value = initial;
  const subs = new Set<() => void>();
  return {
    get: () => value,
    set: (next: T) => {
      value = next;
      subs.forEach((s) => s());
    },
    subscribe: (fn: () => void) => {
      subs.add(fn);
      return () => subs.delete(fn);
    },
  };
}

export function cx(...parts: Array<string | false | null | undefined>): string {
  return parts.filter(Boolean).join(" ");
}

/* ------------------------------------------------------------------ */
/* Menu — Obsidian's right-click / dropdown menu                       */
/* ------------------------------------------------------------------ */

export type MenuItem =
  | {
      title: string;
      icon?: ReactNode;
      onClick?: () => void;
      checked?: boolean;
      disabled?: boolean;
      warning?: boolean;
      hotkey?: string;
      /** Items of a submenu that opens to the right on hover. */
      submenu?: MenuItem[];
    }
  | { separator: true }
  | { heading: string };

interface MenuState {
  x: number;
  y: number;
  items: MenuItem[];
  onClose?: () => void;
}

const menuStore = createStore<MenuState | null>(null);

/** Open a menu at a screen point. Only one menu is open at a time (like Obsidian). */
export function openMenu(at: { x: number; y: number }, items: MenuItem[], onClose?: () => void) {
  menuStore.get()?.onClose?.();
  menuStore.set({ ...at, items, onClose });
}

export function closeMenu() {
  const cur = menuStore.get();
  if (!cur) return;
  menuStore.set(null);
  cur.onClose?.();
}

export function isMenuOpen() {
  return menuStore.get() !== null;
}

function MenuView({ state }: { state: MenuState }) {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState({ x: state.x, y: state.y });
  const actionable = state.items
    .map((it, i) => (!("title" in it) || it.disabled ? -1 : i))
    .filter((i) => i >= 0);
  const [sel, setSel] = useState(-1);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    let x = state.x;
    let y = state.y;
    if (x + r.width > window.innerWidth - 4) x = Math.max(4, window.innerWidth - r.width - 4);
    if (y + r.height > window.innerHeight - 4) y = Math.max(4, state.y - r.height);
    setPos({ x, y });
  }, [state]);

  useEffect(() => {
    const onDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) closeMenu();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        closeMenu();
      } else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        e.preventDefault();
        e.stopPropagation();
        if (!actionable.length) return;
        const at = actionable.indexOf(sel);
        const next = e.key === "ArrowDown" ? (at + 1) % actionable.length : (at - 1 + actionable.length) % actionable.length;
        setSel(actionable[at === -1 && e.key === "ArrowUp" ? actionable.length - 1 : next]);
      } else if (e.key === "Enter" && sel >= 0) {
        e.preventDefault();
        e.stopPropagation();
        const it = state.items[sel];
        if (it && "title" in it && it.submenu) return;
        closeMenu();
        if (it && "title" in it) it.onClick?.();
      }
    };
    const onBlur = () => closeMenu();
    window.addEventListener("mousedown", onDown, true);
    window.addEventListener("keydown", onKey, true);
    window.addEventListener("blur", onBlur);
    window.addEventListener("resize", onBlur);
    return () => {
      window.removeEventListener("mousedown", onDown, true);
      window.removeEventListener("keydown", onKey, true);
      window.removeEventListener("blur", onBlur);
      window.removeEventListener("resize", onBlur);
    };
  }, [state, sel, actionable]);

  const [sub, setSub] = useState<{ index: number; x: number; y: number } | null>(null);

  return (
    <div className="menu" ref={ref} style={{ left: pos.x, top: pos.y }} onContextMenu={(e) => e.preventDefault()} role="menu">
      <MenuItems
        items={state.items}
        sel={sel}
        setSel={setSel}
        openSub={sub?.index ?? -1}
        onSubmenu={(index, el) => {
          if (index < 0 || !el) return setSub(null);
          const r = el.getBoundingClientRect();
          setSub({ index, x: r.right + 2, y: r.top - 5 });
        }}
      />
      {sub && (() => {
        const it = state.items[sub.index];
        return it && "title" in it && it.submenu ? <SubMenu items={it.submenu} at={sub} /> : null;
      })()}
    </div>
  );
}

function MenuItems(props: {
  items: MenuItem[];
  sel: number;
  setSel: (i: number) => void;
  openSub: number;
  onSubmenu: (index: number, el: HTMLElement | null) => void;
}) {
  const { items, sel, setSel, openSub, onSubmenu } = props;
  return (
    <>
      {items.map((it, i) =>
        "separator" in it ? (
          <div key={i} className="menu-separator" />
        ) : "heading" in it ? (
          <div key={i} className="menu-heading">
            {it.heading}
          </div>
        ) : (
          <div
            key={i}
            role="menuitem"
            aria-haspopup={it.submenu ? "menu" : undefined}
            className={cx(
              "menu-item",
              it.disabled && "is-disabled",
              it.warning && "is-warning",
              (sel === i || openSub === i) && "is-selected",
              it.submenu && "has-submenu",
            )}
            onMouseEnter={(e) => {
              setSel(i);
              onSubmenu(it.submenu ? i : -1, e.currentTarget);
            }}
            onMouseLeave={() => setSel(-1)}
            onClick={(e) => {
              if (it.submenu) return onSubmenu(i, e.currentTarget);
              closeMenu();
              it.onClick?.();
            }}
          >
            {it.icon !== undefined && <div className="menu-item-icon">{it.icon}</div>}
            <div className="menu-item-title">{it.title}</div>
            {it.hotkey && <div className="menu-item-hotkey">{it.hotkey}</div>}
            {it.checked && (
              <div className="menu-item-check">
                <Check size={14} />
              </div>
            )}
            {it.submenu && (
              <div className="menu-item-icon mod-submenu">
                <ChevronRight size={14} />
              </div>
            )}
          </div>
        ),
      )}
    </>
  );
}

/** A submenu: a second .menu beside its item, kept inside the parent so outside clicks still work. */
function SubMenu({ items, at }: { items: MenuItem[]; at: { x: number; y: number } }) {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState({ x: at.x, y: at.y });
  const [sel, setSel] = useState(-1);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    let { x, y } = at;
    if (x + r.width > window.innerWidth - 4) x = Math.max(4, at.x - r.width - (el.parentElement?.getBoundingClientRect().width ?? 0) - 4);
    if (y + r.height > window.innerHeight - 4) y = Math.max(4, window.innerHeight - r.height - 4);
    setPos({ x, y });
  }, [at]);
  return (
    <div className="menu mod-submenu" ref={ref} style={{ left: pos.x, top: pos.y }} role="menu">
      <MenuItems items={items} sel={sel} setSel={setSel} openSub={-1} onSubmenu={() => {}} />
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Confirm modal                                                       */
/* ------------------------------------------------------------------ */

interface ConfirmState {
  title: string;
  message: ReactNode;
  confirmText: string;
  warning: boolean;
  checkbox?: string;
  resolve: (r: { ok: boolean; checked: boolean }) => void;
}
const confirmStore = createStore<ConfirmState | null>(null);

export function openConfirm(opts: {
  title: string;
  message: ReactNode;
  confirmText?: string;
  warning?: boolean;
  checkbox?: string;
}): Promise<{ ok: boolean; checked: boolean }> {
  return new Promise((resolve) => {
    confirmStore.set({
      title: opts.title,
      message: opts.message,
      confirmText: opts.confirmText ?? "OK",
      warning: opts.warning ?? false,
      checkbox: opts.checkbox,
      resolve,
    });
  });
}

function ConfirmView({ state }: { state: ConfirmState }) {
  const [checked, setChecked] = useState(false);
  const okRef = useRef<HTMLButtonElement>(null);
  const done = (ok: boolean) => {
    confirmStore.set(null);
    state.resolve({ ok, checked });
  };
  useEffect(() => {
    okRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        done(false);
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  });
  return (
    <div className="modal-container">
      <div className="modal-bg" onClick={() => done(false)} />
      <div className="modal" role="dialog" aria-modal="true">
        <div className="modal-title">{state.title}</div>
        <div className="modal-content">{state.message}</div>
        <div className="modal-button-container">
          {state.checkbox && (
            <label className="modal-checkbox">
              <input type="checkbox" checked={checked} onChange={(e) => setChecked(e.target.checked)} />
              {state.checkbox}
            </label>
          )}
          <button ref={okRef} className={cx("mod-btn", state.warning ? "mod-warning" : "mod-cta")} onClick={() => done(true)}>
            {state.confirmText}
          </button>
          <button className="mod-btn" onClick={() => done(false)}>
            Cancel
          </button>
        </div>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Notices (toasts)                                                    */
/* ------------------------------------------------------------------ */

const noticeStore = createStore<Array<{ id: number; text: string }>>([]);
let noticeId = 0;

export function notice(text: string, ms = 4000) {
  const id = ++noticeId;
  noticeStore.set([...noticeStore.get(), { id, text }]);
  setTimeout(() => noticeStore.set(noticeStore.get().filter((n) => n.id !== id)), ms);
}

/* ------------------------------------------------------------------ */
/* Host                                                                */
/* ------------------------------------------------------------------ */

/** Render once near the app root. */
export function OverlayHost() {
  const menu = useSyncExternalStore(menuStore.subscribe, menuStore.get);
  const confirm = useSyncExternalStore(confirmStore.subscribe, confirmStore.get);
  const notices = useSyncExternalStore(noticeStore.subscribe, noticeStore.get);
  return (
    <>
      {menu && <MenuView key={`${menu.x},${menu.y},${menu.items.length}`} state={menu} />}
      {confirm && <ConfirmView state={confirm} />}
      <div className="notice-container">
        {notices.map((n) => (
          <div key={n.id} className="notice" onClick={() => noticeStore.set(noticeStore.get().filter((x) => x.id !== n.id))}>
            {n.text}
          </div>
        ))}
      </div>
    </>
  );
}

/** Platform helpers: Obsidian's "Mod" is Cmd on macOS, Ctrl elsewhere. */
export const isMac = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform);
export function isModEvent(e: { ctrlKey: boolean; metaKey: boolean }): boolean {
  return isMac ? e.metaKey : e.ctrlKey;
}
