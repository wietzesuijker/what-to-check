import { csv, load, el, menu, options, own, remember, save, setOwn } from './dom.js';
import { lang, num, t } from './i18n.js';
import { detail, state, tile } from './card.js';
import { route, spread } from './cover.js';
import { GAP, OFF_SEASON } from './evidence.js';
import { once } from './tables.js';
import { DEFAULT_RADIUS, RADII, formatNearParam, nextRadius, parseNearParam, shareLabel, squareDistanceKm } from './locate.js';
import { createLightbox } from './lightbox.js';
import { createNear } from './near.js';
import { renderNearMap } from './nearmap.js';
import { common, groupName, placeName, recordUrl, title } from './names.js';
import { holds, outline, ranks } from './taxa.js';

const SIZE = 12;
const TICKS = ['red', 'alone', 'museum'];
const SEVERITY = ['CR', 'EN', 'VU', 'NT', 'RE', 'REW'];
const $ = (id) => document.getElementById(id);
const form = () => $('check-filters').elements;
const narrow = () => typeof matchMedia === 'function' && matchMedia('(max-width: 52rem)').matches;
const coarse = () => typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;
let meta, data, typing, lightbox;
// The filtered list, one row of records per species and square, and the place of the visitor in it.
let rows = [], first = 0, chosen = 0;
// The address names the record once the visitor has moved, so a reload or a shared link opens it.
let moved = false, noting, written;
// The record a link asked for, as long as the list lacks it and the visitor has not moved on.
let missing, distCache = null, pinnedSquare = null, nearRows = [];

const KEY = 'seen';
// Record number to 'looked' or 'opened', kept in this browser.
const stored = () => { try { return JSON.parse(localStorage.getItem(KEY)) ?? {}; } catch { return {}; } };
let seen = stored();
const mark = ([[id]], status) => {
  // A second tab may have added records since.
  seen = { ...seen, ...stored() };
  if (seen[id] !== 'opened') seen[id] = status;
  try { localStorage.setItem(KEY, JSON.stringify(seen)); } catch { /* kept in memory instead */ }
};

const near = createNear({
  getMeta: () => meta,
  isHidden: () => $('view-nakijken').hidden,
  isProvinceAll: () => form().province.value === 'all',
  onApply: () => {
    distCache = null; pinnedSquare = null; moved = false;
    form().province.value = 'all';
    setOwn('province', 'all');
    if (!form().km.value) form().km.value = String(DEFAULT_RADIUS);
    syncOrderOptions();
    form().order.value = 'near';
    draw(); keep();
  },
  onClear: ({ redraw }) => {
    distCache = null; pinnedSquare = null;
    if (form().order.value === 'near') form().order.value = 'far';
    if (redraw) { moved = false; draw(); keep(); }
  },
});

const inList = ([, , , , , km, flags], list = form().list.value) => (list === 'gap' ? flags & GAP : km || flags & OFF_SEASON);
const shortLocation = () => { const loc = near.current(); return loc?.town || loc?.label || ''; };
const maxKm = () => (!near.current() || form().km.value === 'all' ? Infinity : Number(form().km.value || DEFAULT_RADIUS));

function distOf(square) {
  const loc = near.current();
  if (!loc) return null;
  if (!distCache) distCache = new Map();
  if (!distCache.has(square)) distCache.set(square, squareDistanceKm(loc.lat, loc.lon, meta.squares[square]));
  return distCache.get(square);
}

function awayText(square) {
  const away = distOf(square);
  if (away === null) return null;
  return away === 0 ? t('sameSpot') : t('awayFrom', num(Math.max(1, Math.round(away))), shortLocation());
}

