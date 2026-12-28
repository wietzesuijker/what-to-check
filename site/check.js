import { csv, load, el, menu, options, own, remember, save, setOwn } from './dom.js';
import { lang, num, t } from './i18n.js';
import { detail, state, tile } from './card.js';
import { route, spread } from './cover.js';
import { GAP, OFF_SEASON } from './evidence.js';
import { once } from './tables.js';
import { common, groupName, placeName, recordUrl, title } from './names.js';

const SIZE = 12;
const TICKS = ['red', 'alone', 'museum'];
const SEVERITY = ['CR', 'EN', 'VU', 'NT', 'RE', 'REW'];
const $ = (id) => document.getElementById(id);
const form = () => $('check-filters').elements;
let meta, data, typing;
// The filtered list, one row of records per species and square, and the place of the visitor in it.
let rows = [], first = 0, chosen = 0;
// The address names the record once the visitor has moved, so a reload or a shared link opens it.
let moved = false, noting, written;
// The record a link asked for, as long as the list lacks it and the visitor has not moved on.
let missing;

const KEY = 'seen';
// Record number to 'looked' or 'opened', kept in this browser.
const stored = () => { try { return JSON.parse(localStorage.getItem(KEY)) ?? {}; } catch { return {}; } };
let seen = stored();
const mark = ([[id]], state) => {
  // A second tab may have added records since.
  seen = { ...seen, ...stored() };
  if (seen[id] !== 'opened') seen[id] = state;
  try { localStorage.setItem(KEY, JSON.stringify(seen)); } catch { /* kept in memory instead */ }
};

const inList = ([, , , , , km, flags], list = form().list.value) => (list === 'gap' ? flags & GAP : km || flags & OFF_SEASON);

function filtered(list = form().list.value) {
  const { group, province, species, red, alone, museum } = form();
  const gap = list === 'gap';
  const wanted = species.value.trim().toLowerCase();
  const rows = data.records.filter((record) => {
    const [, index, square, , , , , , , , sources] = record;
    const names = data.species[index];
    return inList(record, list)
      && (group.value === 'all' || data.groups[index] === group.value)
      && (province.value === 'all' || meta.squares[square][2] === Number(province.value))
      && (!red.checked || names[2]) && (!alone.checked || !sources)
      && (!museum.checked || data.specimens[`${index},${square}`])
      && (!wanted || names[0].toLowerCase().includes(wanted) || names[1]?.toLowerCase().includes(wanted));
  });
  const rank = (row) => SEVERITY.indexOf(data.species[row[1]][2]);
  return gap ? rows.sort((a, b) => rank(a) - rank(b)) : rows;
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
function varied(rows) {
  const atSea = ([[, , square]]) => meta.squares[square][2] < 0;
  return [...spread(rows.filter((row) => !atSea(row)), SIZE), ...spread(rows.filter(atSea), SIZE)];
}

function sortedMost(rows) {
  const first = rows.slice(0, 100);
  return t('sortedMost', num(first.length), num(first.flat().length));
}

const reasons = (km, flags) => [km && t('farShort', num(km)), flags & OFF_SEASON && t('seasonShort'), flags & GAP && t('gapShort')]
  .filter(Boolean).join('. ').replaceAll('\u00a0', ' ');

// The list as it stands, one line per record, to work through in a spreadsheet.
function download() {
  const lines = rows.flat().map(([id, index, square, year, day, km, flags, , , , sources]) => {
    const [latin, dutch, red] = data.species[index];
    return [recordUrl(id), latin, dutch, groupName(data.groups[index]), new Date(Date.UTC(year, 0, day)).toISOString().slice(0, 10),
      placeName(meta.squares[square], meta), reasons(km, flags), km || '', red && t('red')[red], sources ?? 0];
  });
  // A Dutch spreadsheet splits on semicolons, and needs the mark at the start to read accents.
  save(`${t('listFile')}-${meta.archive}.csv`, `\ufeff${csv([t('listColumns'), ...lines], lang() === 'nl' ? ';' : ',')}`);
}

function miss(id) {
  missing = id;
  $('gone').textContent = id ? t('gone') : '';
}

// A new list starts at the first record the visitor has not looked at, a list shown again at the same record.
function draw(kept) {
  clearTimeout(typing);
  const records = filtered();
  const gap = form().list.value === 'gap';
  const most = !gap && form().order.value === 'most';
  rows = most ? route(records, meta.squares) : varied(bySpot(records));
  const wanted = missing || kept;
  chosen = rows.findIndex((row) => row.some(([id]) => id === wanted));
  moved = chosen >= 0 && (moved || wanted === missing);
  miss(chosen < 0 && missing);
  if (chosen < 0) chosen = Math.max(0, rows.findIndex(([[id]]) => !seen[id]));
  // Every record in this list is on the Red List already.
  form().red.parentElement.hidden = gap;
  form().order.parentElement.hidden = gap;
  // A group without records in this list is no choice, unless it is the one chosen.
  const there = new Set(data.records.filter((record) => inList(record)).map((record) => data.groups[record[1]]));
  for (const { value, checked, parentElement } of form().group) parentElement.hidden = value !== 'all' && !checked && !there.has(value);
  $('check-lead').textContent = t(gap ? 'gapLead' : 'checkLead');
  $('check-count').replaceChildren(el('b', {}, most ? t('foundMost', num(records.length)) : t('found', num(records.length), num(rows.length))),
    rows.length ? ` ${most ? sortedMost(rows) : t(gap ? 'sortedGap' : 'sorted')}` : '');
  $('take').hidden = !rows.length;
  // The draw left every Red List species in.
  $('held-back').hidden = gap || form().red.checked;
  $('held-back').replaceChildren(`${t('heldBack', num(meta.checks.held[0]))} `, el('a', { href: '#methode?loting' }, t('heldBackWhy')), '.');
  $('works').hidden = gap;
  $('works').replaceChildren(`${t('works', once(meta.backtest.rules.listed[2]))} `, el('a', { href: '#methode?werkt' }, t('worksHow')), '.');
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
  $('tiles').replaceChildren(...rows.slice(first, last()).map((row, i) => tile(row, data, (event) => event.detail > 1 || pick(first + i))));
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
    $('record-body').replaceChildren(...detail(row, { data, meta, clears: form().list.value !== 'gap' && form().order.value === 'most' }));
    $('next').hidden = chosen === rows.length - 1;
    $('record').scrollTop = 0;
    // The link or button in use can be gone in the next record.
    if (held && !document.activeElement.offsetParent) $('record-name').focus({ preventScroll: true });
  }
  progress();
}

