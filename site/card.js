import { el, load } from './dom.js';
import { date, num, t } from './i18n.js';
import { GAP, OFF_SEASON, place, season } from './evidence.js';
import { common, placeName, recordUrl, tags } from './names.js';
import { lineage } from './taxa.js';

// A plate slot. The browser fetches the photo from its source once the slot comes near the screen.
// `seen` runs once the visitor could judge it: the photo is there, or the record was opened.
function frame(source, alt, failed, seen = () => {}) {
  const slot = el('div', { class: 'plate', tabindex: '-1' });
  const stage = el('div', { class: 'stage' }, slot);
  const show = (retried) => {
    const image = el('img', { alt, loading: 'lazy' });
    image.addEventListener('load', () => {
      // The slot takes the shape of the photo.
      stage.style.setProperty('--r', image.naturalWidth / image.naturalHeight);
      slot.classList.add('filled');
      slot.replaceChildren(image);
      seen();
    });
    // Without a connection every photo fails at once, so only a failed retry is announced.
    image.addEventListener('error', () => slot.replaceChildren(el('div', { class: 'broken' }, el('p', { role: retried && 'alert' }, failed),
      el('button', { type: 'button', onclick: () => { show(true); slot.focus(); } }, el('b', {}, t('retry'))))));
    slot.replaceChildren(el('p', { 'aria-hidden': 'true' }, t('photoLoading')), image);
    image.src = source;
  };
  show();
  return stage;
}

const photoUrl = (photo) => `https://observation.org/photos/${photo}.jpg`;

export function plate(photo, licence, name, id, seen, alt = t('photoAlt', name)) {
  const [label, path] = licence === 'zero' ? ['CC0', 'publicdomain/zero/1.0'] : [`CC ${licence.toUpperCase()} 4.0`, `licenses/${licence}/4.0`];
  return el('div', { class: 'mount' }, frame(photoUrl(photo), alt, t('photoFailed'), seen), el('p', { class: 'credit' }, el('a', { href: recordUrl(id), target: '_blank', rel: 'noopener', onclick: seen }, t('credit')), ', ',
    el('a', { href: `https://creativecommons.org/${path}/`, target: '_blank', rel: 'license noopener' }, label)));
}

export function matchReference(refs, index, stage, day) {
  const q = Math.floor((day - 1) / 92);
  const st = stage >= 0 ? String(stage) : '';
  return (st && refs.by[`${index},${st},${q}`])
    || (st && refs.by[`${index},${st}`])
    || refs.by[`${index},,${q}`]
    || refs.by[String(index)]
    || null;
}

// An openly licensed photo of the same species approved by an expert, matched by life stage and season.
function reference(index, stage, day, data, name) {
  const box = el('div', { class: 'compare' });
  load('references').then((refs) => {
    const hit = matchReference(refs, index, stage, day);
    if (!hit) return box.remove();
    const [id, photo, licence, year, refDay, refStage] = hit;
    const stageName = refStage >= 0 ? data.stages[refStage] : '';
    const stageText = stageName && stageName !== 'unknown' ? `, ${t('stages')[stageName] ?? stageName}` : '';
    box.replaceChildren(
      el('p', { class: 'compare-head' }, el('b', {}, t('compareTitle')), ` (${date(year, refDay)}${stageText}).`),
      plate(photo, refs.licences[licence], name, id, undefined, t('compareAlt', name)),
    );
  }, () => box.remove());
  return box;
}

// An old find of the species around this square, as a smaller plate with its label beside it.
function sheet([unit, year], name) {
  return el('div', { class: 'sheet' }, frame(`https://medialib.naturalis.nl/file/id/${encodeURIComponent(unit)}/format/large`, t('sheetAlt', name), t('sheetFailed')),
    el('div', {}, el('p', {}, t('sheet', year)),
      el('p', { class: 'credit' }, el('a', { href: `https://data.biodiversitydata.nl/naturalis/specimen/${encodeURIComponent(unit)}`, rel: 'noopener' }, t('sheetLink')), ', ',
        el('a', { href: 'https://creativecommons.org/publicdomain/zero/1.0/', rel: 'license noopener' }, 'CC0'))));
}