function filtered(list = form().list.value, { useRadius = true, usePinned = true, useTaxon = true } = {}) {
  const { group, taxon, province, species, red, alone, museum } = form();
  const gap = list === 'gap';
  const wanted = species.value.trim().toLowerCase();
  const limit = useRadius ? maxKm() : Infinity;
  const pin = usePinned ? pinnedSquare : null;
  let found = data.records.filter((record) => {
    const [, index, square, , , , , , , , sources] = record;
    const names = data.species[index];
    return inList(record, list)
      && (group.value === 'all' || data.groups[index] === group.value)
      && (!useTaxon || !taxon.value || ranks(data, index).includes(taxon.value))
      && (province.value === 'all' || meta.squares[square][2] === Number(province.value))
      && (!red.checked || names[2]) && (!alone.checked || !sources)
      && (!museum.checked || data.specimens[`${index},${square}`])
      && (!wanted || names[0].toLowerCase().includes(wanted) || names[1]?.toLowerCase().includes(wanted) || data.families[index].toLowerCase().startsWith(wanted))
      && (limit === Infinity || distOf(square) <= limit)
      && (pin === null || square === pin);
  });
  const rank = (row) => SEVERITY.indexOf(data.species[row[1]][2]);
  if (gap) found = found.sort((a, b) => rank(a) - rank(b));
  if (near.current() && form().order.value === 'near') found = [...found].sort((a, b) => distOf(a[2]) - distOf(b[2]));
  return found;
}

// One card per species and square, so a much visited spot does not fill the list.
function bySpot(records) {
  const spots = new Map();
  for (const record of records) {
    const key = `${record[1]},${record[2]}`;
    if (spots.has(key)) spots.get(key).push(record); else spots.set(key, [record]);
  }
  return [...spots.values()];
}

// Different species on every page, with the squares at sea still last.
function varied(items) {
  const atSea = ([[, , square]]) => meta.squares[square][2] < 0;
  return [...spread(items.filter((row) => !atSea(row)), SIZE), ...spread(items.filter(atSea), SIZE)];
}

function sortedMost(items) {
  const firstBatch = items.slice(0, 100);
  return t('sortedMost', num(firstBatch.length), num(firstBatch.flat().length));
}

const reasons = (km, flags) => [km && t('farShort', num(km)), flags & OFF_SEASON && t('seasonShort'), flags & GAP && t('gapShort')]
  .filter(Boolean).join('. ').replaceAll('\u00a0', ' ');

// The list as it stands, one line per record, to work through in a spreadsheet.
function download() {
  const loc = near.current();
  const cols = loc ? [...t('listColumns'), t('awayCol', shortLocation())] : t('listColumns');
  const lines = rows.flat().map(([id, index, square, year, day, km, flags, , , , sources]) => {
    const [latin, dutch, red] = data.species[index];
    const base = [recordUrl(id), latin, dutch, groupName(data.groups[index]), new Date(Date.UTC(year, 0, day)).toISOString().slice(0, 10),
      placeName(meta.squares[square], meta), reasons(km, flags), km || '', red && t('red')[red], sources ?? 0];
    return loc ? [...base, Math.round(distOf(square))] : base;
  });
  // A Dutch spreadsheet splits on semicolons, and needs the mark at the start to read accents.
  save(`${t('listFile')}-${meta.archive}.csv`, `\ufeff${csv([cols, ...lines], lang() === 'nl' ? ';' : ',')}`);
}

function miss(id) {
  missing = id;
  $('gone').textContent = id ? t('gone') : '';
}

function syncOrderOptions() {
  const gap = form().list.value === 'gap', loc = near.current();
  const choices = gap
    ? (loc ? [['near', t('orderNear')], ['far', t('orderSeverity')]] : [['far', t('orderSeverity')]])
    : [...(loc ? [['near', t('orderNear')]] : []), ['far', t('orderFar')], ['most', t('orderMost')]];
  options(form().order, choices);
  if (form().order.selectedIndex === -1) form().order.value = loc ? 'near' : 'far';
  form().order.parentElement.hidden = gap && !loc;
}

