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
// Steps between square numbers, back to the numbers.
export const undelta = (steps) => { let at = 0; return steps.map((step) => (at += step)); };
export const menu = (view) => document.querySelector(`.top nav a[href^="#${view}"]`);
// Keeps the choices of a view in the address and in its menu link, without a new history step.
export function remember(view, params) {
  // A slow view may finish after the visitor has left it.
  if ((location.hash.slice(1).split('?')[0] || 'nakijken') !== view) return false;
  const query = String(new URLSearchParams(params));
  const hash = `#${view}${query ? `?${query}` : ''}`;
  history.replaceState(null, '', hash);
  menu(view).setAttribute('href', hash);
  return true;
}
// A spreadsheet runs a cell that starts like a formula, so such text gets an apostrophe in front.
// Dutch Excel also starts a cell after a semicolon.
const quoted = (value) => { const text = String(value ?? '').replace(/(^|;)(?=[\s"]*[=+@-])/g, "$1'"); return /[",;\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text; };
export const csv = (rows, separator = ',') => `${rows.map((row) => row.map(quoted).join(separator)).join('\n')}\n`;
export function save(name, text) {
  const url = URL.createObjectURL(new Blob([text], { type: 'text/csv' }));
  el('a', { href: url, download: name }).click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
// The visitor's own choices, kept in this browser.
export const own = (name) => { try { return localStorage.getItem(name); } catch { return null; } };
export const setOwn = (name, value) => { try { localStorage.setItem(name, value); } catch { /* storage is off */ } };
export function options(select, entries) {
  const chosen = select.value;
  select.replaceChildren(...entries.map(([value, text]) => el('option', { value }, text)));
  if (entries.some(([value]) => value === chosen)) select.value = chosen;
}
