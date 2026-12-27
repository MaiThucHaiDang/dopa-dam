// The smooth part: page layers that cross over, numbers that count and rows that slide. Only transform and
// opacity move, and everything can be interrupted.
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { useMotion } from "./motion";

export const EASE_OUT = "cubic-bezier(0.23, 1, 0.32, 1)";
/** Longer than the longest transition of a layer. */
const LEAVE_MS = 280;
export const COUNT_MS = 400;

export type Phase = "in" | "right" | "shrink" | "recede" | "below" | "gone";

/** How the new and the old layer cross: deeper slides over, back shrinks away over the page behind, anything else rises. */
export function layerPhases(from: { group: string; depth: number }, to: { group: string; depth: number }): { enter: Phase; leave: Phase } {
  if (from.group === to.group && to.depth > from.depth) return { enter: "right", leave: "recede" };
  if (from.group === to.group && to.depth < from.depth) return { enter: "recede", leave: "shrink" };
  return { enter: "below", leave: "gone" };
}

interface Entry {
  id: string;
  group: string;
  depth: number;
  node: ReactNode;
  enter: Phase | null;
  leave: Phase;
}

function Layer({ phase, enter, children }: { phase: Phase; enter: Phase | null; children: ReactNode }) {
  const el = useRef<HTMLDivElement>(null);
  const mounted = useRef(false);
  useLayoutEffect(() => {
    const node = el.current!;
    if (!mounted.current && enter) {
      node.dataset.phase = enter;
      void node.offsetWidth; // the start must be laid out before the transition can run from it
    }
    mounted.current = true;
    node.dataset.phase = phase;
    node.inert = phase !== "in";
  }, [phase, enter]);
  return (
    <div ref={el} className="layer" tabIndex={-1} aria-hidden={phase === "in" ? undefined : true}>
      {children}
    </div>
  );
}

/** Shows the content of `id`, keeping the previous one for the length of the crossing. */
export function Layers({ id, group = "", depth = 0, className, children }: { id: string; group?: string; depth?: number; className: string; children: ReactNode }) {
  const current = useRef<Entry>({ id, group, depth, node: children, enter: null, leave: "gone" });
  const leaving = useRef<Entry[]>([]);
  const [, setSwept] = useState(0);
  if (current.current.id !== id) {
    const old = current.current;
    const { enter, leave } = layerPhases(old, { group, depth });
    leaving.current = [...leaving.current.filter((e) => e.id !== id && e.id !== old.id), { ...old, leave }];
    current.current = { id, group, depth, node: children, enter, leave: "gone" };
  } else {
    current.current.node = children;
  }
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    // The control that opened this page has gone with its layer: the keyboard goes on from the new page.
    const focused = document.activeElement;
    if (!leaving.current.length || (focused && focused !== document.body && !focused.closest("[inert]"))) return;
    const page = [...(box.current?.children ?? [])].find((e) => !(e as HTMLElement).inert) as HTMLElement | undefined;
    page?.focus({ preventScroll: true });
  }, [id]);
  useEffect(() => {
    if (!leaving.current.length) return;
    const timer = setTimeout(() => {
      leaving.current = [];
      setSwept((n) => n + 1);
    }, LEAVE_MS);
    return () => clearTimeout(timer);
  }, [id]);
  // Stable order in the document, so a layer that comes back keeps its state.
  const all = [...leaving.current, current.current].sort((a, b) => a.id.localeCompare(b.id));
  return (
    <div ref={box} className={`layers ${className}`}>
      {all.map((e) => (
        <Layer key={e.id} phase={e === current.current ? "in" : e.leave} enter={e.enter}>
          {e.node}
        </Layer>
      ))}
    </div>
  );
}

/** Follows `values` from the ones shown before, over COUNT_MS. */
export function useTween(values: readonly number[]): number[] {
  const motion = useMotion();
  const [shown, setShown] = useState<number[]>(() => [...values]);
  const last = useRef(shown);
  const key = values.join(",");
  useEffect(() => {
    const target = key === "" ? [] : key.split(",").map(Number);
    const from = last.current;
    const jump = () => {
      last.current = target;
      setShown(target);
    };
    if (!motion || from.length !== target.length) return jump();
    let raf = 0;
    let start: number | null = null;
    const step = (now: number) => {
      start ??= now;
      const p = Math.min(1, (now - start) / COUNT_MS);
      const eased = 1 - (1 - p) ** 3;
      last.current = target.map((v, i) => from[i] + (v - from[i]) * eased);
      setShown(last.current);
      if (p < 1) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [key, motion]);
  return shown.length === values.length ? shown : [...values];
}

export function Count({ value }: { value: number }) {
  const [shown] = useTween([value]);
  return <span className="count">{Math.round(shown)}</span>;
}

/**
 * A list whose rows fade in, fade out when removed and slide to their new place (measured, then moved with a
 * transform only).
 */
export function FlipList<T>({ items, keyOf, children, className, label }: { items: readonly T[]; keyOf: (item: T) => string; children: (item: T) => ReactNode; className?: string; label?: string }) {
  const motion = useMotion();
  const list = useRef<HTMLUListElement>(null);
  const tops = useRef(new Map<string, number>());
  const previous = useRef<readonly T[]>(items);
  const ghosts = useRef(new Map<string, { item: T; index: number }>());
  const [, setSwept] = useState(0);

  const present = new Set(items.map(keyOf));
  previous.current.forEach((item, index) => {
    const key = keyOf(item);
    if (motion && !present.has(key)) ghosts.current.set(key, { item, index });
  });
  previous.current = items;
  for (const key of ghosts.current.keys()) if (present.has(key)) ghosts.current.delete(key);
  const rows = items.map((item) => ({ item, key: keyOf(item), gone: false }));
  for (const [key, g] of ghosts.current) rows.splice(Math.min(g.index, rows.length), 0, { item: g.item, key, gone: true });

  const ghostKeys = [...ghosts.current.keys()].join("|");
  useEffect(() => {
    if (!ghostKeys) return;
    const timer = setTimeout(() => {
      ghosts.current.clear();
      setSwept((n) => n + 1);
    }, 180);
    return () => clearTimeout(timer);
  }, [ghostKeys]);

  useLayoutEffect(() => {
    for (const row of Array.from(list.current?.children ?? []) as HTMLElement[]) {
      const key = row.dataset.key!;
      const was = tops.current.get(key);
      const top = row.offsetTop;
      if (motion && was !== undefined && was !== top) row.animate?.([{ transform: `translateY(${was - top}px)` }, { transform: "none" }], { duration: 260, easing: EASE_OUT });
      tops.current.set(key, top);
    }
  });

  return (
    <ul ref={list} className={className} aria-label={label}>
      {rows.map((r) => (
        <li key={r.key} data-key={r.key} className={r.gone ? "row-gone" : "row-in"} aria-hidden={r.gone || undefined}>
          {children(r.item)}
        </li>
      ))}
    </ul>
  );
}