// A new list starts at the first record the visitor has not looked at, a list shown again at the same record.
function draw(kept) {
  clearTimeout(typing);
  syncOrderOptions();
  near.sync();
  const loc = near.current();
  if (!loc) pinnedSquare = null;
  const unpinned = loc ? bySpot(filtered(form().list.value, { usePinned: false })) : [];
  if (pinnedSquare !== null && !unpinned.some((row) => row[0][2] === pinnedSquare)) pinnedSquare = null;
  nearRows = unpinned;
  const records = filtered();
  const gap = form().list.value === 'gap';
  const nearOrder = Boolean(loc) && form().order.value === 'near';
  const most = !gap && form().order.value === 'most';
  rows = most ? route(records, meta.squares) : nearOrder ? bySpot(records) : varied(bySpot(records));
  const wanted = missing || kept;
  chosen = rows.findIndex((row) => row.some(([id]) => id === wanted));
  moved = chosen >= 0 && (moved || wanted === missing);
  miss(chosen < 0 && missing);
  if (chosen < 0) chosen = Math.max(0, rows.findIndex(([[id]]) => !seen[id]));
  // Every record in this list is on the Red List already.
  form().red.parentElement.hidden = gap;
  $('radius-field').hidden = !loc;
  // A group without records in this list is no choice, unless it is the one chosen.
  const there = new Set(data.records.filter((record) => inList(record)).map((record) => data.groups[record[1]]));
  for (const { value, checked, parentElement } of form().group) parentElement.hidden = value !== 'all' && !checked && !there.has(value);
  outline($('taxa'), data, (most ? route : bySpot)(filtered(undefined, { useTaxon: false }), meta.squares).map(([first]) => first), form().group.value, form().taxon.value, link, narrow() ? 6 : 12);
  $('check-lead').textContent = t(gap ? 'gapLead' : 'checkLead');
  const sortNote = most ? sortedMost(rows)
    : nearOrder ? t(gap ? 'sortedNearGap' : 'sortedNear', shortLocation())
    : t(gap ? 'sortedGap' : 'sorted');
  $('check-count').replaceChildren(el('b', {}, most ? t('foundMost', num(records.length)) : t('found', num(records.length), num(rows.length))),
    rows.length ? ` ${sortNote}` : '');
  $('take').hidden = !rows.length;
  // The draw left every Red List species in.
  $('held-back').hidden = gap || form().red.checked;
  $('held-back').replaceChildren(`${t('heldBack', num(meta.checks.held[0]))} `, el('a', { href: '#methode?loting' }, t('heldBackWhy')), '.');
  $('works').hidden = gap;
  const top = meta.swaps.bands.at(-1);
  $('works').replaceChildren(`${t('works', once(meta.backtest.rules.listed[2]), num(top.seen), num(top.renames), num(top.from * 100))} `, el('a', { href: '#methode?werkt' }, t('worksHow')), '.');
  syncMoreButton();
  batch();
}

const last = () => Math.min(first + SIZE, rows.length);

// On a phone the groups and the photos are rows to swipe. A hidden view has no sizes, so this runs once it shows too.
function inSight(strip, node) {
  if (!node) return;
  const [row, item] = [strip, node].map((e) => e.getBoundingClientRect());
  if (item.left < row.left || item.right > row.right) strip.scrollLeft += item.left - row.left - 16;
}
export function shown() {
  inSight($('tiles'), $('tiles').children[chosen - first]);
  inSight($('groups'), $('groups').querySelector(':checked')?.parentElement);
}

