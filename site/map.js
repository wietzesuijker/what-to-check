import { el, load, options, svg } from './dom.js';
import { lang, num, pct, t } from './i18n.js';
import { grid, inFrame } from './evidence.js';
import { CITIES, common, groupName, placeName, recordUrl, tags, title } from './names.js';

const STEPS = 5;
const $ = (id) => document.getElementById(id);
let meta, data, picked = null, species = null, values = new Map(), at, frame;

const form = () => $('map-filters').elements;
const matches = (red, alone) => (!form().red.checked || red) && (!form().alone.checked || alone);
const column = () => 2 + (form().red.checked ? 1 : 0) + (form().alone.checked ? 2 : 0);
const fits = (row) => matches(data.species[row[0]][2], !(row[4] & 2));

function compute() {
  const { red, group } = form();
  const lone = new Map();
  values = new Map();
  if (species !== null) {
    for (const [index, square, photo, noPhoto] of data.lone) {
      if (index === species) lone.set(square, photo + noPhoto);
    }
  } else if (group.value === 'all') {
    for (const row of data.by) lone.set(row[0], (lone.get(row[0]) ?? 0) + row[column()]);
  } else {
    for (const row of data.lone) if (fits(row)) lone.set(row[1], (lone.get(row[1]) ?? 0) + 1);
  }
  for (const [square, all, listed] of data.totals) {
    const total = red.checked && species === null ? listed : all;
    if (!total || !inFrame(meta.squares[square])) continue;
    const n = lone.get(square) ?? 0;
    values.set(square, { n, total, value: isShare() ? n / total : n });
  }
}
const isShare = () => form().measure.value === 'share' && species === null;

function breaks() {
  const sorted = [...values.values()].map((v) => v.value).filter(Boolean).sort((a, b) => a - b);
  const cuts = [];
  for (let i = 1; i < STEPS; i++) cuts.push(sorted[Math.floor((sorted.length * i) / STEPS)]);
  return { cuts: [...new Set(cuts)].filter((cut) => cut > sorted[0]), low: sorted[0], high: sorted.at(-1) };
}

function legend({ cuts, low, high }) {
  const share = isShare();
  const show = share ? pct : num;
  const edges = [low, ...cuts];
  const items = low === undefined ? [] : edges.map((from, i) => {
    const to = i + 1 < edges.length ? (share ? edges[i + 1] : edges[i + 1] - 1) : high;
    return el('li', {}, el('span', { class: `key s${step(i, edges.length)}` }), from === to ? show(from) : `${show(from)}–${show(to)}`);
  });
  $('legend').replaceChildren(
    el('p', {}, t(species !== null ? 'legendSpecies' : share ? 'legendShare' : 'legendCount')),
    el('ul', {}, el('li', {}, el('span', { class: 'key s0' }), t('none')), items),
  );
}
// With fewer classes than colours, spread them over the whole ramp.
const step = (i, n) => (n === 1 ? 3 : 1 + Math.round((i * (STEPS - 1)) / (n - 1)));

function draw() {
  compute();
  const { X, Y, NS, EW } = frame;
  const scale = breaks();
  const paths = Array(STEPS + 1).fill('');
  for (const [square, { value }] of values) {
    const [x, y] = meta.squares[square];
    const index = value ? step(scale.cuts.filter((cut) => value >= cut).length, scale.cuts.length + 1) : 0;
    paths[index] += frame.path([[x, y]]);
  }
  const map = $('map');
  map.setAttribute('aria-label', `${t('map')}: ${groupName(form().group.value)}`);
  map.replaceChildren(
    ...paths.map((d, i) => svg('path', { d, class: `s${i}` })),
    svg('path', { d: borders(), class: 'halo' }), svg('path', { d: borders(), class: 'border' }),
    ...CITIES.flatMap(([name, lon, lat]) => {
      const cx = X(lon * 20), cy = Y(lat * 20 - 1);
      const label = svg('text', { x: cx + 6, y: cy + 4, class: name === 'Groningen' ? 'north' : '' });
      label.textContent = name;
      return [svg('circle', { cx, cy, r: 2.6 }), label];
    }),
    svg('rect', { id: 'cursor', width: EW, height: NS, visibility: 'hidden' }),
  );
  legend(scale);
  table();
  mark();
}

let borderPath;
function borders() {
  if (borderPath) return borderPath;
  borderPath = '';
  const { X, Y, NS, EW } = frame;
  for (const [x, y, province] of meta.squares.filter(inFrame)) {
    const differs = (other) => other !== undefined && meta.squares[other][2] !== province && meta.squares[other][2] >= 0 && province >= 0;
    if (differs(at.get(`${x + 1},${y}`))) borderPath += `M${X(x + 1).toFixed(2)} ${Y(y)}v${NS}`;
    if (differs(at.get(`${x},${y - 1}`))) borderPath += `M${X(x).toFixed(2)} ${Y(y - 1)}h${EW}`;
  }
  return borderPath;
}

