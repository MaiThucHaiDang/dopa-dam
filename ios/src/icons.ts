// Line icons of the tab bar and the menu rows (24x24, drawn with the text colour).
const PATHS = {
  dam: "M3 20h18M7 20c0-6 2-9 2-14h4c0 5 2 9 6 14M3 9c1.5-1.2 3-1.2 4.5 0M3 14c1.2-1 2.6-1 3.8 0",
  guard: "M12 3l8 3v6c0 5-3.500 8-8 9-4.500-1-8-4-8-9V6z M9 12l2 2 4-4",
  focus: "M12 4a8 8 0 100 16 8 8 0 000-16z M12 8v4l3 2 M10 2h4",
  stats: "M4 20V11M10 20V5M16 20v-6M3 20h18",
  me: "M12 4a4 4 0 100 8 4 4 0 000-8z M4 20c1-4 4.500-6 8-6s7 2 8 6",
  bolt: "M13 3L5 14h6l-1 7 9-12h-6z",
  shield: "M12 3l8 3v6c0 5-3.500 8-8 9-4.500-1-8-4-8-9V6z",
  "can-tro": "M4 6h16M4 12h16M4 18h16M9 4v4M15 10v4M7 16v4",
  "nhat-ky": "M6 3h12v18H6z M9 8h6M9 12h6M9 16h3",
  "cai-dat-may": "M7 3h10v18H7z M11 18h2",
  "gioi-thieu": "M12 3a9 9 0 100 18 9 9 0 000-18z M12 11v5M12 7.500v.5",
  back: "M15 5l-7 7 7 7",
  next: "M9 5l7 7-7 7",
} as const;

export type IconName = keyof typeof PATHS;

export function icon(name: IconName): SVGSVGElement {
  const ns = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(ns, "svg");
  for (const [key, value] of Object.entries({ viewBox: "0 0 24 24", class: `icon icon-${name}`, "aria-hidden": "true", focusable: "false" })) {
    svg.setAttribute(key, value);
  }
  const path = document.createElementNS(ns, "path");
  path.setAttribute("d", PATHS[name]);
  svg.append(path);
  return svg;
}
