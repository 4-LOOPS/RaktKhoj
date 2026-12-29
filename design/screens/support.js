// Lets the design screens open in any browser, without a build step.
// Fills {{ values }} from each screen's Component class and updates them on click.
window.DCLogic = class {
  constructor(props) { this.props = props || {}; this.state = {}; }
  setState(u) {
    Object.assign(this.state, typeof u === 'function' ? u(this.state) : u);
    if (this.onChange) this.onChange();
  }
};
document.addEventListener('DOMContentLoaded', () => {
  const root = document.querySelector('x-dc');
  const code = document.querySelector('script[data-dc-script]').textContent;
  const Component = new Function('DCLogic', code + '\nreturn Component;')(window.DCLogic);
  const view = new Component({});
  const HOLE = /\{\{\s*([\w.]+)\s*\}\}/g;
  let values = {};
  const get = (path) => path === 'true' ? true : path === 'false' ? false
    : path.split('.').reduce((o, k) => (o == null ? o : o[k]), values);
  const fill = (text) => text.replace(HOLE, (_, p) => get(p) ?? '');
  const updates = [];

  const walk = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT);
  while (walk.nextNode()) {
    const node = walk.currentNode;
    if (node.nodeType === 3) {
      const text = node.data;
      if (text.includes('{{')) updates.push(() => { node.data = fill(text); });
      continue;
    }
    for (const { name, value } of [...node.attributes]) {
      if (!value.includes('{{')) continue;
      const path = value.replace(HOLE, '$1').trim();
      if (name === 'onclick') {
        node.removeAttribute(name);
        node.addEventListener('click', () => get(path)());
      } else if (node.localName === 'sc-if') {
        if (name === 'value') updates.push(() => { node.style.display = get(path) ? 'contents' : 'none'; });
      } else {
        updates.push(() => node.setAttribute(name, fill(value)));
      }
    }
  }
  view.onChange = () => { values = view.renderVals(); updates.forEach((u) => u()); };
  view.onChange();
});
