// Text always goes in as text, never as HTML, because names come from outside data.
export function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (value === false || value == null) continue;
    if (key.startsWith('on')) node.addEventListener(key.slice(2), value);
    else node.setAttribute(key, value === true ? '' : value);
  }
  node.append(...children.flat().filter((c) => c != null && c !== false));
  return node;
}
export const svg = (tag, props = {}) => {
  const node = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const [key, value] of Object.entries(props)) node.setAttribute(key, value);
  return node;
};
const cache = new Map();
export function load(path) {
  if (!cache.has(path)) {
    cache.set(path, fetch(`data/${path}.json`).then((reply) => {
      if (!reply.ok) throw new Error(`${path}: ${reply.status}`);
      return reply.json();
    }).catch((error) => { cache.delete(path); throw error; }));
  }
  return cache.get(path);
}
export function options(select, entries) {
  const chosen = select.value;
  select.replaceChildren(...entries.map(([value, text]) => el('option', { value }, text)));
  if (entries.some(([value]) => value === chosen)) select.value = chosen;
}
