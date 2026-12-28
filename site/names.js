import { el } from './dom.js';
import { lang, t } from './i18n.js';

export const recordUrl = (id) => `https://observation.org/observation/${id}/`;
export const groupName = (group) => t('groups')[group] ?? group;
export const common = ([latin, dutch]) => (lang() === 'nl' && dutch) || latin;
export function title([latin, dutch]) {
  const italic = el('i', { lang: 'la' }, latin);
  if (!dutch) return [italic];
  return lang() === 'nl' ? [dutch, ' ', el('span', { class: 'latin' }, italic)]
    : [italic, ' ', el('span', { class: 'latin', lang: 'nl' }, dutch)];
}
export function tags([, , red, invasive]) {
  return [
    red && el('span', { class: 'tag red' }, `${t('redList')}: ${t('red')[red] ?? red}`),
    invasive ? el('span', { class: 'tag' }, t('invasive')) : null,
  ];
}

export const CITIES = ['Amsterdam', 'Rotterdam', 'Utrecht', 'Groningen', 'Maastricht', 'Zwolle', 'Middelburg', 'Leeuwarden'];
export const midpoint = ([x, y]) => [(x + 0.5) / 20, (y + 0.5) / 20];
export const bare = (place) => place.replace(/ \(.*/, '');
// The largest place in the square, or else the nearest one. A square is 3.41 by 5.56 km.
export function placeName([x, y, province], { places, provinces }) {
  const away = ([, a, b]) => ((a - x) * 3.41) ** 2 + ((b - y) * 5.56) ** 2;
  // The names come from a file of their own, and the site also works without it.
  if (!places.length) return provinces[province] ?? midpoint([x, y]).map((n) => n.toFixed(2)).reverse().join(', ');
  const nearest = places.reduce((best, place) => (away(place) < away(best) ? place : best));
  return t('near', bare(nearest[0]), Math.round(Math.sqrt(away(nearest))), provinces[province]);
}

// So that accents, hyphens and apostrophes need not be typed exactly.
export const plain = (text) => text.normalize('NFD').replace(/[\u0300-\u036f'\u2018\u2019`]/g, '').replace(/[-\s]+/g, ' ').trim().toLowerCase();
const ALSO = { fryslan: 'Friesland', brabant: 'Noord-Brabant' };
// The map finds places and species. A province leads to its part of the list.
export function provinceLink(text, provinces) {
  const wanted = plain(ALSO[plain(text)] ?? text);
  const province = provinces.findIndex((name) => plain(name) === wanted);
  return province < 0 ? null : el('a', { href: `#nakijken?province=${province}` }, t('findProvince', provinces[province]));
}
