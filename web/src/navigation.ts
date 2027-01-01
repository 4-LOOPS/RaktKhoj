import { flushSync } from "react-dom";

// Wait only for the first route-level placeholder, never for live updates.
function firstContent(signal: AbortSignal) {
  if (signal.aborted) return;
  const placeholder = document.querySelector("main > .page.quiet[role=status]");
  if (!placeholder) return;
  return new Promise<void>(resolve => {
    const done = () => {
      observer.disconnect();
      signal.removeEventListener("abort", done);
      clearTimeout(timer);
      resolve();
    };
    const observer = new MutationObserver(() => {
      if (!placeholder.isConnected) done();
    });
    const timer = window.setTimeout(done, 160);
    signal.addEventListener("abort", done, { once: true });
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
  let active: AbortController | undefined;
  const navigate = (event: HashChangeEvent) => {
    // A fast second click must not wait for the previous page's loading timer.
    active?.abort();
    active = undefined;
    const from = route(event.oldURL);
    const to = route(event.newURL);
    // Within the hospital desk only the selected request panel changes.
    if (!document.startViewTransition || document.hidden ||
        matchMedia("(prefers-reduced-motion: reduce)").matches ||
        (from.area === "d" && to.area === "d" && from.run === to.run &&
          from.view === "hospital" && to.view === "hospital")) {
      delete root.dataset.travel;
      notify();
      return;
    }
    root.dataset.travel = from.order < 0 || to.order < 0 ? "page"
      : to.order > from.order ? "forward" : "back";
    const controller = new AbortController();
    active = controller;
    let updated = false;
    const transition = document.startViewTransition(() => {
      if (controller.signal.aborted || updated) return;
      updated = true;
      flushSync(notify);
      return firstContent(controller.signal);
    });
    // A transition only starts when the browser paints. If it paints no frame (a hidden pane, a busy phone),
    // show the new page anyway instead of waiting.
    window.setTimeout(() => {
      if (updated || active !== controller) return;
      updated = true;
      controller.abort();
      delete root.dataset.travel;
      notify();
    }, 400);
    controller.signal.addEventListener("abort", () => transition.skipTransition(), { once: true });
    // Resizing or interrupting a snapshot can skip the visual transition.
    // The DOM update still runs and finished handles cleanup and update errors.
    void transition.ready.catch(() => {});
    transition.finished.finally(() => {
      if (active !== controller) return;
      active = undefined;
      delete root.dataset.travel;
    });
  };
  window.addEventListener("hashchange", navigate);
  return () => {
    window.removeEventListener("hashchange", navigate);
    active?.abort();
    delete root.dataset.travel;
  };
}