// An empty list names the filters behind it, and says when the other list does have records.
function empty() {
  const { group, province, species, list } = form();
  const ticks = TICKS.filter((name) => form()[name].checked && !form()[name].parentElement.hidden);
  const active = [group.value !== 'all' && groupName(group.value), province.value !== 'all' && meta.provinces[province.value],
    species.value.trim() && `“${species.value.trim()}”`, ...ticks.map((name) => form()[name].parentElement.textContent)].filter(Boolean);
  const other = [...list.options].find((option) => !option.selected);
  const there = bySpot(filtered(other.value)).length;
  const params = Object.keys(START).filter((name) => name !== 'order').map((name) => [name, name === 'list' ? other.value : form()[name].value]);
  return [`${t('empty', active.join(', '))} `,
    ...(there ? [el('a', { href: `#nakijken?${new URLSearchParams([...params, ...ticks.map((name) => [name, '1'])])}`, onclick: () => $('check-filters').focus() }, t('emptyOther', num(there), other.text)), '. '] : []),
    el('button', { type: 'button', class: 'link', onclick: clearFilters }, t('clearFilters'))];
}

function clearFilters() {
  for (const name of ['order', 'province', 'species']) form()[name].value = START[name];
  for (const name of TICKS) form()[name].checked = false;
  const all = $('groups').querySelector('input');
  all.checked = true;
  all.focus();
  all.dispatchEvent(new Event('input', { bubbles: true }));
}

function progress() {
  const shown = rows.slice(first, last());
  for (const [i, node] of [...$('tiles').children].entries()) state(node, seen[shown[i][0][0]], first + i === chosen);
  if (rows.length) $('progress').textContent = t('looking', ...[shown, rows].flatMap((list) => [list.filter(([[id]]) => seen[id]).length, list.length]));
  else $('progress').replaceChildren(...empty());
  $('current').textContent = [$('progress').textContent, rows.length ? common(data.species[rows[chosen][0][1]]) : ''].join(' ');
}

