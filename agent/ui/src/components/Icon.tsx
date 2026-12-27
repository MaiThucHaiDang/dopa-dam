// Line icons of the sidebar (24x24, drawn with the text colour).
const PATHS = {
  "/": "M3 20h18M7 20c0-6 2-9 2-14h4c0 5 2 9 6 14M3 9c1.5-1.2 3-1.2 4.5 0M3 14c1.2-1 2.6-1 3.8 0",
  "/study": "M12 4a8 8 0 100 16 8 8 0 000-16z M12 8v4l3 2 M10 2h4",
  "/stats": "M4 20V11M10 20V5M16 20v-6M3 20h18",
  "/apps": "M4 4h7v7H4z M13 4h7v7h-7z M4 13h7v7H4z M13 13h7v7h-7z",
  "/sites": "M12 3a9 9 0 100 18 9 9 0 000-18z M3 12h18 M12 3c3 3 3 15 0 18 M12 3c-3 3-3 15 0 18",
  "/settings": "M4 6h16M4 12h16M4 18h16M9 4v4M15 10v4M7 16v4",
  "/guide": "M12 3a9 9 0 100 18 9 9 0 000-18z M9.500 9a2.5 2.500 0 113.500 2.300c-.7.3-1 1-1 1.700 M12 16.500v.5",
  "/quit": "M12 3v9 M7 6a8 8 0 1010 0",
} as const;

export function Icon({ name }: { name: keyof typeof PATHS }) {
  return (
    <svg className="nav-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <path d={PATHS[name]} />
    </svg>
  );
}