function mark() {
  const cursor = $('cursor');
  if (picked === null) return cursor.setAttribute('visibility', 'hidden');
  const [x, y] = meta.squares[picked];
  if (!values.has(picked)) return cursor.setAttribute('visibility', 'hidden');
  cursor.setAttribute('x', frame.X(x)); cursor.setAttribute('y', frame.Y(y));
  cursor.setAttribute('visibility', 'visible');
}

const checkLink = (name, list) => el('a', { href: `#nakijken?${new URLSearchParams({ species: name, list })}` }, t('openCheck'));
// The first items of a list, and a button that adds the rest.
function firstOf(size, rows, item, props) {
  const list = el('ul', props, rows.slice(0, size).map(item));
  if (rows.length <= size) return [list];
  const rest = el('p', {}, button(t('andMore', num(rows.length - size)), () => {
    list.append(...rows.slice(size).map(item));
    rest.remove();
    list.children[size].querySelector('a, button')?.focus();
  }));
  return [list, rest];
}
const button = (text, onclick) => el('button', { type: 'button', class: 'link', onclick }, text);

function speciesItem([index, , photo, noPhoto, flags, newest]) {
  const names = data.species[index];
  const counts = [photo && t('withPhoto', num(photo)), noPhoto && t('withoutPhoto', num(noPhoto))].filter(Boolean).join(', ');
  const notes = [!photo ? t('needsVisit') : !newest && t('shielded'), flags & 1 && t('isFar'), flags & 2 && t('hasElsewhere')].filter(Boolean).join(' ');
  return el('li', {},
    el('p', { class: 'species' }, title(names), ' ', tags(names)),
    el('p', { class: 'note' }, `${counts}. ${notes} `, newest && (flags & 1 || names[2]) ? checkLink(names[0], flags & 1 ? 'unusual' : 'gap') : null,
      newest ? [' ', el('a', { href: recordUrl(newest), rel: 'noopener' }, t('openNewest'))] : null));
}

// Choosing a group or species also puts it in the address, so a view can be shared.
function choose(group, latin) {
  const query = new URLSearchParams(group === 'all' ? {} : { group, ...(latin && { species: latin }) });
  location.hash = `kaart${query.size ? `?${query}` : ''}`;
}

function rowsOfGroups() {
  const names = Object.keys(meta.groups);
  const counts = names.map(() => 0);
  for (const row of data.by) if (picked === null || row[0] === picked) counts[row[1]] += row[column()];
  const rows = names.map((name, i) => [name, counts[i]]).filter(([, n]) => n).sort((a, b) => b[1] - a[1]);
  const share = picked === null && !form().red.checked;
  return el('ul', { class: 'rank' }, rows.map(([name, n]) => el('li', {},
    button(groupName(name), () => choose(name)), el('b', {}, num(n)), share ? el('span', {}, pct(n / meta.groups[name].cells)) : null)));
}

function overview() {
  const group = form().group.value;
  if (group === 'all') return [el('h2', {}, t('start')), el('p', {}, t('startText')), rowsOfGroups()];
  if (species !== null) {
    const names = data.species[species];
    const mine = data.lone.filter((row) => row[0] === species);
    return [el('h2', {}, title(names)), el('p', {}, tags(names)), el('p', {}, t('speciesText', t('squaresOf', num(mine.length)))),
      mine.some((row) => row[5] && row[4] & 1) ? el('p', {}, checkLink(names[0], 'unusual')) : '', el('p', {}, button(t('back'), () => choose(group)))];
  }
  const counts = new Map();
  for (const row of data.lone) if (fits(row)) counts.set(row[0], (counts.get(row[0]) ?? 0) + 1);
  const rows = [...counts].sort((a, b) => b[1] - a[1]);
  return [el('h2', {}, t('startSpecies')), el('p', {}, t('startSpeciesText')),
    ...(rows.length ? firstOf(20, rows, ([index, n]) => {
      const names = data.species[index];
      return el('li', {}, button(common(names), () => choose(group, names[0])), el('b', {}, num(n)), el('span', {}, names[2] ? t('red')[names[2]] ?? names[2] : ''));
    }, { class: 'rank' }) : [el('p', {}, t('nothing'))]),
    el('p', {}, button(t('backGroups'), () => choose('all')))];
}

function panel() {
  const box = $('square');
  const held = box.contains(document.activeElement);
  fill(box);
  // The pressed button is gone, so keyboard users continue at the new heading.
  if (held) { box.firstElementChild.tabIndex = -1; box.firstElementChild.focus(); }
}

function fill(box) {
  if (picked === null) return box.replaceChildren(...overview());
  const found = values.get(picked);
  const parts = [el('h2', {}, placeName(meta.squares[picked], meta.provinces)),
    el('p', {}, button(t('close'), () => { picked = null; mark(); panel(); }))];
  if (!found?.n) return box.replaceChildren(...parts, el('p', {}, t('squareNone')));
  if (species !== null) return box.replaceChildren(...parts, el('ul', { class: 'list' }, data.lone.filter((row) => row[0] === species && row[1] === picked).map(speciesItem)));
  parts.push(el('p', {}, t('squareSummary', num(found.n), num(found.total))));
  if (form().group.value === 'all') return box.replaceChildren(...parts, el('p', {}, t('chooseGroup')), rowsOfGroups());
  const rank = ([index, , photo, , flags]) => (data.species[index][2] ? 0 : 4) + (flags & 1 ? 0 : 2) + (photo ? 0 : 1);
  const rows = data.lone.filter((row) => row[1] === picked && fits(row))
    .sort((a, b) => rank(a) - rank(b) || common(data.species[a[0]]).localeCompare(common(data.species[b[0]]), lang()));
  box.replaceChildren(...parts, ...firstOf(60, rows, speciesItem, { class: 'list' }));
}