function pick(index) {
  mark(rows[index], 'looked');
  chosen = index;
  if (index < first || index >= last()) batch(); else record();
  $('tiles').children[chosen - first].scrollIntoView({ block: 'nearest', inline: 'nearest' });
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

// Most filters fold away, so the first photos are in sight.
function allFilters(open) {
  $('check-filters').classList.toggle('all', open);
  $('more-filters').setAttribute('aria-expanded', String(open));
}

// A visitor who comes back gets these again.
const OWN = ['group', 'province'];
// The map and the sample open on the group chosen here.
function carry(group) {
  const kept = new URLSearchParams(menu('kaart').hash.split('?')[1]);
  for (const name of ['group', 'species', 'square']) kept.delete(name);
  if (group !== 'all') kept.set('group', group);
  menu('kaart').setAttribute('href', `#kaart${String(kept) && `?${kept}`}`);
  menu('steekproef').setAttribute('href', `#steekproef${meta.audit[group] ? `?group=${group}` : ''}`);
}

const START = { list: 'unusual', group: 'all', order: 'far', province: 'all', species: '' };
function keep() {
  const params = Object.keys(START).map((name) => [name, form()[name].value]).filter(([name, value]) => value !== START[name]);
  for (const name of TICKS) if (form()[name].checked) params.push([name, '1']);
  if (moved && rows.length) params.push(['record', rows[chosen][0][0]]);
  if (remember('nakijken', params)) written = moved && rows[chosen]?.[0][0];
}
// Safari limits address changes, so stepping fast waits for a pause.
function note() {
  moved = true;
  miss();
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
  $('check-filters').addEventListener('input', (event) => {
    clearTimeout(typing);
    // A redraw fetches photos and Safari limits address changes, so typing a name waits for a pause.
    if (OWN.includes(event.target.name)) for (const name of OWN) setOwn(name, form()[name].value);
    if (event.target.name === 'group') carry(event.target.value);
    typing = setTimeout(() => { draw(); keep(); }, event.target.name === 'species' ? 300 : 0);
  });
  // Leaving the field at once still keeps the name. Its clear button sends no change event.
  $('check-filters').addEventListener('focusout', keep);
  $('more-filters').addEventListener('click', () => allFilters(!$('check-filters').classList.contains('all')));
  $('check-filters').addEventListener('submit', (event) => event.preventDefault());
  $('more').addEventListener('click', () => turn(1));
  $('back').addEventListener('click', () => turn(-1));
  $('next').addEventListener('click', () => step(1));
  $('take').addEventListener('click', download);
  $('open').addEventListener('click', () => { mark(rows[chosen], 'opened'); progress(); moved = true; miss(); keep(); });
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
  const groups = [...new Set(data.groups)].sort((a, b) => groupName(a).localeCompare(groupName(b), lang()));
  options(form().list, [['unusual', t('listUnusual')], ['gap', t('listGap')]]);
  options(form().order, [['far', t('orderFar')], ['most', t('orderMost')]]);
  const wanted = query.get('group');
  $('groups').replaceChildren(...['all', ...groups].map((name) => el('label', {},
    el('input', { type: 'radio', name: 'group', value: name, checked: name === (groups.includes(wanted) ? wanted : 'all') }), el('span', {}, groupName(name)))));
  options(form().province, [['all', t('allProvinces')], ...meta.provinces.map((name, i) => [i, name])]);
  $('species-names').replaceChildren(...data.species.map((species) => el('option', { value: common(species) })));
  for (const [name, value] of Object.entries(START)) {
    if (name === 'group') continue;
    form()[name].value = query.get(name) ?? value;
    if (form()[name].selectedIndex === -1) form()[name].value = value;
  }
  for (const name of TICKS) form()[name].checked = query.has(name);
  if (['order', 'species', ...TICKS].some((name) => query.has(name))) allFilters(true);
  const asked = Number(query.get('record'));
  // The visitor can have moved on since the address was last written.
  if (asked && asked !== written) missing = asked;
  draw(rows[chosen]?.[0][0]);
  keep();
}
