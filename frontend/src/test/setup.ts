import "@testing-library/jest-dom/vitest";
import { cleanup } from "@testing-library/react";
import { afterEach, vi } from "vitest";

Object.defineProperty(window, "scrollTo", { value: vi.fn(), writable: true });

// Every test starts as a first visit: nothing mounted, nothing kept from the last test in the
// browser's storage (saved plans in localStorage, work in progress in sessionStorage), and the
// address back at the landing page (screens are hash routes).
afterEach(() => {
  cleanup();
  window.localStorage.clear();
  window.sessionStorage.clear();
  window.history.replaceState(null, "", "/");
});
