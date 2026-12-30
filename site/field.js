// Date-aware field photo-gap helpers for #kaart: today's active photo-less species in a square.
import { el, load, svg } from './dom.js';
import { inFrame } from './evidence.js';
import { lang, num, pct, t } from './i18n.js';
import { common, groupName, placeName, tags, title } from './names.js';
import { points, table } from './tables.js';

export const PERIODS = 36;
export const ACTIVE_PCT = 5;
const MOST_PCT = 35; // the profiles hold one character per period, so higher shares are stored as 35

export function todayBin(now = new Date()) {
  const start = Date.UTC(now.getFullYear(), 0, 1);
  const current = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
  const day = Math.floor((current - start) / 86400000) + 1;
  return Math.min(PERIODS - 1, Math.max(0, Math.floor((day - 1) / 10)));
}

export function seasonShare(encoded, bin = todayBin()) {
  if (!encoded || encoded.length !== PERIODS) return null;
  const v = parseInt(encoded[bin], 36);
  return Number.isNaN(v) ? null : v;
}

export const shareNote = (share) => t(share >= MOST_PCT ? 'seasonShareMost' : 'seasonShareNote', num(share));

export function todayLabel(now = new Date()) {
  return now.toLocaleDateString(lang() === 'nl' ? 'nl-NL' : 'en-GB', { day: 'numeric', month: 'long' });
}

// Compact Plate Album seasonal bar strip (36 ten-day bins, bottle green bars, ochre marker for today).
export function seasonSpark(encoded, bin = todayBin()) {
  if (!encoded || encoded.length !== PERIODS) return null;
  const W = 108, H = 18, step = W / PERIODS;
  const vals = [...encoded].map((ch) => parseInt(ch, 36) || 0);
  const peak = Math.max(...vals, 1);
  const bars = vals.map((v, i) => (v ? `M${(i * step + 0.3).toFixed(1)} ${H}v${-Math.max(1.5, (v / peak) * H).toFixed(1)}h${(step - 0.6).toFixed(1)}V${H}z` : '')).join('');
  const x = (bin + 0.5) * step;
  const chart = svg('svg', { viewBox: `0 -5 ${W} ${H + 6}`, class: 'spark', 'aria-hidden': 'true' });
  chart.append(
    svg('path', { d: bars, class: 'known' }),
    svg('path', { d: `M0 ${H + 0.5}H${W}`, class: 'axis' }),
    svg('path', { d: `M${x.toFixed(1)} -2V${H}`, class: 'today' }),
    svg('circle', { cx: x.toFixed(1), cy: -3, r: 2.2, class: 'here' }),
  );
  return chart;
}

// Orders photo-less species for a field visit today: active (>=5% window share) first by seasonal
// prominence, then conservation/isolation priority, then latest year.
export function sortFieldRows(rows, seasons, species, bin = todayBin()) {
  const rank = (row) => {
    const share = seasonShare(seasons?.[row[0]], bin) ?? -1;
    const active = share >= ACTIVE_PCT ? 0 : 1;
    const red = species[row[0]][2] ? 0 : 1;
    const far = row[4] & 1 ? 0 : 1;
    return [active, -share, red, far, -(row[6] ?? 0)];
  };
  return [...rows].sort((a, b) => {
    const ra = rank(a), rb = rank(b);
    for (let i = 0; i < ra.length; i++) if (ra[i] !== rb[i]) return ra[i] - rb[i];
    return common(species[a[0]]).localeCompare(common(species[b[0]]), lang());
  });
}

// Columns 6 to 9 of g/all.json count the species without a photo, 2 to 5 count all of them.
export const gapColumn = (column) => (column < 6 ? column + 4 : column);

// The up to eight squares around a square that lie inside the map.
export function squaresAround(square, squares, at) {
  const [x, y] = squares[square];
  const found = [];
  for (let dx = -1; dx <= 1; dx++) {
    for (let dy = -1; dy <= 1; dy++) {
      const sq = dx || dy ? at.get(`${x + dx},${y + dy}`) : undefined;
      if (sq !== undefined && inFrame(squares[sq])) found.push(sq);
    }
  }
  return found;
}

