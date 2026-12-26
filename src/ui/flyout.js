// A popover that opens behind the print slabs (src/ui/shutter.js has the full-screen ones; the
// timings and the easing are the same project's, MIT, licenses/marathon-skin-MIT.txt): the slabs
// run in from the left column by column, what is under a column appears once it is covered, and
// the slabs run out to the right.
//
// Opening and closing are one timeline played forwards and backwards. Whatever the user does to
// it, it goes on from where it is: a close half way through an opening runs back from half way.
const TIMING = { 2: [75, 30, 105], 1: [60, 15, 90] }; // enter, hold, exit: a dialog, a menu
const STAGGER = 30;
const EASE = "cubic-bezier(.7,0,.2,1)";
const OUT = "inset(0 0 0 100%)", IN = "inset(0 100% 0 0)", FULL = "inset(0)";
const calm = () => typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;

// element: the popover, holding `body`. cols: 1 or 2.
export function createFlyout(element, body, { cols = 2 } = {}) {
  const [enter, rest, exit] = TIMING[cols];
  const total = enter + rest + exit + (cols - 1) * STAGGER;
  const slabs = document.createElement("ax-slabs");
  slabs.setAttribute("aria-hidden", "true");
  slabs.innerHTML = "<ax-slab></ax-slab>".repeat(cols);
  element.append(slabs);
  let open = false, animations = null;

  function build() {
    const at = (ms) => ms / total;
    const timing = { duration: total, fill: "both" };
    const reveal = [{ clipPath: IN, easing: "steps(1, end)", offset: 0 }];
    animations = [...slabs.children].map((slab, index) => {
      const from = index * STAGGER;
      reveal.push({ clipPath: index === cols - 1 ? FULL : `inset(0 ${(100 * (cols - 1 - index)) / cols}% 0 0)`, easing: "steps(1, end)", offset: at(from + enter) });
      return slab.animate([
        { clipPath: IN, offset: 0 },
        { clipPath: IN, offset: at(from), easing: EASE },
        { clipPath: FULL, offset: at(from + enter) },
        { clipPath: FULL, offset: at(from + enter + rest), easing: EASE },
        { clipPath: OUT, offset: at(from + enter + rest + exit) },
        { clipPath: OUT, offset: 1 },
      ], timing);
    });
    reveal.push({ clipPath: FULL, offset: 1 });
    animations.push(body.animate(reveal, timing));
    animations.at(-1).onfinish = settle;
    for (const animation of animations) animation.pause();
  }
  function settle() {
    element.dataset.state = open ? "open" : "closed";
  }

  element.dataset.state = "closed";
  element.inert = true;
  element.setAttribute("aria-hidden", "true");
  return {
    get isOpen() { return open; },
    // 0 closed .. 1 open
    get progress() { return animations ? Math.min(1, Math.max(0, Number(animations[0].currentTime) / total)) : Number(open); },
    set(to, { now = false } = {}) {
      if (to === open && !now) return;
      open = to;
      element.inert = !to;
      element.setAttribute("aria-hidden", String(!to));
      element.dataset.state = "moving";
      if (!animations) build();
      if (now || calm()) {
        for (const animation of animations) {
          animation.pause();
          animation.currentTime = to ? total : 0;
        }
        return settle();
      }
      for (const animation of animations) {
        // `play` rewinds an animation that has run out and leaves one under way where it is
        animation.playbackRate = to ? 1 : -1;
        animation.play();
      }
    },
  };
}
