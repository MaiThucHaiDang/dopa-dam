// Line icons (24x24, drawn with the text colour).
const PATHS = {
  dam: "M3 20h18M7 20c0-6 2-9 2-14h4c0 5 2 9 6 14M3 9c1.5-1.2 3-1.2 4.5 0M3 14c1.2-1 2.6-1 3.8 0",
  guard: "M12 3l8 3v6c0 4.500-3.400 7.800-8 9-4.600-1.200-8-4.500-8-9V6z M8.500 12l2.500 2.500 4.500-5",
  focus: "M12 6a8 8 0 100 16 8 8 0 000-16z M12 10v4l3 2 M10 2h4 M12 2v4",
  stats: "M4 20V11M10 20V5M16 20v-6M3 20h18",
  me: "M12 4a4 4 0 100 8 4 4 0 000-8z M4 21c.8-4 4-6 8-6s7.200 2 8 6",
  medal: "M12 9a6 6 0 100 12 6 6 0 000-12z M9 10L5 3h4l3 6M15 10l4-7h-4l-3 6 M12 13v4",
  cloud: "M7 18h10a4 4 0 00.5-7.970A6 6 0 006 9.500 4.300 4.300 0 007 18z",
  sliders: "M4 7h16M4 17h16M9 4v6M15 14v6",
  timer: "M12 5a8 8 0 100 16 8 8 0 000-16z M12 9v4 M9 2h6",
  link: "M10 14a4 4 0 006 0l3-3a4 4 0 00-6-6l-1 1 M14 10a4 4 0 00-6 0l-3 3a4 4 0 006 6l1-1",
  shield: "M12 3l8 3v6c0 4.500-3.400 7.800-8 9-4.600-1.200-8-4.500-8-9V6z",
  info: "M12 3a9 9 0 100 18 9 9 0 000-18z M12 11v6 M12 7.500v.5",
  back: "M15 5l-7 7 7 7",
  next: "M9 5l7 7-7 7",
  bolt: "M13 2L5 14h6l-1 8 9-12h-6z",
  turn: "M9 7L4 12l5 5 M4 12h11a5 5 0 005-5V5",
  calendar: "M4 6h16v14H4z M4 10h16 M8 3v5 M16 3v5",
} as const;

export type IconName = keyof typeof PATHS;

export function Icon({ name }: { name: IconName }) {
  return (
    <svg className="nav-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <path d={PATHS[name]} />
    </svg>
  );
}
