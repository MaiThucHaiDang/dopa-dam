// Pure geometry of the dam drawings: the seeded stone wall, its cracks, the falling order and the breathing rhythm.

export type Rng = () => number;

/** Small seeded generator (mulberry32): the same seed always gives the same wall. */
export function rng(seed: number): Rng {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Share of the view above the crest, where the water behind the wall shows. */
export const CREST = 0.14;

export interface Stone {
  x: number;
  y: number;
  w: number;
  h: number;
  /** 0 is the bottom course. */
  course: number;
  /** 0..1, how light this stone is. */
  tone: number;
  moss: boolean;
  /** Offsets of the four corners (top-left, top-right, bottom-right, bottom-left), always inwards. */
  cut: [number, number][];
}

export function courseCount(height: number): number {
  return Math.max(7, Math.min(9, Math.round(height / 92)));
}

/** Courses of cut stones in running bond covering the area below the crest exactly. */
export function wallStones(width: number, height: number, seed = 7): Stone[] {
  const random = rng(seed);
  const top = Math.round(height * CREST);
  const courses = courseCount(height);
  const courseH = (height - top) / courses;
  const base = Math.max(courseH * 1.5, width / 9);
  const stones: Stone[] = [];
  for (let course = 0; course < courses; course++) {
    const y = height - (course + 1) * courseH;
    let x = 0;
    // Every second course starts with a shorter stone, so the joints do not line up.
    let next = base * (course % 2 ? 0.45 + random() * 0.2 : 0.85 + random() * 0.35);
    while (x < width - 0.001) {
      let w = Math.min(next, width - x);
      // No slivers at the right end.
      if (width - x - w < base * 0.35) w = width - x;
      const jitter = () => [random() * Math.min(4, w * 0.04), random() * Math.min(4, courseH * 0.07)] as [number, number];
      const [a, b, c, d] = [jitter(), jitter(), jitter(), jitter()];
      stones.push({
        x,
        y,
        w,
        h: courseH,
        course,
        tone: random(),
        moss: random() < 0.14,
        cut: [a, [-b[0], b[1]], [-c[0], -c[1]], [d[0], -d[1]]],
      });
      x += w;
      next = base * (0.8 + random() * 0.55);
    }
  }
  return stones;
}

export interface CrackSegment {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  /** The segment shows once the crack progress reaches this value (0..1]. */
  at: number;
  width: number;
}

/** Branching cracks from a point near the middle of the wall. */
export function crackSegments(width: number, height: number, seed = 11): CrackSegment[] {
  const random = rng(seed);
  const segments: CrackSegment[] = [];
  const reach = Math.hypot(width, height) * 0.5;
  const grow = (x: number, y: number, angle: number, from: number, length: number, depth: number) => {
    const steps = depth === 0 ? 7 : 4;
    let cx = x;
    let cy = y;
    let at = from;
    for (let i = 0; i < steps; i++) {
      angle += (random() - 0.5) * 1.1;
      const nx = cx + Math.cos(angle) * (length / steps);
      const ny = cy + Math.sin(angle) * (length / steps);
      at = Math.min(1, at + (1 - from) / steps);
      segments.push({ x1: cx, y1: cy, x2: nx, y2: ny, at, width: Math.max(1, 3.4 - depth * 1.2 - i * 0.25) });
      cx = nx;
      cy = ny;
      if (depth < 2 && random() < 0.35) grow(cx, cy, angle + (random() < 0.5 ? -1 : 1) * (0.6 + random() * 0.6), at, length * 0.5, depth + 1);
    }
  };
  const origin = { x: width * (0.46 + random() * 0.08), y: height * (0.46 + random() * 0.08) };
  for (let i = 0; i < 5; i++) grow(origin.x, origin.y, (i / 5) * Math.PI * 2 + random() * 0.8, i * 0.08, reach * (0.6 + random() * 0.4), 0);
  return segments;
}

export function crackVisible(segments: CrackSegment[], progress: number): CrackSegment[] {
  return segments.filter((s) => s.at <= progress);
}

export const FALL_MS = 900;
const DROP_MS = 320;
const BOUNCE_MS = 130;

/** When the given course starts to fall and when it lands; the bottom course goes first. */
export function courseTiming(course: number, courses: number): { start: number; land: number; end: number } {
  const stagger = (FALL_MS - DROP_MS - BOUNCE_MS) / Math.max(1, courses - 1);
  const start = course * stagger;
  return { start, land: start + DROP_MS, end: start + DROP_MS + BOUNCE_MS };
}

/** Vertical offset (negative is up) of a course `t` ms after the wall began to fall. */
export function courseOffset(t: number, course: number, courses: number, height: number): number {
  const { start, land, end } = courseTiming(course, courses);
  if (t >= end) return 0;
  if (t < start) return -height;
  if (t < land) {
    const p = (t - start) / (land - start);
    return -(1 - p * p) * height * 0.9;
  }
  return -Math.sin(((t - land) / (end - land)) * Math.PI) * 7;
}

export const BREATH_MS = 8000;

/** Breathing in for the first half of each cycle; `swell` is 0 (empty) to 1 (full). */
export function breath(t: number): { inhaling: boolean; swell: number } {
  const p = (((t % BREATH_MS) + BREATH_MS) % BREATH_MS) / BREATH_MS;
  return { inhaling: p < 0.5, swell: (1 - Math.cos(p * Math.PI * 2)) / 2 };
}