// Twelve photos at a time. Only a new batch builds its tiles again, so photos stay when the visitor picks one.
function batch() {
  const used = document.activeElement;
  first = chosen - chosen % SIZE;
  // Picking can scroll another tile under the pointer, where a double click would pick that one too.
  $('tiles').replaceChildren(...rows.slice(first, last()).map((row, i) => tile(row, data, (event) => event.detail > 1 || pick(first + i), awayText(row[0][2]))));
  $('board').hidden = !rows.length;
  $('back').hidden = !first;
  $('back').textContent = t('previousBatch');
  $('more').hidden = last() >= rows.length;
  $('more').textContent = t('nextBatch', num(Math.min(SIZE, rows.length - last())));
  // The button in use can be gone in the last batch or the first.
  for (const [gone, other] of [['more', 'back'], ['back', 'more']]) if (used === $(gone) && used.hidden) $(other).focus({ preventScroll: true });
  record();
  shown();
}

function record() {
  if (rows.length) {
    const row = rows[chosen];
    const held = $('record').contains(document.activeElement);
    $('record-name').replaceChildren(...title(data.species[row[0][1]]));
    $('open').href = recordUrl(row[0][0]);
    $('record-body').replaceChildren(...detail(row, {
      data, meta, clears: form().list.value !== 'gap' && form().order.value === 'most', awayLabel: awayText(row[0][2]), link,
    }));
    $('prev').disabled = chosen === 0;
    $('next').disabled = chosen === rows.length - 1;
    $('record-pos').textContent = `${num(chosen + 1)} / ${num(rows.length)}`;
    $('record').scrollTop = 0;
    lightbox?.update({ row, data, meta, chosen, total: rows.length, awayLabel: awayText(row[0][2]) });
    // The link or button in use can be gone in the next record.
    if (held && (!document.activeElement.offsetParent || document.activeElement.disabled)) $('record-name').focus({ preventScroll: true });
  } else {
    lightbox?.close();
  }
  renderNearMap({
    container: $('near-map'), loc: near.current(), km: maxKm(), rows: nearRows, meta,
    pinnedSquare, activeSquare: rows[chosen]?.[0][2] ?? null, group: form().group.value,
    placeLabel: shortLocation(),
    onPin: (sq) => { pinnedSquare = sq; moved = false; draw(); keep(); },
  });
  progress();
}

// An empty list names the filters behind it, offers wider distance when a radius hides hits, and checks the other list.
function empty() {
  const { group, taxon, province, species, list, km } = form();
  const loc = near.current();
  const ticks = TICKS.filter((name) => form()[name].checked && !form()[name].parentElement.hidden);
  const parts = [
    group.value !== 'all' && groupName(group.value),
    taxon.value,
    loc && `${shortLocation()} (${km.selectedOptions[0]?.textContent ?? ''})`,
    province.value !== 'all' && meta.provinces[province.value],
    species.value.trim() && `“${species.value.trim()}”`,
    ...ticks.map((name) => form()[name].parentElement.textContent),
  ].filter(Boolean);
  const widen = [];
  if (loc && maxKm() < Infinity) {
    const outside = filtered(list.value, { useRadius: false });
    if (outside.length) {
      const nearest = Math.min(...outside.map((row) => distOf(row[2])));
      const wider = nextRadius(nearest);
      widen.push(`${t('nearestAt', num(Math.max(1, Math.round(nearest))))} `,
        el('button', { type: 'button', class: 'link', onclick: () => { km.value = String(wider); draw(); keep(); } },
          wider === 'all' ? t('widenAll') : t('widenTo', num(wider))), '. ');
    }
  }
  const other = [...list.options].find((option) => !option.selected);
  const there = bySpot(filtered(other.value)).length;
  const params = new URLSearchParams(choices());
  params.set('list', other.value);
  for (const name of ['order', ...TICKS.filter((name) => !ticks.includes(name))]) params.delete(name);
  return [`${t('empty', parts.join(', '))} `, ...widen,
    ...(there ? [el('a', { href: `#nakijken?${params}`, onclick: () => $('check-filters').focus() }, t('emptyOther', num(there), other.text)), '. '] : []),
    el('button', { type: 'button', class: 'link', onclick: clearFilters }, t('clearFilters'))];
}

