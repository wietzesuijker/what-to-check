import { el, svg } from './dom.js';
import { lang, pct } from './i18n.js';
import { groupName } from './names.js';
import { dot, legend, scroll } from './tables.js';

const words = {
  nl: {
    share: 'Foto’s die automatisch zijn goedgekeurd, gemiddeld percentage per soort',
    gap: 'Extra seizoensdagen met alleen foto’s die een kenner goedkeurde, vergeleken met alle foto’s',
    days: (n) => `${n} dagen`,
    line: (what, from, a, to, b) => `${what}: van ${a} in ${from} naar ${b} in ${to}.`,
    years: 'In jaren met meer automatische goedkeuring was het verschil meestal groter. Het seizoen loopt hier van de datum waarop 10% van de foto’s gemaakt is tot de datum waarop 90% gemaakt is. Beide lijnen zijn gemiddelden over soorten, en niet elk jaar bevat dezelfde soorten. Dat ze samen stijgen, bewijst niet dat het een het ander veroorzaakt. Welke seizoenslengte klopt, is niet bekend.',
    groups: 'Hoeveel langer of korter het seizoen wordt per groep, in dagen per decennium',
    all: 'Alle foto’s', expert: 'Alleen kenners', group: 'Groep',
    note: 'Rechts van de nul wordt het seizoen langer, links korter. Elke stip is de middelste waarde van de soorten in een groep, over 2015 tot en met 2025. Kleine verschillen zeggen weinig, want de onzekerheid per groep is niet berekend. Bij nachtvlinders en kevers groeide automatische goedkeuring bij minstens de helft van de soorten niet. Hun stippen zeggen daarom weinig over de vraag of die goedkeuring uitmaakt. Of de trend met alle foto’s of die met alleen kenners beter klopt, is niet bekend. Niet alle groepen staan erbij.',
  },
  en: {
    share: 'Photos approved automatically, average percentage per species',
    gap: 'Extra season days with expert-approved photos alone, compared with all photos',
    days: (n) => `${n} days`,
    line: (what, from, a, to, b) => `${what}: from ${a} in ${from} to ${b} in ${to}.`,
    years: 'In years with more automatic approval, the difference was usually larger. The season here runs from the date by which 10% of the photos were taken to the date by which 90% were taken. Both lines are averages over species, and not every year has the same species. That they rise together does not prove that one causes the other. Which season length is right is not known.',
    groups: 'How much longer or shorter the season gets per group, in days per decade',
    all: 'All photos', expert: 'Expert only', group: 'Group',
    note: 'Right of zero the season gets longer, left of it shorter. Each dot is the middle value of the species in a group, over 2015 to 2025. Small differences say little, because the uncertainty per group was not calculated. In moths and beetles, automatic approval did not grow for at least half of the species. Their dots therefore say little about whether that approval matters. Whether the trend with all photos or the one with experts alone is closer to the truth is not known. Not all groups are shown.',
  },
};

const TOP = 28, BASE = 108;

function panel(title, points, show) {
  const w = words[lang()];
  const [first, last] = [points[0], points.at(-1)];
  const most = Math.max(...points.map(([, value]) => value));
  const x = (i) => `${((i + 0.5) / points.length) * 100}%`;
  const y = (value) => BASE - (value / most) * (BASE - TOP);
  const chart = svg('svg', { height: 136, role: 'img', 'aria-label': w.line(title, first[0], show(first[1]), last[0], show(last[1])) });
  const text = (props, words) => { const node = svg('text', props); node.textContent = words; return node; };
  chart.append(svg('line', { x1: 0, x2: '100%', y1: BASE, y2: BASE, class: 'axis' }));
  points.slice(1).forEach(([, value], i) => chart.append(svg('line', { x1: x(i), y1: y(points[i][1]), x2: x(i + 1), y2: y(value), class: 'line' })));
  points.forEach(([year, value], i) => {
    const spot = svg('g', { class: 'spot' });
    const name = svg('title');
    name.textContent = `${year}: ${show(value)}`;
    spot.append(name, svg('rect', { x: `${(i / points.length) * 100}%`, width: `${100 / points.length}%`, y: 0, height: BASE }), dot({ cx: x(i), cy: y(value), r: 4, class: 'odd' }));
    chart.append(spot);
  });
  chart.append(
    text({ x: 0, y: Math.min(y(first[1]), y(points[1][1])) - 14 }, show(first[1])),
    text({ x: '100%', y: y(last[1]) - 12, 'text-anchor': 'end' }, show(last[1])),
    text({ x: 0, y: BASE + 22, class: 'year' }, first[0]),
    text({ x: '100%', y: BASE + 22, 'text-anchor': 'end', class: 'year' }, last[0]),
  );
  return el('div', {}, el('p', {}, title), chart);
}

export function overYears(rows, number) {
  const w = words[lang()];
  return el('figure', { class: 'years' },
    panel(w.share, rows.map(([year, , share]) => [year, share]), pct),
    panel(w.gap, rows.map(([year, , , gap]) => [year, gap]), (n) => w.days(number(n))),
    el('figcaption', {}, w.years));
}

export function perGroup(groups, number) {
  const w = words[lang()];
  const values = groups.flatMap((row) => [row[5], row[6]]);
  const low = Math.floor(Math.min(...values) / 10) * 10, high = Math.ceil(Math.max(...values) / 10) * 10;
  const at = (value) => `${((value - low) / (high - low)) * 100}%`;
  const plot = (all, expert) => {
    const node = svg('svg', { height: 24, 'aria-hidden': 'true' });
    node.append(
      svg('line', { x1: '0%', x2: '100%', y1: 12, y2: 12, class: 'axis' }),
      svg('line', { x1: at(0), x2: at(0), y1: 0, y2: 24, class: 'zero' }),
      svg('line', { x1: at(all), x2: at(expert), y1: 12, y2: 12, class: 'range' }),
      dot({ cx: at(all), cy: 12, class: 'rest' }), dot({ cx: at(expert), cy: 12, class: 'odd' }),
    );
    return node;
  };
  const scale = svg('svg', { height: 20, 'aria-hidden': 'true' });
  for (const [value, anchor] of [[0, 'middle'], [high, 'end']]) {
    const mark = svg('text', { x: at(value), y: 15, 'text-anchor': anchor });
    mark.textContent = number(value, 0);
    scale.append(mark);
  }
  const col = (...inside) => el('th', { scope: 'col' }, ...inside);
  return [
    scroll(el('table', { class: 'tested sureness trends' },
      el('caption', {}, w.groups),
      el('thead', {}, el('tr', {}, col(w.group), el('td', { class: 'plot' }, scale), col(legend('rest'), w.all), col(legend('odd'), w.expert))),
      el('tbody', {}, groups.map(([name, , , , , all, expert]) => el('tr', {}, el('th', { scope: 'row' }, groupName(name)), el('td', { class: 'plot' }, plot(all, expert)), el('td', {}, number(all)), el('td', {}, number(expert))))))),
    el('p', {}, w.note),
  ];
}