const reveal = () => $('square').firstElementChild.scrollIntoView({ block: 'nearest' });

function table() {
  const show = isShare() ? pct : num;
  const rows = [...values].filter(([, v]) => v.n).sort((a, b) => b[1].value - a[1].value).slice(0, 50);
  $('map-table').lastElementChild.replaceChildren(el('table', {},
    el('thead', {}, el('tr', {}, el('th', { scope: 'col' }, t('place')), el('th', { scope: 'col' }, t('value')))),
    el('tbody', {}, rows.map(([square, v]) => el('tr', {},
      el('td', {}, el('button', { type: 'button', class: 'link', onclick: () => { pick(square); reveal(); } },
        `${placeName(meta.squares[square], meta.provinces)} (${(meta.squares[square][1] / 20).toFixed(2)}, ${(meta.squares[square][0] / 20).toFixed(2)})`)),
      el('td', {}, show(v.value)))))));
}

function pick(square) {
  picked = square;
  mark(); panel();
  const { n, total } = values.get(square);
  $('said').textContent = `${placeName(meta.squares[square], meta.provinces)}: ${num(n)} / ${num(total)}`;
}

function under(event) {
  const map = $('map');
  const point = new DOMPoint(event.clientX, event.clientY).matrixTransform(map.getScreenCTM().inverse());
  const square = at.get(`${Math.floor(point.x / frame.EW) + frame.left},${frame.top - Math.floor(point.y / frame.NS)}`);
  return values.has(square) ? square : undefined;
}

function hover(event) {
  const tip = $('map-tip');
  const square = under(event);
  tip.hidden = square === undefined;
  if (tip.hidden) return;
  const { n, total } = values.get(square);
  tip.replaceChildren(el('b', {}, `${num(n)} / ${num(total)}`), ` ${placeName(meta.squares[square], meta.provinces)}`);
  const frame = $('map').parentElement.getBoundingClientRect();
  const x = event.clientX - frame.left;
  tip.style.left = `${Math.min(x + 14, frame.width - tip.offsetWidth)}px`;
  tip.style.top = `${event.clientY - frame.top + 18}px`;
}

function keys(event) {
  const move = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] }[event.key];
  if (!move) return;
  event.preventDefault();
  if (picked === null) return pick([...values].reduce((best, next) => (next[1].value > best[1].value ? next : best))[0]);
  let [x, y] = meta.squares[picked];
  for (let i = 0; i < 90; i++) {
    x += move[0]; y += move[1];
    const square = at.get(`${x},${y}`);
    if (values.has(square)) return pick(square);
  }
}

let latest = 0;
async function refresh(latin) {
  const mine = ++latest;
  $('map').classList.add('waiting');
  const next = await load(`g/${form().group.value}`);
  if (mine !== latest) return;
  data = next;
  if (latin !== undefined) species = data.species?.findIndex((names) => names[0] === latin) ?? -1;
  if (species < 0) species = null;
  $('map').classList.remove('waiting');
  draw(); panel();
}

export function init(loaded, fail) {
  meta = loaded;
  at = new Map(meta.squares.map(([x, y], i) => [`${x},${y}`, i]));
  frame = grid(meta.squares);
  $('map').setAttribute('viewBox', frame.viewBox);
  $('map').addEventListener('pointermove', hover);
  $('map').addEventListener('pointerleave', () => { $('map-tip').hidden = true; });
  $('map').addEventListener('click', (event) => { const square = under(event); if (square !== undefined) { pick(square); reveal(); } });
  $('map').addEventListener('keydown', keys);
  $('map-filters').addEventListener('change', (event) => {
    if (event.target.name === 'group') { picked = null; choose(event.target.value); } else refresh().catch(fail);
  });
}

export async function show(query) {
  const names = Object.keys(meta.groups).sort((a, b) => groupName(a).localeCompare(groupName(b), lang()));
  options(form().group, ['all', ...names].map((g) => [g, groupName(g)]));
  options(form().measure, [['count', t('count')], ['share', t('share')]]);
  const sum = (key) => Object.values(meta.groups).reduce((n, g) => n + g[key], 0);
  $('map-lead').replaceChildren(t('mapLead', num(sum('lone')), pct(sum('lone') / sum('cells'))), el('a', { href: '#nakijken' }, t('openList')), '.');
  const group = query.get('group');
  form().group.value = meta.groups[group] ? group : 'all';
  await refresh(query.get('species') ?? '');
}
