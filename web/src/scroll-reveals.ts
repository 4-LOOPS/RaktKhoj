// Observe individual reading units so a long list doesn't animate all at once.
const cards = [
  ".process > li", ".faq details", ".steps > li", ".card", ".row",
  ".groups button", ".voice", ".turns > li", ".events > li",
  ".results > .panel", ".results .request-list > .panel", ".results > dl > div", ".desk dl > div",
  ".city-group", ".certificate",
].join(",");
const targets = [
  cards, ".faq > h2", ".page:not(.start) > :is(h2,h3,p,.btn,.tips)",
  "section > :is(h2,h3,p,.btn)", ".proof-columns h2", ".proof-columns > div > p",
  ".registration .field", "fieldset", ".ticks", ".finish",
].join(",");
const scenes = ".signal-art,.masthead,.hero > .radar,.rings";
const watched = targets + "," + scenes;

export function observeReveals(main: HTMLElement) {
  if (!window.IntersectionObserver || !Element.prototype.animate) return;
  const motion = matchMedia("screen and (prefers-reduced-motion: no-preference)");
  const below = new WeakSet<Element>();
  const seen = new WeakSet<Element>();
  const playing = new Map<Element, Animation>();
  // Restart just before a looping illustration enters the viewport. Keep the
  // user's pause setting separate, and leave data updates and timers alone.
  const visibility = new IntersectionObserver(entries => {
    for (const entry of entries) {
      entry.target.toggleAttribute("data-offscreen", !entry.isIntersecting);
    }
  }, { rootMargin: "96px 0px" });

  // Leave everything visible by default, including content already on screen
  // when a route loads. Only animate a crossing from below the viewport.
  const observer = new IntersectionObserver(entries => {
    let stagger = 0;
    for (const entry of entries) {
      const el = entry.target;
      if (!el.isConnected || seen.has(el)) continue;
      if (!entry.isIntersecting && entry.boundingClientRect.top >= (entry.rootBounds?.bottom ?? innerHeight)) {
        below.add(el);
        continue;
      }
      observer.unobserve(el);
      seen.add(el);
      if (!below.has(el) || !entry.isIntersecting || !motion.matches || el.matches(":focus-within")) continue;

      const card = el.matches(cards);
      const animation = el.animate([
        { opacity: .24, transform: `translateY(${card ? 16 : 10}px)` },
        { opacity: 1, transform: "translateY(0)" },
      ], {
        duration: card ? 460 : 380,
        delay: Math.min(stagger++ * 40, 120),
        easing: "cubic-bezier(.2,.76,.22,1)",
        fill: "backwards",
      });
      playing.set(el, animation);
      animation.onfinish = animation.oncancel = () => playing.delete(el);
    }
  });

  function track(node: Node, add: boolean) {
    if (!(node instanceof Element)) return;
    const update = (el: Element) => {
      if (el.matches(scenes)) {
        if (add) visibility.observe(el);
        else visibility.unobserve(el);
        return;
      }
      if (!add) {
        observer.unobserve(el);
        playing.get(el)?.cancel();
      } else if (!seen.has(el) && !el.matches(".sr,.error") &&
          !el.closest("[aria-live],[role=status],[role=alert],.chat") && !el.parentElement?.closest(cards)) {
        observer.observe(el);
      }
    };
    if (node.matches(watched)) update(node);
    if (node.childElementCount) node.querySelectorAll(watched).forEach(update);
  }

  // Route changes and fetched results replace DOM nodes. Ignore attributes and
  // text updates so polling, hover, selection and typing never restart a reveal.
  const changes = new MutationObserver(records => {
    for (const record of records) {
      record.removedNodes.forEach(node => track(node, false));
      record.addedNodes.forEach(node => track(node, true));
    }
  });
  function stop() {
    changes.disconnect();
    observer.disconnect();
    visibility.disconnect();
    main.querySelectorAll("[data-offscreen]").forEach(el => el.removeAttribute("data-offscreen"));
    playing.forEach(animation => animation.cancel());
    playing.clear();
  }
  function sync() {
    if (!motion.matches) return stop();
    track(main, true);
    changes.observe(main, { childList: true, subtree: true });
  }
  function finishOnFocus(event: FocusEvent) {
    for (const [el, animation] of playing) {
      if (event.target instanceof Node && el.contains(event.target)) animation.cancel();
    }
  }
  sync();
  motion.addEventListener("change", sync);
  main.addEventListener("focusin", finishOnFocus);
  return () => {
    stop();
    motion.removeEventListener("change", sync);
    main.removeEventListener("focusin", finishOnFocus);
  };
}
