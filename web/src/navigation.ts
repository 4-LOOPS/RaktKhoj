import { flushSync } from "react-dom";

// Wait only for the first route-level placeholder, never for live updates.
function firstContent() {
  const placeholder = document.querySelector("main > .page.quiet[role=status]");
  if (!placeholder) return;
  return new Promise<void>(resolve => {
    const done = () => {
      observer.disconnect();
      clearTimeout(timer);
      resolve();
    };
    const observer = new MutationObserver(() => {
      if (!placeholder.isConnected) done();
    });
    const timer = window.setTimeout(done, 160);
    observer.observe(placeholder.parentElement!, { childList: true });
  });
}

function route(url: string) {
  const [, area, run, view] = new URL(url).hash.slice(1).split("/");
  const order = area === "d" ? ["ask", "hospital", "donors"].indexOf(view) : -1;
  return { area, run, view, order };
}

export function subscribeToRoute(notify: () => void) {
  const root = document.documentElement;
  let active: ViewTransition | undefined;
  const navigate = (event: HashChangeEvent) => {
    active?.skipTransition();
    active = undefined;
    const from = route(event.oldURL);
    const to = route(event.newURL);
    // Within the hospital desk only the selected request panel changes.
    if (!document.startViewTransition || document.hidden ||
        matchMedia("(prefers-reduced-motion: reduce)").matches ||
        (from.area === to.area && from.run === to.run && from.view === to.view)) {
      delete root.dataset.travel;
      notify();
      return;
    }
    root.dataset.travel = from.order < 0 || to.order < 0 ? "page"
      : to.order > from.order ? "forward" : "back";
    const transition = document.startViewTransition(() => {
      flushSync(notify);
      return firstContent();
    });
    active = transition;
    transition.finished.finally(() => {
      if (active !== transition) return;
      active = undefined;
      delete root.dataset.travel;
    });
  };
  window.addEventListener("hashchange", navigate);
  return () => {
    window.removeEventListener("hashchange", navigate);
    active?.skipTransition();
    delete root.dataset.travel;
  };
}
