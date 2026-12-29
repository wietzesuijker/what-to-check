import { el, load, options, remember, svg, undelta } from './dom.js';
import { lang, num, pct, t } from './i18n.js';
import { grid, inFrame } from './evidence.js';
import { fieldTodayControl, gapColumn, seasonShare, seasonSpark, seasonedGroupNodes, shareNote } from './field.js';
import { bindMapLocate } from './near.js';
import { squareCsvButton } from './tables.js';
import { CITIES, bare, common, groupName, placeName, plain, provinceLink, recordUrl, tags, title } from './names.js';

const STEPS = 4;
const $ = (id) => document.getElementById(id);
// The group on the map changes together with its data. The form can already show the next one.
let meta, data, group, expert, picked = null, species = null, values = new Map(), at, frame, near = null, mapLocate, autoField = false;

const form = () => $('map-filters').elements;
// The order in which the counts in g/all.json combine these filters.
const TICKS = ['red', 'alone', 'nophoto'];
const ticked = (name) => form()[name].checked;
// The filters in words, behind a text that says what is counted.
const kept = () => { const names = TICKS.filter(ticked).map((name) => t('only')[name]); return names.length ? ` (${names.join(', ')})` : ''; };
const column = () => TICKS.reduce((n, name, i) => n + (ticked(name) << i), 2);
const fits = ([index, , photo, , flags], { species } = data, on = ticked) => (!on('red') || species[index][2]) && (!on('alone') || !(flags & 2)) && (!on('nophoto') || !photo);

// One species has three states per square: approved by an expert, automatic only, or not reported.
function computeSpecies() {
  for (const [square] of data.totals) if (inFrame(meta.squares[square])) values.set(square, { state: 'none', value: 0 });
  for (const square of expert ?? []) if (values.has(square)) values.set(square, { state: 'expert', value: 0 });
  for (const [index, square, photo, noPhoto] of data.lone) {
    if (index === species && values.has(square)) values.set(square, { state: 'auto', value: photo + noPhoto });
  }
}