// What the visitor sees at a glance: the photo, the name and why it stands out.
export function tile([[, index, , year, day, km, flags, photo]], data, pick, awayLabel) {
  const name = common(data.species[index]);
  return el('li', { class: 'tile' },
    frame(photoUrl(photo), '', t('photoFailed')),
    el('button', { type: 'button', onclick: pick }, name),
    el('p', { class: 'tags' }, tags(data.species[index])),
    awayLabel ? el('p', { class: 'dist' }, awayLabel) : null,
    el('p', { class: 'tile-reason' }, flags & OFF_SEASON ? `${date(year, day)}. ${t('seasonShort')}` : km ? t('farShort', num(km)) : t('gapShort')),
    el('p', { class: 'state' }));
}

export function state(node, seen, current) {
  node.classList.toggle('seen', Boolean(seen));
  node.querySelector('.state').textContent = seen ? t(seen) : '';
  node.querySelector(':scope > button').setAttribute('aria-current', String(current));
}

// The file behind the map and season is large, so the tiles do not wait for it.
function evidence(draw) {
  const box = el('div', { class: 'evidence', tabindex: '-1' });
  const fill = () => load('known').then((known) => box.replaceChildren(...draw(known)),
    () => box.replaceChildren(el('p', { role: 'alert' }, t('failed'), ' ', el('button', { type: 'button', onclick: again }, t('retry')))));
  const again = () => { box.replaceChildren(); box.focus({ preventScroll: true }); fill(); };
  fill();
  return box;
}

// Everything needed to weigh one record: the photo beside where and when experts approved the species.
export function detail([record, ...others], { data, meta, clears, awayLabel, link }) {
  const [id, index, square, year, day, km, flags, photo, licence, stage, sources, source, seen] = record;
  const species = data.species[index];
  const name = common(species);
  const specimen = data.specimens[`${index},${square}`];
  const stageName = data.stages[stage];
  const reasons = [
    flags & GAP && !km ? t('gap') : null,
    km ? t('far', num(km)) : null,
    flags & OFF_SEASON ? t('season', num(data.known[index])) : null,
    sources ? [t('elsewhere'), el('a', { href: `https://www.gbif.org/dataset/${data.sources[source][0]}`, rel: 'noopener' }, data.sources[source][1]), t('elsewhereMore', seen, sources - 1)] : t('notElsewhere'),
  ].filter(Boolean);
  return [
    plate(photo, data.licences[licence], name, id),
    el('div', { class: 'caption' },
      el('p', { class: 'where' }, `${date(year, day)}. ${placeName(meta.squares[square], meta)}.`,
        awayLabel ? [' ', el('span', { class: 'dist' }, `${awayLabel}.`)] : '',
        stageName && stageName !== 'unknown' ? ` ${t('stage')}: ${t('stages')[stageName] ?? stageName}.` : ''),
      lineage(data, index, link),
      el('p', { class: 'tags' }, tags(species)),
      el('ul', { class: 'reasons' }, reasons.map((reason) => el('li', {}, reason))),
      el('p', { class: 'note' }, t('notWrong'))),
    evidence(({ [index]: [squares, days] }) => [place(meta.squares, squares, square, km), season(days, year, day)]),
    reference(index, stage, day, data, name),
    specimen ? sheet(specimen, name) : null,
    others.length ? el('details', {}, el('summary', {}, t(clears ? 'clears' : 'sameSquare', num(others.length))),
      el('ul', {}, others.map((other) => el('li', {}, el('a', { href: recordUrl(other[0]), target: '_blank', rel: 'noopener' }, date(other[3], other[4])))))) : null,
  ].filter(Boolean);
}