function clearFilters() {
  near.clear({ redraw: false });
  for (const name of ['order', 'province', 'species']) form()[name].value = START[name];
  for (const name of TICKS) form()[name].checked = false;
  const all = $('groups').querySelector('input');
  all.checked = true;
  all.focus();
  all.dispatchEvent(new Event('input', { bubbles: true }));
}

function progress() {
  const page = rows.slice(first, last());
  for (const [i, node] of [...$('tiles').children].entries()) state(node, seen[page[i][0][0]], first + i === chosen);
  if (rows.length) $('progress').textContent = t('looking', ...[page, rows].flatMap((list) => [list.filter(([[id]]) => seen[id]).length, list.length]));
  else $('progress').replaceChildren(...empty());
  $('current').textContent = [$('progress').textContent, rows.length ? common(data.species[rows[chosen][0][1]]) : ''].join(' ');
}

function pick(index) {
  mark(rows[index], 'looked');
  chosen = index;
  if (index < first || index >= last()) batch(); else record();
  if (narrow()) inSight($('tiles'), $('tiles').children[chosen - first]);
  else $('tiles').children[chosen - first].scrollIntoView({ block: 'nearest', inline: 'nearest' });
  // Near the end of the tiles the sticky record can stick out above the screen.
  if ($('record-name').getBoundingClientRect().top < 0) $('record-name').scrollIntoView({ block: 'nearest' });
  note();
}

function step(by) {
  if (!rows[chosen + by]) return;
  mark(rows[chosen], 'looked');
  pick(chosen + by);
}

// The next or previous twelve.
function turn(by) {
  chosen = first + by * SIZE;
  batch();
  note();
}

function hiddenFilterCount() {
  const { order, species, province } = form();
  const defaultOrder = near.current() ? 'near' : 'far';
  return Number(!order.parentElement.hidden && order.value !== defaultOrder)
    + Number(Boolean(species.value.trim()))
    + Number(narrow() && province.value !== 'all')
    + TICKS.filter((name) => form()[name].checked && !form()[name].parentElement.hidden).length;
}

function syncMoreButton() {
  const open = $('check-filters').classList.contains('all');
  const active = open ? 0 : hiddenFilterCount();
  $('more-filters').textContent = active ? t('moreFiltersCount', active) : t('moreFilters');
}

// Most filters fold away, so the first photos are in sight.
function allFilters(open) {
  $('check-filters').classList.toggle('all', open);
  $('more-filters').setAttribute('aria-expanded', String(open));
  syncMoreButton();
}

// A visitor who comes back gets these again.
const OWN = ['group', 'province'];
// The map and the sample open on the group chosen here.
function carry(group) {
  const kept = new URLSearchParams(menu('kaart').hash.split('?')[1]);
  if ((kept.get('group') ?? 'all') !== group) for (const name of ['group', 'species', 'square']) kept.delete(name);
  if (group !== 'all') kept.set('group', group);
  menu('kaart').setAttribute('href', `#kaart${String(kept) && `?${kept}`}`);
  menu('steekproef').setAttribute('href', `#steekproef${meta.audit[group] ? `?group=${group}` : ''}`);
}

const START = { list: 'unusual', group: 'all', taxon: '', order: 'far', province: 'all', species: '' };
function choices() {
  const loc = near.current(), defaultOrder = loc ? 'near' : 'far';
  const params = Object.keys(START)
    .map((name) => [name, form()[name].value])
    .filter(([name, value]) => value !== (name === 'order' ? defaultOrder : START[name]));
  if (loc) {
    params.push(['near', formatNearParam(loc.lat, loc.lon)]);
    if (shareLabel(loc)) params.push(['place', shareLabel(loc)]);
    if (form().km.value && form().km.value !== String(DEFAULT_RADIUS)) params.push(['km', form().km.value]);
  }
  for (const name of TICKS) if (form()[name].checked) params.push([name, '1']);
  return params;
}
const link = (group, taxon) => `#nakijken?${new URLSearchParams([
  ...choices().filter(([name]) => !['group', 'taxon'].includes(name)), ...Object.entries({ group, taxon }).filter(([, value]) => value)])}`;