// The neighbouring squares with most species in season without a photo, over all given group files.
export function seasonNeighbors(square, files, squares, at, fits = () => true, bin = todayBin()) {
  const counts = new Map();
  for (const file of files) {
    for (const row of file.lone) {
      if (row[2] || !fits(row, file) || !((seasonShare(file.season?.[row[0]], bin) ?? -1) >= ACTIVE_PCT)) continue;
      counts.set(row[1], (counts.get(row[1]) ?? 0) + 1);
    }
  }
  return squaresAround(square, squares, at).filter((sq) => counts.has(sq))
    .map((sq) => [sq, counts.get(sq)]).sort((a, b) => b[1] - a[1]);
}

// One-tap cross-group field checklist inside a selected square when group === 'all'.
export function fieldTodayControl({ square, groupNames, allBy, meta, at, onPickSquare, fits = () => true, column = 6, empty, autoOpen = false }) {
  const groupsIn = (chosen) => [...new Set(allBy.filter((row) => row[column] && chosen.includes(row[0])).map((row) => groupNames[row[1]]))];
  const wanted = groupsIn([square]);
  const others = groupsIn(squaresAround(square, meta.squares, at)).filter((name) => !wanted.includes(name));
  if (!wanted.length && !others.length) return null;
  const box = el('div', { class: 'field-today' });
  const bin = todayBin();
  const dateText = todayLabel();

  const listBox = el('div', { id: 'field-today-list', class: 'field-list', hidden: true });
  const status = el('span', { role: 'status', class: 'note' });
  let loaded = false, open = false, busy = false;

  const renderItem = ({ names, group, year, far, share, encoded }) => {
    const pctText = share !== null ? ` ${shareNote(share)}` : '';
    const extra = far ? ` ${t('isFar')}` : '';
    return el('li', {},
      el('p', { class: 'species' }, title(names), ' ', tags(names)),
      el('p', { class: 'field-meta' }, seasonSpark(encoded, bin), el('span', { class: 'note' }, `${groupName(group)} · ${t('needsVisit', year)}${pctText}${extra}`)));
  };

  const itemsHere = (files) => files.flatMap((file, i) => file.lone
    .filter((row) => row[1] === square && !row[2] && fits(row, file))
    .map((row) => ({
      names: file.species[row[0]],
      group: wanted[i],
      year: row[6],
      far: Boolean(row[4] & 1),
      encoded: file.season?.[row[0]] ?? '',
      share: seasonShare(file.season?.[row[0]], bin),
    })));

  const toggle = async () => {
    if (busy || !box.isConnected) return;
    if (loaded) {
      open = !open;
      listBox.hidden = !open;
      btn.setAttribute('aria-expanded', String(open));
      return;
    }
    busy = true;
    btn.setAttribute('aria-busy', 'true');
    status.textContent = ` ${t('loading')}`;
    const read = (names) => Promise.all(names.map((name) => load(`g/${name}`)));
    let files, items, active;
    try {
      files = await read(wanted);
      items = itemsHere(files);
      active = items.filter((it) => (it.share ?? -1) >= ACTIVE_PCT);
      if (!active.length) files = files.concat(await read(others));
    } catch { if (box.isConnected) status.textContent = ` ${t('failed')}`; return; }
    finally { busy = false; btn.removeAttribute('aria-busy'); }
    if (!box.isConnected) return;
    status.textContent = '';
    active.sort((a, b) => b.share - a.share || (b.names[2] ? 1 : 0) - (a.names[2] ? 1 : 0) || Number(b.far) - Number(a.far) || (b.year ?? 0) - (a.year ?? 0) || common(a.names).localeCompare(common(b.names), lang()));
    const quiet = items.length - active.length;
    if (active.length) {
      const shown = active.slice(0, 12);
      const ul = el('ul', { class: 'list' }, shown.map(renderItem));
      const parts = [el('p', { class: 'note' }, t('fieldTodayLead', num(active.length), dateText, ACTIVE_PCT, quiet ? ` ${t('fieldOffSeasonCount', num(quiet))}` : '')), ul];
      if (active.length > shown.length) {
        const more = el('p', {}, el('button', { type: 'button', class: 'link', onclick: () => {
          ul.append(...active.slice(shown.length).map(renderItem));
          more.remove();
          const first = ul.children[shown.length];
          if (first) { first.tabIndex = -1; first.focus(); }
        } }, t('andMore', num(active.length - shown.length))));
        parts.push(more);
      }
      parts.push(el('p', { class: 'note' }, t('photoCare')));
      listBox.replaceChildren(...parts);
    } else {
      const neighbors = seasonNeighbors(square, files, meta.squares, at, fits, bin);
      const parts = items.length ? [el('p', { class: 'note' }, t('fieldNoneToday', dateText, num(items.length)))] : [];
      if (neighbors.length) {
        const [bestSq, bestN] = neighbors[0];
        parts.push(el('p', {}, el('button', { type: 'button', class: 'link', onclick: () => onPickSquare(bestSq, true) },
          t('fieldNeighbor', placeName(meta.squares[bestSq], meta), num(bestN)))));
      } else parts.push(el('p', { class: 'note' }, t('fieldNoNeighbor', dateText)));
      listBox.replaceChildren(...parts);
    }
    loaded = true; open = true;
    listBox.hidden = false;
    btn.setAttribute('aria-expanded', 'true');
  };

  const btn = el('button', { type: 'button', 'aria-expanded': 'false', 'aria-controls': 'field-today-list', onclick: toggle }, t(wanted.length ? 'fieldTodayButton' : 'fieldSearchNear', dateText));
  if (!wanted.length && !empty) box.append(el('p', { class: 'note' }, t('fieldNoneHere')));
  box.append(el('p', { class: 'field-action' }, btn, status), listBox);
  if (autoOpen) queueMicrotask(toggle);
  return box;
}

