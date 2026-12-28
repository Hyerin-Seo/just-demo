import { useContext } from "react";
import { TabVisibleContext } from "@just-demo/tab-layout";

/** False while the tab this component sits in is behind another one: position tracking can rest. */
export const useTabVisible = (): boolean => useContext(TabVisibleContext);

/** Keeps the previous list when nothing in it changed, so a repeated position check does not redraw. */
export function keepIfSame<T extends object>(prev: T[], next: T[]): T[] {
  const same =
    prev.length === next.length &&
    prev.every((p, i) => (Object.keys(next[i]) as Array<keyof T>).every((k) => Object.is(p[k], next[i][k])));
  return same ? prev : next;
}

/** Marks exactly `rows` with the class `base` (value: also `is-active`); rows that are right already are not touched. */
export function markRows(shell: HTMLElement, base: string, rows: Map<HTMLElement, boolean>) {
  for (const el of shell.querySelectorAll<HTMLElement>(`.${base}`)) {
    if (!rows.has(el)) el.classList.remove(base, "is-active");
  }
  for (const [el, active] of rows) {
    if (!el.classList.contains(base)) el.classList.add(base);
    if (el.classList.contains("is-active") !== active) el.classList.toggle("is-active", active);
  }
}
