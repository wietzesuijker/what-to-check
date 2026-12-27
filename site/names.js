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

export const PLACES = [['Amsterdam', 4.9, 52.37], ['Rotterdam', 4.48, 51.92], ['Utrecht', 5.12, 52.09], ['Groningen', 6.57, 53.22], ['Maastricht', 5.69, 50.85], ['Zwolle', 6.09, 52.51], ['Middelburg', 3.61, 51.5], ['Leeuwarden', 5.8, 53.2], ['Assen', 6.56, 53], ['Arnhem', 5.91, 51.98], ['Eindhoven', 5.48, 51.44], ['Den Haag', 4.3, 52.07], ['Lelystad', 5.47, 52.51], ['Enschede', 6.89, 52.22], ['Den Helder', 4.76, 52.96], ['Venlo', 6.17, 51.37], ['Tilburg', 5.09, 51.56], ['Alkmaar', 4.75, 52.63], ['Apeldoorn', 5.97, 52.21], ['Emmen', 6.9, 52.78], ['Terneuzen', 3.83, 51.33], ['Zierikzee', 3.92, 51.65], ['Den Burg', 4.8, 53.05], ['Terschelling', 5.22, 53.36], ['Ameland', 5.76, 53.45], ['Heerenveen', 5.92, 52.96], ['Winterswijk', 6.72, 51.97], ['Delfzijl', 6.92, 53.33], ['Breda', 4.78, 51.59], ['Nijmegen', 5.86, 51.84]];
export const CITIES = PLACES.slice(0, 8);
export const midpoint = ([x, y]) => [(x + 0.5) / 20, (y + 0.5) / 20];
export function placeName(square, provinces) {
  const [lon, lat] = midpoint(square);
  const away = ([, a, b]) => ((a - lon) * 0.613) ** 2 + (b - lat) ** 2;
  const nearest = PLACES.reduce((best, place) => (away(place) < away(best) ? place : best));
  return t('near', nearest[0], Math.round(111.2 * Math.sqrt(away(nearest))), provinces[square[2]]);
}
