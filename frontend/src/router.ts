// A small hash router: every screen has a URL (#/trails), so the browser's Back, Forward and
// reload buttons work, with no server configuration and no extra dependency.
import { useCallback, useEffect, useRef, useState } from "react";

export const ROUTES = ["/", "/start", "/build", "/resume", "/character", "/destination", "/trails", "/checkin", "/plan", "/sources", "/survey"] as const;
export type RoutePath = (typeof ROUTES)[number];
/** Screens that My plan replaced. A bookmark to one of them opens My plan. */
const MOVED: Record<string, RoutePath> = { "/sheet": "/plan", "/roadmap": "/plan", "/simulation": "/plan" };

export function isRoute(value: unknown): value is RoutePath {
  return typeof value === "string" && (ROUTES as readonly string[]).includes(value);
}

export type HashLocation = {
  path: RoutePath;
  /** The hash looked like a route ("#/something") but is not one of ours. */
  lost: boolean;
};

/** "#how" and "#pw-fact-F2" are links to a place on the page, not screens. */
export function isAnchor(hash: string): boolean {
  return hash.length > 1 && !hash.startsWith("#/");
}

/** The screen a location hash names. No hash, or an in-page anchor, is the landing page. */
export function readHash(hash: string): HashLocation {
  if (!hash.startsWith("#/")) return { path: "/", lost: false };
  const path = hash.slice(1).split("?")[0].replace(/\/+$/, "") || "/";
  if (Object.hasOwn(MOVED, path)) return { path: MOVED[path], lost: false };
  return isRoute(path) ? { path, lost: false } : { path: "/", lost: true };
}

/** What the student has done so far, as far as the route rules care. */
export type Progress = {
  /** The quick start (or the full character builder) has been completed. */
  character: boolean;
  /** A career has been chosen in this visit. */
  destination: boolean;
  /** A trail has been chosen for that career. */
  trail: boolean;
  /** At least one plan is saved on this device. */
  saved: boolean;
};

export type Resolved = { path: RoutePath; reason: string | null };

/**
 * The screen to show for `path`: the same one when its prerequisites are met, otherwise the
 * earliest step that still needs doing, with one line saying why.
 */
export function resolveRoute(path: RoutePath, progress: Progress): Resolved {
  const start: Resolved = { path: "/start", reason: "Three quick questions first. They’re where every plan starts." };
  const canBrowse = progress.character || progress.destination || progress.saved;
  switch (path) {
    case "/character":
      return progress.character ? { path, reason: null } : start;
    case "/destination":
      return canBrowse ? { path, reason: null } : start;
    case "/trails":
      if (progress.destination) return { path, reason: null };
      return canBrowse ? { path: "/destination", reason: "Choose a career first. Then you’ll see the trails that lead to it." } : start;
    case "/checkin":
    case "/plan":
      if (progress.destination && progress.trail) return { path, reason: null };
      if (progress.destination) return { path: "/trails", reason: "Choose a trail first. The rest of your plan builds on it." };
      return canBrowse ? { path: "/destination", reason: "Choose a career and a trail first. The rest of your plan builds on them." } : start;
    default:
      return { path, reason: null };
  }
}

/** Scroll to an element on this page and put keyboard focus there, as a browser does for "#id" links. */
function showAnchor(hash: string): void {
  let id = hash.slice(1);
  try { id = decodeURIComponent(id); }
  catch { /* not percent-encoded: use it as written */ }
  const target = document.getElementById(id);
  if (!target) return;
  // A target inside a closed <details> (the advisor's fact list) has to be opened to be seen.
  for (let fold = target.closest("details"); fold; fold = fold.parentElement?.closest("details") ?? null) fold.open = true;
  if (typeof target.scrollIntoView === "function") target.scrollIntoView();
  if (!target.hasAttribute("tabindex")) target.setAttribute("tabindex", "-1");
  target.focus({ preventScroll: true });
}

export type Router = HashLocation & {
  /** Go to a screen. `replace` swaps the current history entry instead of adding one. */
  navigate: (to: RoutePath, options?: { replace?: boolean }) => void;
};

export function useHashRoute(): Router {
  const [location, setLocation] = useState<HashLocation>(() => readHash(window.location.hash));
  const current = useRef(location.path);
  current.current = location.path;

  useEffect(() => {
    const show = (next: HashLocation) => setLocation((now) => now.path === next.path && now.lost === next.lost ? now : next);
    // Back, Forward, and a hash typed into the address bar.
    const sync = () => {
      const hash = window.location.hash;
      if (isAnchor(hash)) {
        // An in-page link changed the hash: keep the screen's own URL so reload still works.
        window.history.replaceState(null, "", `#${current.current}`);
        showAnchor(hash);
        return;
      }
      show(readHash(hash));
    };
    // In-page links ("#how", the skip link) scroll without touching the URL or the history.
    const follow = (event: MouseEvent) => {
      if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      const link = event.target instanceof Element ? event.target.closest("a[href^='#']") : null;
      const hash = link?.getAttribute("href") ?? "";
      if (!isAnchor(hash)) return;
      event.preventDefault();
      showAnchor(hash);
    };
    window.addEventListener("hashchange", sync);
    window.addEventListener("popstate", sync);
    document.addEventListener("click", follow);
    return () => {
      window.removeEventListener("hashchange", sync);
      window.removeEventListener("popstate", sync);
      document.removeEventListener("click", follow);
    };
  }, []);

  const navigate = useCallback((to: RoutePath, options?: { replace?: boolean }) => {
    const hash = `#${to}`;
    if (options?.replace) window.history.replaceState(null, "", hash);
    else if (window.location.hash !== hash) window.history.pushState(null, "", hash);
    setLocation((now) => now.path === to && !now.lost ? now : { path: to, lost: false });
  }, []);

  return { ...location, navigate };
}
