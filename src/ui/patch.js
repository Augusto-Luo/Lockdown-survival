// Bring what is inside `element` to `html` by changing only what differs. A screen that is drawn
// again keeps its elements: the focus, a scroll position, a hover, a running animation, and the
// pointer does not find itself over a "new" button that was there all along.
const FX = "AX-FX"; // the button's corner marks (src/ui/press-fx.js): not the markup's business
const parsed = document.createElement("template");

export function patch(element, html) {
  if (element.__html === html) return false;
  element.__html = html;
  parsed.innerHTML = html;
  children(element, parsed.content);
  return true;
}

function children(from, to) {
  const olds = [...from.childNodes].filter((node) => node.nodeName !== FX);
  const fresh = [...to.childNodes];
  fresh.forEach((want, index) => {
    const have = olds[index];
    if (!have) from.append(want);
    else if (have.nodeType !== want.nodeType || have.nodeName !== want.nodeName) have.replaceWith(want);
    else if (want.nodeType !== Node.ELEMENT_NODE) {
      if (have.data !== want.data) have.data = want.data;
    } else {
      attributes(have, want);
      children(have, want);
    }
  });
  for (const extra of olds.slice(fresh.length)) extra.remove();
}

function attributes(have, want) {
  for (const { name } of [...have.attributes]) if (!want.hasAttribute(name)) have.removeAttribute(name);
  for (const { name, value } of want.attributes) if (have.getAttribute(name) !== value) have.setAttribute(name, value);
}