function compute() {
  const { red } = form();
  const lone = new Map();
  values = new Map();
  if (species !== null) return computeSpecies();
  if (group === 'all') {
    for (const row of data.by) lone.set(row[0], (lone.get(row[0]) ?? 0) + row[column()]);
  } else {
    for (const row of data.lone) if (fits(row)) lone.set(row[1], (lone.get(row[1]) ?? 0) + 1);
  }
  for (const [square, all, listed] of data.totals) {
    const total = red.checked ? listed : all;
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

const FILL = { expert: 'known', auto: 's2', none: 's0' };
const keyItem = (colour, text) => el('li', {}, el('span', { class: `key ${colour}` }), text);

function legend({ cuts, low, high }) {
  if (species !== null) {
    return $('legend').replaceChildren(el('p', {}, title(data.species[species])),
      el('ul', {}, Object.keys(FILL).map((state) => keyItem(FILL[state], t('states')[state]))));
  }
  const share = isShare();
  const show = share ? pct : num;
  const edges = [low, ...cuts];
  const items = low === undefined ? [] : edges.map((from, i) => {
    const to = i + 1 < edges.length ? (share ? edges[i + 1] : edges[i + 1] - 1) : high;
    return keyItem(`s${step(i, edges.length)}`, from === to ? show(from) : `${show(from)}–${show(to)}`);
  });
  $('legend').replaceChildren(
    el('p', {}, t(share ? 'legendShare' : 'legendCount') + kept()),
    el('ul', {}, keyItem('s0', t('none')), items),
  );
}
// With fewer classes than colours, spread them over the whole ramp.
const step = (i, n) => (n === 1 ? 2 : 1 + Math.round((i * (STEPS - 1)) / (n - 1)));

function draw() {
  compute();
  const { NS, EW } = frame;
  const scale = breaks();
  const paths = {};
  for (const [square, { value, state }] of values) {
    const [x, y] = meta.squares[square];
    const fill = FILL[state] ?? `s${value ? step(scale.cuts.filter((cut) => value >= cut).length, scale.cuts.length + 1) : 0}`;
    paths[fill] = (paths[fill] ?? '') + frame.path([[x, y]]);
  }
  const map = $('map');
  map.setAttribute('aria-label', `${t('map')}: ${species === null ? groupName(group) : common(data.species[species])}`);
  map.replaceChildren(
    ...Object.entries(paths).map(([fill, d]) => svg('path', { d, class: fill })),
    svg('path', { d: borders(), class: 'halo' }), svg('path', { d: borders(), class: 'border' }),
    svg('g', { id: 'labels' }),
    ...['cursor-edge', 'cursor'].map((id) => svg('rect', { id, width: EW, height: NS, visibility: 'hidden' })),
  );
  legend(scale);
  table();
  mark();
}

// The squares that show whole. The view is 19.1 columns by 11.7 rows.
const inView = ([x, y], columns = 9) => !near || (Math.abs(x - near[0]) <= columns && Math.abs(y - near[1]) <= 5.3);

// Close up, the largest places in view that leave room for each other and for the chosen square.
function labels() {
  const { X, Y, NS, EW } = frame;
  const shown = near ? [] : meta.places.filter(([name]) => CITIES.includes(name));
  if (near) {
    // From the dot to the end of the name, in columns. A letter is about a third of a column wide.
    const span = ([name, x]) => { const long = 1 + bare(name).length * 0.4; return x > near[0] ? [x - long, x + 0.5] : [x - 0.5, x + long]; };
    const clash = (one, other) => {
      const [from, to] = span(one), [start, end] = span(other), rows = Math.abs(one[2] - other[2]);
      return rows === 0 ? from < end && start < to : rows === 1 && Boolean(one[0] && other[0]) && Math.abs(one[1] - other[1]) < 3;
    };
    if (values.has(picked) && inView(meta.squares[picked])) {
      const [x, y] = meta.squares[picked];
      shown.push(meta.places.find((place) => place[1] === x && place[2] === y) ?? ['', x, y]);
    }
    for (const place of meta.places) if (inView(place.slice(1), 8) && !shown.some((other) => clash(place, other))) shown.push(place);
  }
  $('labels').replaceChildren(...shown.filter(([name]) => name).flatMap(([name, x, y]) => {
    const cx = X(x + 0.5), cy = Y(y) + NS / 2;
    const left = near ? x > near[0] : false;
    const label = svg('text', { x: cx + (left ? -1 : 1) * (near ? 4.4 : 6), y: cy + (near ? 2 : 4), 'text-anchor': left ? 'end' : 'start', class: name === 'Groningen' ? 'north' : '' });
    label.textContent = bare(name);
    return [svg('circle', { cx, cy, r: near ? 1 : 2.6 }), label];
  }));
  // From the middle to the edge of the close view, less the gap beside the dot. One place name is longer.
  const room = X(9.2) - X(0) - 4.4;
  if (near) for (const label of $('labels').querySelectorAll('text')) if (label.getComputedTextLength() > room) { label.setAttribute('textLength', room); label.setAttribute('lengthAdjust', 'spacingAndGlyphs'); }
}

// A square is too small for a finger, so a tap first brings its surroundings close.
const ZOOM = 5;
const byFinger = matchMedia('(max-width: 52rem), (pointer: coarse)');
// Near holds the column and row in the middle of the view, which stays inside the country's frame.
function zoom(square) {
  const { X, Y, NS, EW, viewBox } = frame;
  const [left, top, width, height] = viewBox.split(' ').map(Number);
  const wide = width / ZOOM, high = height / ZOOM;
  near = null;
  if (square !== null) {
    const [column, row] = meta.squares[square];
    const x = Math.min(Math.max(X(column + 0.5) - wide / 2, left), left + width - wide);
    const y = Math.min(Math.max(Y(row) + NS / 2 - high / 2, top), top + height - high);
    near = [frame.left + (x + wide / 2) / EW - 0.5, frame.top - (y + high / 2) / NS + 0.5];
    $('map').setAttribute('viewBox', `${x} ${y} ${wide} ${high}`);
  } else $('map').setAttribute('viewBox', viewBox);
  $('map').classList.toggle('near', Boolean(near));
  $('whole').hidden = !near;
  $('said').textContent = near ? t('zoomed', placeName(meta.squares[square], meta)) : t('zoomedOut');
  labels();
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
  const shown = picked !== null && values.has(picked);
  for (const cursor of [$('cursor-edge'), $('cursor')]) {
    cursor.setAttribute('visibility', shown ? 'visible' : 'hidden');
    if (!shown) continue;
    const [x, y] = meta.squares[picked];
    cursor.setAttribute('x', frame.X(x)); cursor.setAttribute('y', frame.Y(y));
  }
  labels();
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

function speciesItem([index, , photo, noPhoto, flags, newest, year]) {
  const names = data.species[index];
  const counts = [photo && t('withPhoto', num(photo)), noPhoto && t('withoutPhoto', num(noPhoto))].filter(Boolean).join(', ');
  const encoded = !photo ? data.season?.[index] : '';
  const share = encoded ? seasonShare(encoded) : null;
  const notes = [!photo && t('needsVisit', year), share !== null && shareNote(share), flags & 1 && t('isFar'), flags & 2 && t('hasElsewhere')].filter(Boolean).join(' ');
  return el('li', {},
    el('p', { class: 'species' }, title(names), ' ', tags(names)),
    el('p', { class: encoded ? 'field-meta' : 'note' }, encoded ? seasonSpark(encoded) : null,
      el('span', { class: 'note' }, `${counts}. ${notes} `, newest && (flags & 1 || names[2]) ? checkLink(names[0], flags & 1 ? 'unusual' : 'gap') : null,
        newest ? [' ', el('a', { href: recordUrl(newest), rel: 'noopener' }, t('openNewest'))] : null)));
}

// Every choice is in the address, so a view can be shared.
function address(chosen, latin) {
  const [x, y] = meta.squares[picked] ?? [];
  return new URLSearchParams({
    ...(chosen !== 'all' && { group: chosen }), ...(latin && { species: latin }), ...(form().measure.value === 'share' && { measure: 'share' }),
    ...Object.fromEntries(TICKS.filter(ticked).map((name) => [name, 1])), ...(picked !== null && { square: `${x},${y}` }),
  });
}
let noting, noted = -Infinity;
function note() {
  // Safari limits address changes, and a held arrow key passes many squares.
  clearTimeout(noting);
  const write = () => { noted = performance.now(); remember('kaart', address(form().group.value, asked)); };
  const wait = noted + 300 - performance.now();
  if (wait > 0) noting = setTimeout(write, wait); else write();
}
function choose(chosen, latin) {
  clearTimeout(noting);
  const query = address(chosen, latin);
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
  if (group === 'all') return [el('h2', {}, t('start')), el('p', {}, t('startText')), rowsOfGroups()];
  if (species !== null) {
    const names = data.species[species];
    const mine = data.lone.filter((row) => row[0] === species);
    return [el('h2', {}, title(names)), el('p', {}, tags(names)), el('p', {}, t('speciesText', t('squaresOf', num(mine.length)), t('squaresOf', num(expert.length)))),
      mine.some((row) => row[5] && row[4] & 1) ? el('p', {}, checkLink(names[0], 'unusual')) : '', el('p', {}, button(t('back'), () => choose(group)))];
  }
  const counts = new Map();
  for (const row of data.lone) if (fits(row)) counts.set(row[0], (counts.get(row[0]) ?? 0) + 1);
  const rows = [...counts].sort((a, b) => b[1] - a[1]);
  return [el('h2', {}, t('startSpecies')), el('p', {}, t('startSpeciesText', kept())),
    ...(rows.length ? firstOf(20, rows, ([index, n]) => {
      const names = data.species[index];
      return el('li', {}, button(common(names), () => choose(group, names[0])), el('b', {}, num(n)), el('span', {}, names[2] ? t('red')[names[2]] ?? names[2] : ''));
    }, { class: 'rank' }) : [el('p', {}, t('nothing'))]),
    el('p', {}, button(t('backGroups'), () => choose('all')))];
}

// What a first photo did in the last full year, for whoever looks for places without one.
function photoNote() {
  const [year, { photo, plain, listed, groups }] = Object.entries(meta.revisit).at(-1), [, all, auto] = meta.years.find((row) => row[0] === Number(year));
  $('photo-note').hidden = !ticked('nophoto') || species !== null;
  $('photo-note').replaceChildren(t('photoNote', year, pct(photo[1]), pct(plain[1]), pct((all - auto) / all)), ' ',
    group === 'all' ? t('photoListed', pct(listed[1])) : groups[group] ? t('photoGroup', groupName(group), pct(groups[group][1])) : t('photoFew', groupName(group)),
    ' ', el('a', { href: '#methode?foto' }, t('photoHow')), '. ', t('photoCare'));
}

function announce() {
  $('said').textContent = picked === null ? '' : `${placeName(meta.squares[picked], meta)}: ${values.has(picked) ? describe(picked) : t('nothing')}`;
}

function panel() {
  const box = $('square');
  const held = box.contains(document.activeElement);
  fill(box);
  box.firstElementChild.id = 'square-title';
  announce();
  // The pressed button is gone, so keyboard users continue at the new heading.
  if (held) { box.firstElementChild.tabIndex = -1; box.firstElementChild.focus(); }
}

function fill(box) {
  const openField = autoField; autoField = false;
  if (picked === null) return box.replaceChildren(...overview());
  const found = values.get(picked);
  const parts = [el('h2', {}, placeName(meta.squares[picked], meta)),
    el('p', { class: 'square-actions' }, button(t('close'), () => { picked = null; mark(); panel(); note(); }),
      el('button', { type: 'button', class: 'link mobile-only', onclick: () => { $('map').closest('figure').scrollIntoView({ block: 'start' }); $('map').focus({ preventScroll: true }); } }, t('backToMap')))];
  if (species !== null && found?.state !== 'auto') return box.replaceChildren(...parts, el('p', {}, t('squareStates')[found?.state ?? 'none']));
  const field = species === null && group === 'all' && fieldTodayControl({ square: picked, groupNames: Object.keys(meta.groups), allBy: data.by, meta, at, fits, column: gapColumn(column()), autoOpen: openField, empty: !found?.n,
    onPickSquare: (sq, open) => { autoField = Boolean(open); if (byFinger.matches) zoom(sq); pick(sq); $('square').scrollIntoView({ block: 'start' }); } });
  if (species === null && !found?.n) return box.replaceChildren(...parts, el('p', {}, t(!found || ticked('alone') || ticked('nophoto') ? 'nothing' : 'squareNone')), ...(field ? [field] : []));
  if (species !== null) return box.replaceChildren(...parts, el('ul', { class: 'list' }, data.lone.filter((row) => row[0] === species && row[1] === picked).map(speciesItem)));
  parts.push(el('p', {}, t('squareSummary', num(found.n), num(found.total), kept())), el('p', { class: 'note' }, t('squareCare')),
    squareCsvButton({ square: picked, wanted: group === 'all' ? Object.keys(meta.groups) : [group], meta, only: () => TICKS.filter(ticked), fits }));
  if (group === 'all') return box.replaceChildren(...parts, ...(field ? [field] : []), el('p', {}, t('chooseGroup')), rowsOfGroups());
  const rank = ([index, , photo, , flags]) => (data.species[index][2] ? 0 : 4) + (flags & 1 ? 0 : 2) + (photo ? 0 : 1);
  const matched = data.lone.filter((row) => row[1] === picked && fits(row));
  if (ticked('nophoto') && data.season) return box.replaceChildren(...parts, ...seasonedGroupNodes(matched, data, firstOf, speciesItem));
  const rows = matched.sort((a, b) => rank(a) - rank(b) || (b[6] ?? 0) - (a[6] ?? 0) || common(data.species[a[0]]).localeCompare(common(data.species[b[0]]), lang()));
  box.replaceChildren(...parts, ...firstOf(60, rows, speciesItem, { class: 'list' }));
}

const reveal = () => $('square').firstElementChild.scrollIntoView({ block: 'nearest' });

function table() {
  const show = isShare() ? pct : num;
  // Up to two thousand rows, so they are only made when someone looks.
  if (!$('map-table').open) return;
  const rows = [...values].filter(([, v]) => v.value).sort((a, b) => b[1].value - a[1].value);
  $('map-table').lastElementChild.replaceChildren(el('table', {},
    el('thead', {}, el('tr', {}, el('th', { scope: 'col' }, t('place')), el('th', { scope: 'col' }, t('value')))),
    el('tbody', {}, rows.map(([square, v]) => el('tr', {},
      el('td', {}, el('button', { type: 'button', class: 'link', onclick: () => { pick(square); reveal(); } },
        `${placeName(meta.squares[square], meta)} (${(meta.squares[square][1] / 20).toFixed(2)}, ${(meta.squares[square][0] / 20).toFixed(2)})`)),
      el('td', {}, show(v.value)))))));
}

function describe(square) {
  const { n, total, state, value } = values.get(square);
  if (state === 'auto') return t('autoRecords', num(value));
  return state ? t('states')[state] : t('ofSpecies', num(n), num(total));
}
function pick(square) {
  picked = square;
  if (!inView(meta.squares[square])) zoom(square);
  mark(); panel(); note();
}
function under(event) {
  const point = new DOMPoint(event.clientX, event.clientY).matrixTransform($('map').getScreenCTM().inverse());
  return at.get(`${Math.floor(point.x / frame.EW) + frame.left},${frame.top - Math.floor(point.y / frame.NS)}`);
}
function hover(event) {
  if (event.pointerType === 'touch') return;
  const tip = $('map-tip'), square = under(event);
  tip.hidden = !values.has(square);
  if (tip.hidden) return;
  tip.replaceChildren(el('b', {}, describe(square)), ` ${placeName(meta.squares[square], meta)}`);
  const box = $('map').parentElement.getBoundingClientRect();
  tip.style.left = `${Math.min(event.clientX - box.left + 14, box.width - tip.offsetWidth)}px`;
  tip.style.top = `${event.clientY - box.top + 18}px`;
}

function keys(event) {
  const move = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] }[event.key];
  if (!move) return;
  event.preventDefault();
  const all = [...values], close = all.filter(([square]) => inView(meta.squares[square]));
  if (!all.length) return;
  if (picked === null) return pick((close.length ? close : all).reduce((best, next) => (next[1].value > best[1].value ? next : best))[0]);
  let [x, y] = meta.squares[picked];
  for (let i = 0; i < 90; i++) {
    x += move[0]; y += move[1];
    const square = at.get(`${x},${y}`);
    if (values.has(square)) return pick(square);
  }
}

let latest = 0, asked;
async function refresh(latin) {
  const mine = ++latest;
  asked = latin;
  const wanted = form().group.value;
  $('map').classList.add('waiting');
  try {
    const next = await load(`g/${wanted}`);
    const index = next.species?.findIndex((names) => names[0] === latin) ?? -1;
    const approved = index < 0 ? null : (await load(`e/${wanted}`))[index];
    if (mine !== latest) return;
    data = next;
    group = wanted;
    species = index < 0 ? null : index;
    asked = index < 0 ? undefined : latin;
    expert = approved && undelta(approved);
  } finally { if (mine === latest) $('map').classList.remove('waiting'); }
  draw(); panel(); photoNote();
}

let findable;
async function fillNames() {
  if (findable && meta.places.length && $('map-names').lang === lang()) return;
  findable = await load('species');
  if (!meta.places.length) {
    meta.places = await load('places').catch(() => []);
    if (data) labels();
  }
  $('map-names').lang = lang();
  $('map-names').replaceChildren(...[...meta.places.map(([name]) => name), ...findable.map(common)].map((value) => el('option', { value })));
}

function visit([name, x, y]) {
  const square = at.get(`${x},${y}`);
  if (!values.has(square)) { $('find-note').textContent = t('placeNone', name); return; }
  if (byFinger.matches) zoom(square);
  pick(square); reveal();
}

// Goes to a species, or to the square of a town.
async function find(text) {
  const wanted = plain(text);
  $('find-note').textContent = wanted ? t('loading') : '';
  if (!wanted) return;
  try { await fillNames(); } finally { $('find-note').textContent = ''; }
  const town = (test) => meta.places.find(([name]) => test(plain(name)));
  const kind = (test) => findable.find((entry) => [entry[0], entry[1]].some((name) => name && test(plain(name))));
  const same = (name) => name === wanted;
  const starts = (name) => name.startsWith(wanted);
  const exact = kind(same);
  const place = town(same) ?? (!exact && !kind(starts) && town(starts));
  const province = provinceLink(text, meta.provinces);
  if (place && !exact) { if (byFinger.matches) form().find.blur(); visit(place); if (province) $('find-note').append(' ', province); return; }
  const hit = exact ?? (province ? null : kind(starts) ?? kind((name) => name.includes(wanted)));
  if (!hit) { $('find-note').replaceChildren(province ?? (meta.places.length ? t('findNone', text.trim()) : t('failed'))); return; }
  if (!hit[2]) { $('find-note').textContent = t('withheld', common(hit)); return; }
  if (byFinger.matches) form().find.blur();
  picked = null;
  if (near) zoom(null);
  mark(); panel();
  choose(hit[2], hit[0]);
}

function syncMapMore() {
  const active = $('map-filters').classList.contains('all') ? 0 : TICKS.filter(ticked).length;
  $('map-more-filters').textContent = active ? t('moreFiltersCount', active) : t('moreFilters');
}
function allMapFilters(open) {
  $('map-filters').classList.toggle('all', open);
  $('map-more-filters').setAttribute('aria-expanded', String(open));
  syncMapMore();
}

export function init(loaded, report) {
  // An error on the map is of no use to someone who has left it.
  const fail = (error) => { if (!$('view-kaart').hidden) report(error); };
  meta = loaded;
  at = new Map(meta.squares.map(([x, y], i) => [`${x},${y}`, i]));
  frame = grid(meta.squares);
  $('map').setAttribute('viewBox', frame.viewBox);
  $('map').addEventListener('pointermove', hover);
  $('map').addEventListener('pointerleave', () => { $('map-tip').hidden = true; });
  $('map').addEventListener('click', (event) => {
    const square = under(event);
    if (square === undefined) return;
    // Land without a value still zooms, the open sea does not.
    if (!values.has(square) && (near || !(meta.squares[square][2] >= 0))) return;
    if (byFinger.matches && !near) return zoom(square);
    pick(square);
    reveal();
  });
  $('whole').addEventListener('click', () => { zoom(null); $('map').focus({ preventScroll: true }); });
  $('map').addEventListener('keydown', keys);
  $('map-filters').addEventListener('change', (event) => {
    const { name, value } = event.target;
    if (name === 'find') return value === sought ? undefined : seek(value);
    $('find-note').textContent = '';
    if (name === 'group') { picked = null; return choose(value); }
    remember('kaart', address(form().group.value, asked));
    syncMapMore();
    const done = refresh(asked), mine = latest;
    done.catch((error) => { if (mine === latest) fail(error); });
  });
  $('map-more-filters').addEventListener('click', () => allMapFilters(!$('map-filters').classList.contains('all')));
  mapLocate = bindMapLocate({ getMeta: () => meta, isHidden: () => $('view-kaart').hidden,
    onNote: (text) => { $('find-note').textContent = text; },
    onSquare: (square) => { if (byFinger.matches) zoom(square); pick(square); $('map').closest('figure').scrollIntoView({ block: 'start' }); } });
  $('map-filters').addEventListener('submit', (event) => event.preventDefault());
  // While its suggestions are open, Safari sends no change event on Enter, only a late one when the field is left.
  let sought;
  const seek = (text) => { sought = text; return find(text).catch(fail); };
  form().find.addEventListener('keydown', (event) => { if (event.key === 'Enter') setTimeout(() => seek(form().find.value)); });
  form().find.addEventListener('focus', () => { sought = undefined; fillNames().catch(() => { /* a search tries again and reports it */ }); });
  $('map-table').addEventListener('toggle', table);
  // The names can arrive after the first drawing.
  load('places').then((list) => { meta.places = list; if (data) labels(); }, () => {});
}

export async function show(query) {
  $('find-note').textContent = '';
  const names = Object.keys(meta.groups).sort((a, b) => groupName(a).localeCompare(groupName(b), lang()));
  options(form().group, ['all', ...names].map((g) => [g, groupName(g)]));
  options(form().measure, [['count', t('count')], ['share', t('share')]]);
  const sum = (key) => Object.values(meta.groups).reduce((n, g) => n + g[key], 0);
  $('map-lead').replaceChildren(t('mapLead', num(sum('lone')), pct(sum('lone') / sum('cells'))), el('a', { href: '#nakijken' }, t('openList')), '.');
  const wanted = query.get('group');
  form().group.value = meta.groups[wanted] ? wanted : 'all';
  form().measure.value = query.get('measure') === 'share' ? 'share' : 'count';
  for (const name of TICKS) form()[name].checked = query.has(name);
  if (TICKS.some((name) => query.has(name))) allMapFilters(true); else syncMapMore();
  mapLocate?.sync();
  clearTimeout(noting);
  const before = picked;
  picked = at.get(query.get('square')) ?? null;
  if (picked === null || !inFrame(meta.squares[picked])) { picked = null; query.delete('square'); }
  remember('kaart', query);
  await refresh(query.get('species') ?? undefined);
  if (picked !== null && picked !== before && (byFinger.matches || !inView(meta.squares[picked]))) { zoom(picked); announce(); }
}
