// Where the main window is: five sections like the phone, some with views or sub-pages. The agent still
// names pages by the old routes ("/quit", "/study", ...), so those are mapped here.

export type Tab = "dam" | "guard" | "focus" | "stats" | "me";
export type GuardView = "programs" | "sites" | "risk";
export type StatsView = "summary" | "charts";
export type MeView = "menu" | "badges" | "account" | "friction" | "effects" | "connect" | "data" | "quit" | "about";

export type Location =
  | { tab: "dam" }
  | { tab: "guard"; view: GuardView }
  | { tab: "focus"; view: "dial" | "schedule" }
  | { tab: "stats"; view: StatsView }
  | { tab: "me"; view: MeView };

export const HOME: Location = { tab: "dam" };

export const TABS: { tab: Tab; label: string; home: Location }[] = [
  { tab: "dam", label: "Đập", home: HOME },
  { tab: "guard", label: "Canh giữ", home: { tab: "guard", view: "programs" } },
  { tab: "focus", label: "Tập trung", home: { tab: "focus", view: "dial" } },
  { tab: "stats", label: "Thống kê", home: { tab: "stats", view: "summary" } },
  { tab: "me", label: "Tôi", home: { tab: "me", view: "menu" } },
];

const ROUTES: Record<string, Location> = {
  "/": HOME,
  "/study": { tab: "focus", view: "dial" },
  "/stats": { tab: "stats", view: "summary" },
  "/apps": { tab: "guard", view: "programs" },
  "/sites": { tab: "guard", view: "sites" },
  "/settings": { tab: "me", view: "menu" },
  "/guide": { tab: "me", view: "connect" },
  "/quit": { tab: "me", view: "quit" },
};

/** Where "back" goes: from a sub-page to the page above it. */
export function parentOf(at: Location): Location | null {
  if (at.tab === "focus") return at.view === "schedule" ? { tab: "focus", view: "dial" } : null;
  if (at.tab !== "me" || at.view === "menu") return null;
  return { tab: "me", view: at.view === "quit" ? "data" : "menu" };
}

/** How deep the page is, so that opening and going back cross in opposite directions. */
export function depthOf(at: Location): number {
  let depth = 0;
  for (let p = parentOf(at); p; p = parentOf(p)) depth++;
  return depth;
}

/** Pages with the same key are the same page: switching a segment does not turn the page. */
export function pageKey(at: Location): string {
  return at.tab === "me" || at.tab === "focus" ? `${at.tab}/${at.view}` : at.tab;
}

/** The page of a backend route or an address hash ("#/quit"); anything unknown is the first page. */
export function locate(route: string | null | undefined): Location {
  const path = (route ?? "").replace(/^#/, "");
  return ROUTES[path] ?? HOME;
}
