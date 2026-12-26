// A button's corner marks and its press flash, after "Marathon Skin for DeepSeek Harness"
// (accepted-motion.js: MIT, licenses/marathon-skin-MIT.txt): four 3 px corners that close in over
// two steps when the pointer or the focus arrives, one short flash of the button's own ink when
// it is pressed. The layer is put into a button the first time it is needed (custom elements'
// names, so that no `button i` or `button b` rule of a screen catches it).
const HOVER = { duration: 120, easing: "steps(2, end)" };
const PRESS = { duration: 160, easing: "linear" };
const calm = () => typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;

function layer(button) {
  let fx = button.querySelector(":scope > ax-fx");
  if (!fx) {
    fx = document.createElement("ax-fx");
    fx.setAttribute("aria-hidden", "true");
    fx.innerHTML = '<ax-c class="tl"></ax-c><ax-c class="tr"></ax-c><ax-c class="bl"></ax-c><ax-c class="br"></ax-c><ax-p></ax-p>';
    button.append(fx);
  }
  return fx;
}

export function wirePressFx(root) {
  const buttonOf = (event) => {
    const button = event.target.closest?.("button");
    return button && root.contains(button) && !button.disabled ? button : null;
  };
  const arrive = (event) => {
    const button = buttonOf(event);
    if (!button || button.contains(event.relatedTarget)) return;
    if (event.type === "focusin" && !button.matches(":focus-visible")) return;
    const fx = layer(button);
    if (calm()) return;
    for (const corner of fx.querySelectorAll("ax-c")) corner.animate([{ opacity: 0, transform: "scale(1.4)" }, { opacity: 1, transform: "none" }], HOVER);
  };
  const press = (button) => {
    if (calm()) return;
    const fill = layer(button).lastElementChild;
    for (const running of fill.getAnimations()) running.cancel();
    fill.animate([{ opacity: 0.85 }, { opacity: 0.85, offset: 0.4 }, { opacity: 0 }], PRESS);
  };
  root.addEventListener("pointerover", arrive);
  root.addEventListener("focusin", arrive);
  root.addEventListener("pointerdown", (event) => {
    const button = event.button === 0 && buttonOf(event);
    if (button) press(button);
  });
  // from the keyboard there is no pointerdown
  root.addEventListener("click", (event) => {
    const button = event.detail === 0 && buttonOf(event);
    if (button) press(button);
  });
}