function keep() {
  const params = choices();
  if (moved && rows.length) params.push(['record', rows[chosen][0][0]]);
  if (remember('nakijken', params)) written = moved && rows[chosen]?.[0][0];
}
// Safari limits address changes, so stepping fast waits for a pause.
function note() {
  moved = true; miss();
  clearTimeout(noting);
  noting = setTimeout(keep, 300);
}

export function init(loaded) {
  meta = loaded;
  const mine = new URLSearchParams(OWN.map((name) => [name, own(name) ?? 'all']).filter(([, value]) => value !== 'all'));
  if (String(mine)) menu('nakijken').setAttribute('href', `#nakijken?${mine}`);
  // A reload keeps what was on screen, also when that was the whole list.
  if (/^(#nakijken)?$/.test(location.hash) && performance.getEntriesByType('navigation')[0]?.type === 'navigate') history.replaceState(null, '', menu('nakijken').hash || '#nakijken');
  const [view, query] = location.hash.split('?');
  carry((view === '#nakijken' ? new URLSearchParams(query) : mine).get('group') ?? 'all');
  near.bind();
  $('check-filters').addEventListener('input', (event) => {
    if (event.target.name === 'place') return;
    clearTimeout(typing);
    // A redraw fetches photos and Safari limits address changes, so typing a name waits for a pause.
    if (OWN.includes(event.target.name)) for (const name of OWN) setOwn(name, form()[name].value);
    if (event.target.name === 'group') { carry(event.target.value); form().taxon.value = ''; }
    typing = setTimeout(() => { draw(); keep(); }, event.target.name === 'species' ? 300 : 0);
  });
  // Leaving the field at once still keeps the name. Its clear button sends no change event.
  $('check-filters').addEventListener('focusout', (event) => { if (event.target.name !== 'place') keep(); });
  $('more-filters').addEventListener('click', () => allFilters(!$('check-filters').classList.contains('all')));
  $('check-filters').addEventListener('submit', (event) => event.preventDefault());
  $('more').addEventListener('click', () => turn(1));
  $('back').addEventListener('click', () => turn(-1));
  $('prev').addEventListener('click', () => step(-1));
  $('next').addEventListener('click', () => step(1));
  $('take').addEventListener('click', download);
  const openCurrent = () => { mark(rows[chosen], 'opened'); progress(); moved = true; miss(); keep(); };
  $('open').addEventListener('click', openCurrent);
  lightbox = createLightbox({ onStep: step, onOpenRecord: openCurrent });
  $('compare-open').addEventListener('click', (event) => {
    if (!rows.length) return;
    const row = rows[chosen];
    lightbox.open({ row, data, meta, chosen, total: rows.length, awayLabel: awayText(row[0][2]) }, event.currentTarget);
  });
  addEventListener('hashchange', () => { if (!location.hash.startsWith('#nakijken') && location.hash) lightbox.close(); });
  form().species.addEventListener('keydown', (event) => { if (event.key === 'Enter' && coarse()) event.target.blur(); });
  matchMedia('(max-width: 52rem)').addEventListener('change', syncMoreButton);
  // Horizontal swipe across the photo stage steps to the previous or next record without blocking scroll, zoom or edge-back.
  let swipe = null;
  $('record-body').addEventListener('touchstart', (event) => {
    if (event.touches.length !== 1 || (window.visualViewport?.scale ?? 1) > 1.01 || !event.target.closest('.mount .stage')) { swipe = null; return; }
    const touch = event.touches[0];
    if (touch.clientX < 24 || touch.clientX > innerWidth - 24) { swipe = null; return; }
    swipe = { x: touch.clientX, y: touch.clientY, t: Date.now() };
  }, { passive: true });
  $('record-body').addEventListener('touchcancel', () => { swipe = null; }, { passive: true });
  $('record-body').addEventListener('touchend', (event) => {
    if (!swipe || event.changedTouches.length !== 1 || (window.visualViewport?.scale ?? 1) > 1.01) { swipe = null; return; }
    const touch = event.changedTouches[0];
    const dx = touch.clientX - swipe.x, dy = touch.clientY - swipe.y, dt = Date.now() - swipe.t;
    swipe = null;
    if (dt < 700 && Math.abs(dx) > 56 && Math.abs(dx) > Math.abs(dy) * 1.5) step(dx < 0 ? 1 : -1);
  }, { passive: true });
  document.addEventListener('keydown', (event) => {
    const by = { ArrowRight: 1, ArrowLeft: -1 }[event.key];
    if (!by || $('view-nakijken').hidden || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey || event.target.closest('input, select, summary')) return;
    event.preventDefault();
    const fromTile = event.target.closest('.tiles');
    step(by);
    if (fromTile) $('tiles').children[chosen - first].querySelector(':scope > button').focus();
  });
}

export async function show(query) {
  data = await load('check');
  if (!meta.places.length) {
    load('places').then((list) => {
      meta.places = list;
      if (near.current()) record();
    }, () => {});
  }
  const groups = [...new Set(data.groups)].sort((a, b) => groupName(a).localeCompare(groupName(b), lang()));
  options(form().list, [['unusual', t('listUnusual')], ['gap', t('listGap')]]);
  const [wanted, was] = [query.get('group'), form().group?.value];
  $('groups').replaceChildren(...['all', ...groups].map((name) => el('label', {},
    el('input', { type: 'radio', name: 'group', value: name, checked: name === (groups.includes(wanted) ? wanted : 'all') }), el('span', {}, groupName(name)))));
  // A link without a group says nothing about the map's group, and after a slow load the visitor may be there already.
  if (!/^#(kaart|steekproef)/.test(location.hash) && (was ?? own('group') ?? 'all') !== form().group.value && (groups.includes(wanted) || !$('view-nakijken').hidden)) carry(form().group.value);
  options(form().province, [['all', t('allProvinces')], ...meta.provinces.map((name, i) => [i, name])]);
  options(form().km, [...RADII.map((r) => [String(r), t('withinKm', num(r))]), ['all', t('allCountry')]]);
  $('species-names').replaceChildren(...[...new Set([...data.species.map(common), ...data.families])].map((value) => el('option', { value })));
  const before = near.current();
  const loc = near.restore(parseNearParam(query.get('near')), query.get('place')?.trim() || '');
  distCache = null;
  if (before?.lat !== loc?.lat || before?.lon !== loc?.lon) pinnedSquare = null;
  const kmParam = query.get('km');
  form().km.value = loc && (kmParam === 'all' || RADII.includes(Number(kmParam))) ? kmParam : String(DEFAULT_RADIUS);
  form().list.value = query.get('list') ?? START.list;
  if (form().list.selectedIndex === -1) form().list.value = START.list;
  syncOrderOptions();
  for (const [name, value] of Object.entries(START)) {
    if (name === 'group' || name === 'list') continue;
    const fallback = name === 'order' && loc ? 'near' : value;
    form()[name].value = query.get(name) ?? fallback;
    if (form()[name].selectedIndex === -1) form()[name].value = fallback;
  }
  for (const name of TICKS) form()[name].checked = query.has(name);
  if (!holds(data, form().group.value, form().taxon.value)) form().taxon.value = '';
  if (['order', 'species', ...TICKS].some((name) => query.has(name)) || (narrow() && form().province.value !== 'all')) allFilters(true);
  const asked = Number(query.get('record')); // The visitor can have moved on since the address was last written.
  if (asked && asked !== written) missing = asked;
  draw(rows[chosen]?.[0][0]);
  keep();
  near.maybeHintIp();
}
