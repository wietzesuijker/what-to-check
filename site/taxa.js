import { el } from './dom.js';
import { num, t } from './i18n.js';
import { groupName } from './names.js';

export const ranks = ({ families, species }, index) => [families[index], species[index][0].split(' ')[0]];
export const holds = (data, group, taxon) => data.species.some((_, index) => data.groups[index] === group && ranks(data, index).includes(taxon));

function tally(names) {
  const counts = new Map();
  for (const name of names) counts.set(name, (counts.get(name) ?? 0) + 1);
  return counts;
}

// The families of a group, or the genera of one family. A group that is nearly all one family starts at its genera.
// `records` are those the other filters leave, `data.records` decides on the level so that it stays put.
export function level(data, records, group, taxon) {
  const inGroup = ([, index]) => data.groups[index] === group;
  const all = data.records.filter(inGroup);
  const flat = Math.max(...tally(all.map(([, index]) => data.families[index])).values()) >= 0.9 * all.length;
  const at = taxon ? data.species.findIndex((_, index) => data.groups[index] === group && ranks(data, index).includes(taxon)) : -1;
  const family = at < 0 || (flat && data.families[at] !== taxon) ? null : data.families[at];
  const rank = flat || family ? 1 : 0;
  const counts = tally(records.filter(([, index]) => inGroup([, index]) && (!family || data.families[index] === family)).map(([, index]) => ranks(data, index)[rank]));
  return { rank, family, genus: at >= 0 && taxon !== family ? taxon : null, rows: [...counts].sort(([a, n], [b, m]) => m - n || a.localeCompare(b)) };
}

const latin = (name, rank) => el(rank ? 'i' : 'span', { lang: 'la' }, name);
const chain = (parts) => parts.flatMap((part, i) => (i ? [' › ', part] : [part]));

export const lineage = (data, index, link) => el('p', { class: 'lineage' }, chain(ranks(data, index).map((name, rank) => el('a', { href: link(data.groups[index], name) }, latin(name, rank)))));

export function outline(box, data, records, group, taxon, link, first) {
  const held = box.contains(document.activeElement);
  const wasOpen = box.querySelector('details')?.open && box.dataset.level;
  const { rank, family, genus, rows } = group === 'all' ? { rows: [] } : level(data, records, group, taxon);
  const path = [groupName(group), family, genus].filter(Boolean);
  box.hidden = !rows.length && path.length === 1;
  if (box.hidden) { box.replaceChildren(); return; }
  box.dataset.level = `${group} ${family ?? ''}`;
  const most = Math.max(1, ...rows.map(([, n]) => n));
  const list = (part) => el('ul', {}, part.map(([name, n]) => {
    const bar = el('span', { class: 'part', 'aria-hidden': 'true' });
    bar.style.setProperty('--part', n / most);
    return el('li', {}, el('a', { href: link(group, name), 'aria-current': name === genus && 'true' },
      latin(name, rank), ' ', el('span', { class: 'n' }, num(n), el('span', { class: 'unseen' }, ` ${t('taxonCount')}`)), bar));
  }));
  const chosen = rows.findIndex(([name]) => name === genus);
  if (chosen >= first) rows.splice(first - 1, 0, ...rows.splice(chosen, 1));
  const rest = rows.slice(first);
  box.replaceChildren(...[
    el('p', { id: 'taxa-title', tabindex: '-1' }, t(genus ? (rows.some(([name]) => name !== genus) ? 'otherGenus' : 'chosenGenus') : !rows.length ? 'chosenFamily' : rank ? 'pickGenus' : 'pickFamily'), rows.length > 0 && el('span', { class: 'n' }, `, ${t('taxonUnit')}`)),
    path.length > 1 && el('p', { class: 'path' }, chain(path.map((name, i) => {
      const label = i ? latin(name, name === genus) : name;
      return i === path.length - 1 ? el('b', {}, label) : el('a', { href: link(group, i ? name : '') }, label);
    }))),
    list(rows.slice(0, first)),
    rest.length > 0 && el('details', { open: !genus && wasOpen === box.dataset.level },
      el('summary', {}, t('moreTaxa', rest.length, rank)), list(rest)),
  ].filter(Boolean));
  if (held) {
    box.querySelector('p').focus({ preventScroll: true });
    box.querySelector('p').scrollIntoView({ block: 'nearest' });
  }
}