export function seasonedGroupNodes(matched, data, firstOf, speciesItem) {
  const bin = todayBin();
  const sorted = sortFieldRows(matched, data.season, data.species, bin);
  const active = sorted.filter((row) => (seasonShare(data.season[row[0]], bin) ?? -1) >= ACTIVE_PCT);
  const rest = sorted.slice(active.length);
  return [
    ...(active.length ? firstOf(60, active, speciesItem, { class: 'list' }) : []),
    ...(rest.length ? [el('h3', { class: 'subhead' }, t('offSeasonHeading')), ...firstOf(60, rest, speciesItem, { class: 'list' })] : []),
  ];
}

// Reproducible backtest summary for the Method page (zero first-person copy, reads meta.field_season).
export function fieldSeasonFold(meta) {
  const fs = meta.field_season;
  if (!fs?.years) return [];
  const nl = lang() === 'nl';
  const y25 = fs.years['2025'] ?? Object.values(fs.years).at(-1);
  const cov = fs.coverage;
  const rows = Object.entries(fs.years).map(([year, row]) => [
    year, num(row.hits), `${pct(row.top5[0])} / ${pct(row.top5[1])}`,
    `${pct(row.top10[0])} / ${pct(row.top10[1])}`, points(row.top10.slice(2)),
  ]);
  const qNames = nl
    ? { winter: 'winter', spring: 'lente', summer: 'zomer', autumn: 'herfst' }
    : { winter: 'winter', spring: 'spring', summer: 'summer', autumn: 'autumn' };
  const qLine = Object.entries(y25.quarters)
    .map(([k, [, p, b]]) => `${qNames[k]} ${pct(p)} ${nl ? 'tegen' : 'against'} ${pct(b)}`).join(', ');
  const head = nl
    ? ['Jaar', 'Eerste foto’s', 'Top 5 (met datum / zonder)', 'Top 10 (met datum / zonder)', 'Verschil top 10 (95%)']
    : ['Year', 'First photos', 'Top 5 (with date / without)', 'Top 10 (with date / without)', 'Top 10 gain (95%)'];
  return nl ? [
    el('p', {}, `Op de kaart staan ${num(cov.cells)} combinaties van soort en vak die alleen op automatische goedkeuringen zonder foto rusten (soorten van de Lijst Kwetsbare Soorten tellen niet mee). Voor een bezoek op een bepaalde dag is per soort berekend welk deel van de gedateerde Nederlandse meldingen in een periode van ongeveer dertig dagen rond die datum valt. Bij minstens 20 door kenners goedgekeurde meldingen tellen alleen die. Getoetst op latere eerste foto’s in vakken met meer dan tien zulke soorten, uitsluitend met gegevens uit eerdere jaren, tegen een volgorde zonder datum (soorten met de meeste fotowaarnemingen in Nederland eerst):`),
    table(head, rows, 'tested narrow'),
    el('p', {}, `Het verschil geldt in elk seizoen van 2025 (top 10: ${qLine}; alle 95%-marges boven nul) en ook voor eerste foto’s die een kenner goedkeurde (${pct(y25.top10_reviewed[0])} tegen ${pct(y25.top10_reviewed[1])}). De toets rangschikt op het onafgeronde aandeel; op de kaart rondt het profiel af op hele procenten (tot 35%) en zet soorten vanaf 5% vooraan. In de huidige stand heeft ${pct(cov.seasons.winter.own)} van de Nederlandse vakken op land eind december minstens één soort die dan gemeld wordt en daar nog geen foto heeft (mediaan ${num(cov.seasons.winter.median)}), en ${pct(cov.seasons.winter.near)} binnen één vak afstand.`),
    el('p', {}, 'Tot 29 december stond hier een zwakkere vergelijking, met Rode Lijst en nieuwste jaar eerst. De toets gebruikt de goedkeuringsstatus van nu, dus oudere meldingen die later alsnog zijn goedgekeurd tellen niet meer mee als uitgangspunt. Deze volgorde zegt van welke soorten een groot deel van de meldingen rond deze datum valt, niet dat eerdere meldingen fout zijn. Waarnemers zijn zelf seizoensgebonden, en een soort kan lokaal ontbreken of moeilijk te vinden zijn.'),
  ] : [
    el('p', {}, `On the map, ${num(cov.cells)} combinations of species and square rest on automatic approvals without a photo (species on the NDFF list of vulnerable species are left out). For a visit on a given day, the share of a species’ dated Dutch records that falls in a period of about thirty days around that date was calculated. From 20 expert-approved records on, only those count. Tested out of time on later first photos in squares with more than ten such species, using earlier years only, against an order without a date (species with the most photo records in the Netherlands first):`),
    table(head, rows, 'tested narrow'),
    el('p', {}, `The gain holds in every season of 2025 (top 10: ${qLine}; all 95% intervals above zero) and for first photos that an expert approved (${pct(y25.top10_reviewed[0])} against ${pct(y25.top10_reviewed[1])}). The test ranks on the unrounded share; on the map each profile rounds to whole percent (up to 35%) and places species from 5% first. In the current archive, ${pct(cov.seasons.winter.own)} of Dutch land squares have at least one active photo-less species in late December (median ${num(cov.seasons.winter.median)}), and ${pct(cov.seasons.winter.near)} within one neighbouring square.`),
    el('p', {}, 'Until 29 December this showed a weaker comparison, with the Red List and the latest year first. The test uses the approval status of today, so older records approved later no longer enter the baseline. This order shows which species have a large part of their records around this date, not that earlier records are wrong. Observers are seasonal too, and a species can still be absent locally or hard to find.'),
  ];
}
