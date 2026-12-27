import { el, load, options } from './dom.js';
import { date, lang, num, t } from './i18n.js';
import { route } from './cover.js';
import { GAP, OFF_SEASON, place, season } from './evidence.js';
import { common, groupName, placeName, recordUrl, tags, title } from './names.js';

const PAGE = 24;
const SEVERITY = ['CR', 'EN', 'VU', 'NT', 'RE', 'REW'];
const $ = (id) => document.getElementById(id);
const form = () => $('check-filters').elements;
let meta, data, evidence, shown = PAGE;

// An empty plate slot. The photo only loads from its source when the visitor asks for it.
// `seen` runs once the visitor could judge it: the photo is there, or the record was opened.
export function plate(photo, licence, name, id, seen = () => {}) {
  const slot = el('div', { class: 'plate', tabindex: '-1' });
  const stage = el('div', { class: 'stage' }, slot);
  slot.append(el('button', { type: 'button', onclick: () => {
    const image = el('img', { alt: t('photoAlt', name) });
    image.addEventListener('load', () => {
      // The slot takes the shape of the photo, so the mounts hold its corners.
      stage.style.setProperty('--r', image.naturalWidth / image.naturalHeight);
      slot.classList.add('filled');
      slot.replaceChildren(image);
      seen();
    });
    image.addEventListener('error', () => slot.replaceChildren(el('p', { role: 'alert' }, t('photoFailed'))));
    stage.classList.add('open');
    slot.replaceChildren(el('p', { role: 'status' }, t('photoLoading')));
    slot.focus();
    image.src = `https://observation.org/photos/${photo}.jpg`;
  } }, el('b', {}, t('showPhoto')), el('span', {}, t('showFrom'))));
  const [label, path] = licence === 'zero' ? ['CC0', 'publicdomain/zero/1.0'] : [`CC ${licence.toUpperCase()} 4.0`, `licenses/${licence}/4.0`];
  return el('div', { class: 'mount' }, stage, el('p', { class: 'credit' }, el('a', { href: recordUrl(id), rel: 'noopener', onclick: seen }, t('credit')), ', ',
    el('a', { href: `https://creativecommons.org/${path}/`, rel: 'license noopener' }, label)));
}

function card([record, ...others], clears) {
  const [id, index, square, year, day, km, flags, photo, licence, stage, sources, source, seen] = record;
  const species = data.species[index];
  const known = data.known[index];
  const stageName = data.stages[stage];
  const reasons = [
    flags & GAP && !km ? t('gap') : null,
    km ? t('far', num(km)) : null,
    flags & OFF_SEASON ? t('season', num(known)) : null,
    sources ? [t('elsewhere'), el('a', { href: `https://www.gbif.org/dataset/${data.sources[source][0]}`, rel: 'noopener' }, data.sources[source][1]), t('elsewhereMore', seen, sources - 1)] : t('notElsewhere'),
  ].filter(Boolean);
  return el('li', { class: 'card' },
    plate(photo, data.licences[licence], common(species), id),
    el('div', { class: 'caption' },
      el('h2', {}, title(species)),
      el('p', { class: 'where' }, `${date(year, day)}. ${placeName(meta.squares[square], meta.provinces)}.`,
        stageName && stageName !== 'unknown' ? ` ${t('stage')}: ${t('stages')[stageName] ?? stageName}.` : ''),
      el('p', { class: 'tags' }, tags(species)),
      el('div', { class: 'evidence' }, place(meta.squares, evidence[index][0], square, km), season(evidence[index][1], year, day)),
      el('ul', { class: 'reasons' }, reasons.map((reason) => el('li', {}, reason))),
      el('a', { href: recordUrl(id), rel: 'noopener' }, t('openRecord')),
      others.length ? el('details', {}, el('summary', {}, t(clears ? 'clears' : 'sameSquare', num(others.length))),
        el('ul', {}, others.map((other) => el('li', {}, el('a', { href: recordUrl(other[0]), rel: 'noopener' }, date(other[3], other[4])))))) : null));
}

function filtered() {
  const { list, group, province, species, red, alone } = form();
  const gap = list.value === 'gap';
  const wanted = species.value.trim().toLowerCase();
  const rows = data.records.filter(([, index, square, , , km, flags, , , , sources]) => {
    const names = data.species[index];
    return (gap ? flags & GAP : km || flags & OFF_SEASON)
      && (group.value === 'all' || data.groups[index] === group.value)
      && (province.value === 'all' || meta.squares[square][2] === Number(province.value))
      && (!red.checked || names[2]) && (!alone.checked || !sources)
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

function sortedMost(rows) {
  const first = rows.slice(0, 100);
  return t('sortedMost', num(first.length), num(first.flat().length));
}

function draw() {
  const records = filtered();
  const gap = form().list.value === 'gap';
  const most = !gap && form().order.value === 'most';
  const rows = most ? route(records, meta.squares) : bySpot(records);
  // Every record in this list is on the Red List already.
  form().red.parentElement.hidden = gap;
  form().order.parentElement.hidden = gap;
  $('check-lead').textContent = t(gap ? 'gapLead' : 'checkLead');
  $('check-count').replaceChildren(el('b', {}, most ? t('foundMost', num(records.length)) : t('found', num(records.length), num(rows.length))),
    rows.length ? ` ${most ? sortedMost(rows) : t(gap ? 'sortedGap' : 'sorted')}` : ` ${t('empty')}`);
  $('cards').replaceChildren(...rows.slice(0, shown).map((row) => card(row, most)));
  $('more').hidden = rows.length <= shown;
}

// On a phone most filters fold away, so the first record is in sight.
function allFilters(open) {
  $('check-filters').classList.toggle('all', open);
  $('more-filters').setAttribute('aria-expanded', String(open));
}

export function init(loaded) {
  meta = loaded;
  $('check-filters').addEventListener('input', () => { shown = PAGE; draw(); });
  $('more-filters').addEventListener('click', () => allFilters(!$('check-filters').classList.contains('all')));
  $('check-filters').addEventListener('submit', (event) => event.preventDefault());
  $('more').addEventListener('click', () => {
    const first = shown;
    shown += PAGE;
    draw();
    // Keyboard users continue at the first new record.
    $('cards').children[first]?.querySelector('button')?.focus();
  });
}

export async function show(query) {
  [data, evidence] = await Promise.all([load('check'), load('known')]);
  const groups = [...new Set(data.groups)].sort((a, b) => groupName(a).localeCompare(groupName(b), lang()));
  options(form().list, [['unusual', t('listUnusual')], ['gap', t('listGap')]]);
  options(form().order, [['far', t('orderFar')], ['most', t('orderMost')]]);
  options(form().group, ['all', ...groups].map((g) => [g, groupName(g)]));
  options(form().province, [['all', t('allProvinces')], ...meta.provinces.map((name, i) => [i, name])]);
  $('species-names').replaceChildren(...data.species.map((species) => el('option', { value: common(species) })));
  if (query.has('species')) {
    $('check-filters').reset();
    allFilters(true);
    form().species.value = query.get('species');
    form().list.value = query.get('list') ?? 'unusual';
  }
  draw();
}
