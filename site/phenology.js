import { el } from './dom.js';
import { lang, num, pct } from './i18n.js';
import { groupName } from './names.js';
import { fold, once, table } from './tables.js';

const p = (...parts) => el('p', {}, ...parts);
const signed = (n) => `${n > 0 ? '+' : n < 0 ? '−' : ''}${once(Math.abs(n))}`;
const margin = ([value, low, high]) => `${signed(value)} (${signed(low)} ${lang() === 'nl' ? 'tot' : 'to'} ${signed(high)})`;

export function phenology({ phenology: ph }) {
  if (!ph) return [];
  const nl = lang() === 'nl';
  const [first, last] = ph.years;
  const hi = ph.photos.high_growth;
  const vet = ph.veterans.high_growth;
  const allRec = ph.all_records.high_late;
  const allGrow = ph.all_records.high_growth;
  const wo = ph.within_observer;
  const heading = (text) => el('h2', { tabindex: '-1', id: 'seizoen' }, text);
  const groupRows = ph.photos.groups.map(([name, n, dAuto, , , wAll, wExp, wBias]) => [
    `${groupName(name)} (${num(n)})`,
    dAuto > 0 ? `+${pct(dAuto)}` : pct(dAuto),
    signed(wAll),
    signed(wExp),
    signed(wBias),
  ]);
  const yearRows = ph.by_year.map(([year, n, auto, gap]) => [String(year), num(n), pct(auto), signed(gap)]);

  return nl ? [
    heading('Lijkt het seizoen langer en vroeger zonder automatische goedkeuring? Bij foto’s met veel automatische goedkeuring wel'),
    p(`Wie voor fenologie alleen door kenners goedgekeurde foto’s overhoudt, krijgt bij soorten met veel nieuwe automatische goedkeuring een vertekende trend. Tussen ${first} en ${last} groeide het aandeel automatisch goedgekeurde foto’s bij ${num(hi.species)} seizoensgebonden soorten met minstens 50 procentpunt. Met alle goedgekeurde foto’s samen was de mediaan van de trend ${signed(hi.onset_all[0])} dagen per decennium voor het begin van het seizoen (10%-datum) en ${signed(hi.width_all[0])} dagen voor de seizoenslengte (10% tot 90%). Zonder automatische goedkeuring wordt dat ${signed(hi.onset_expert[0])} dagen per decennium voor het begin en ${signed(hi.width_expert[0])} dagen voor de lengte: een verschil van ${margin(hi.onset_bias)} dagen per decennium voor het begin en ${margin(hi.width_bias)} voor de lengte.`),
    table(['Groep (soorten)', 'Groei auto', 'Lengte alle foto’s', 'Alleen kenner', 'Verschil (d/dec)'], groupRows, 'tested narrow'),
    p(`Dat komt niet doordat nieuwe waarnemers met een telefoon alleen in het hoogseizoen fotograferen. Binnen een vaste groep van ${num(ph.veterans.observers)} ervaren waarnemers die zowel in ${first}–${first + 2} als in ${last - 2}–${last} foto’s instuurden, is het verschil nog groter: ${margin(vet.width_bias)} dagen per decennium voor de seizoenslengte en ${margin(vet.onset_bias)} voor het begin (${num(vet.species)} soorten). In ${last} keek een kenner zelfs bij dezelfde waarnemer en dezelfde soort vaker naar vroege of late foto’s (buiten 5% en 95%) dan naar foto’s midden in het seizoen: ${pct(wo.all.tail)} tegen ${pct(wo.all.core)} (${once(wo.all.ratio)} keer zo vaak, over ${num(wo.all.pairs)} paren bij ${num(wo.all.observers)} waarnemers; bij dagvlinders ${once(wo.butterflies.ratio)} keer, bij nachtvlinders ${once(wo.moths.ratio)} keer). Automatische goedkeuring haalt dus vooral het midden van het seizoen uit de kenner-selectie.`),
    fold('Zo is het seizoen gemeten, en het beeld met waarnemingen zonder foto',
      p(`Voor elke soort (niet op de Lijst Kwetsbare Soorten) met minstens 15 door kenners goedgekeurde en 20 totale waarnemingen per jaar in minstens 9 van de 11 jaren (${first}–${last}) zijn per jaar de 10%- en 90%-datum berekend. Alleen seizoensgebonden soorten tellen mee (mediaan begin vanaf dag 45, einde tot dag 320). De cijfers tonen de mediaan van de lineaire trend per soort, met een marge van 95% over trekkingen uit soorten. Over alle ${num(ph.photos.all.species)} seizoensgebonden soorten samen hangt het lengteverschil samen met de groei van automatische goedkeuring (r = ${once(ph.photos.corr_width, 2)}). Bij groepen zonder groei van automatische goedkeuring, zoals kevers, is het verschil 0,0.`),
      p(`Met alle waarnemingen samen (ook zonder foto) is het beeld kleiner, omdat veel soorten zonder foto al vóór 2018 automatisch werden goedgekeurd. Toch blijft bij de ${num(allRec.species)} soorten met minstens 50% automatische goedkeuring in ${last - 2}–${last} een verschil van ${margin(allRec.width_bias)} dagen per decennium voor de lengte en ${margin(allRec.onset_bias)} voor het begin (bij de ${num(allGrow.species)} soorten met minstens 50 procentpunt groei: ${margin(allGrow.width_bias)} dagen).`),
      p(`Het verschil tussen alleen kenners en alle goedgekeurde foto’s lag tot en met 2018 rond nul en liep daarna elk jaar op, tegelijk met de automatische goedkeuring van foto’s. Het archief toont alleen de status van nu, en scheidt dus niet of automatische regels de randen van het seizoen overslaan of dat kenners juist vroege en late vondsten bekijken. Voor wie trends meet, maakt dat niet uit: alleen ‘Approved | Expert’ bewaren vertekent de reeks.`),
      table(['Jaar', 'Soorten', 'Foto’s automatisch', 'Gem. verschil lengte (d)'], yearRows, 'tested narrow')),
  ] : [
    heading('Does the season look longer and earlier without automatic approval? For photos with much automatic approval, yes'),
    p(`Filtering a phenology study to expert-approved photos alone warps trends for species whose automatic photo approval grew. Between ${first} and ${last}, the automatic share of photos rose by at least 50 percentage points in ${num(hi.species)} seasonal species. Across all approved photos, spring onset (10th percentile) shifted by ${signed(hi.onset_all[0])} days per decade and season length (10th to 90th percentile) by ${signed(hi.width_all[0])} days per decade. With expert approvals alone, onset shifts by ${signed(hi.onset_expert[0])} days per decade and season length flips to ${signed(hi.width_expert[0])}: a difference of ${margin(hi.onset_bias)} days per decade for onset and ${margin(hi.width_bias)} for season length.`),
    table(['Group (species)', 'Auto growth', 'Length, all photos', 'Expert only', 'Difference (d/dec)'], groupRows, 'tested narrow'),
    p(`This is not driven by new smartphone users photographing only at peak season. Within a fixed cohort of ${num(ph.veterans.observers)} veteran observers active in both ${first}–${first + 2} and ${last - 2}–${last}, the gap is even larger: ${margin(vet.width_bias)} days per decade for season length and ${margin(vet.onset_bias)} for onset (${num(vet.species)} species). In ${last}, even for the same observer photographing the same species, early and late tail photos (outside the historical 5th and 95th percentiles) carried expert approval far more often than mid-season photos: ${pct(wo.all.tail)} against ${pct(wo.all.core)} (${once(wo.all.ratio)} times as often across ${num(wo.all.pairs)} pairs and ${num(wo.all.observers)} observers; ${once(wo.butterflies.ratio)} times for butterflies, ${once(wo.moths.ratio)} times for moths). Automatic approval removes the peak of the season from the expert-only subset while leaving the tails behind.`),
    fold('How the season was measured, and the picture including records without a photo',
      p(`For each non-vulnerable species with at least 15 expert-approved and 20 total records per year in at least 9 of the 11 years (${first}–${last}), the 10th and 90th percentile days of year were computed per year. Only seasonal species are included (median onset at least day 45, median end at most day 320). Figures give the median species-level linear slope in days per decade, with 95% intervals across species resamples. Across all ${num(ph.photos.all.species)} seasonal species, the length gap tracks the rise in automatic approval (r = ${once(ph.photos.corr_width, 2)}); in groups without growth in automatic photo approval, such as beetles, the difference is 0.0.`),
      p(`Across all records (with and without a photo), the shift is smaller because many non-photo checklists were already partly automated before 2018. Even so, among the ${num(allRec.species)} species with at least 50% automatic approval in ${last - 2}–${last}, expert-only filtering shifts season length by ${margin(allRec.width_bias)} days per decade and onset by ${margin(allRec.onset_bias)} (${margin(allGrow.width_bias)} days across the ${num(allGrow.species)} species whose automatic share grew by at least 50 points).`),
      p('The within-year gap between expert-only and all approved photos stayed near zero through 2018 and climbed every year from 2019 onward alongside automated photo approval. Because the archive holds today’s status only, it cannot separate automated rules excluding seasonal tails from experts selectively checking early and late sightings. For trend estimation the consequence is the same: dropping ‘Approved | Automated’ introduces a systematic selection bias.'),
      table(['Year', 'Species', 'Photos automatic', 'Mean length gap (d)'], yearRows, 'tested narrow')),
  ];
}
