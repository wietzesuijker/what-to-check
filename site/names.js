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
