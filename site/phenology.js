import { el } from './dom.js';
import { lang, num, pct } from './i18n.js';
import { groupName } from './names.js';
import { overYears, perGroup } from './seasonchart.js';
import { fold, once, table } from './tables.js';

const p = (...parts) => el('p', {}, ...parts);
const signed = (n, digits = 1) => {
  const size = once(Math.abs(n), digits);
  return size === once(0, digits) ? size : `${n > 0 ? '+' : '−'}${size}`;
};
const margin = ([value, low, high]) => `${signed(value)} (${signed(low)} ${lang() === 'nl' ? 'tot' : 'to'} ${signed(high)})`;

export function phenology({ phenology: ph }) {
  if (!ph) return [];
  const nl = lang() === 'nl';
  const [first, last] = ph.years;
  const hi = ph.photos.high_growth;
  const vet = ph.veterans.high_growth;
  const allRec = ph.all_records.high_late;
  const allGrow = ph.all_records.high_growth;
  const thin = ph.photos.thinned;
  const wo = ph.within_observer;
  const times = ({ tail, core }) => once(tail / core);
  const heading = (text) => el('h2', { tabindex: '-1', id: 'seizoen' }, text);
  const groupRows = ph.photos.groups.map(([name, n, dAuto, , , wAll, wExp, wBias]) => [
    `${groupName(name)} (${num(n)})`,
    signed(dAuto * 100),
    signed(wAll),
    signed(wExp),
    signed(wBias),
  ]);
  const charts = [overYears(ph.by_year, signed), ...perGroup(ph.photos.groups, signed)];
  const yearRows = ph.by_year.map(([year, n, auto, gap]) => [String(year), num(n), pct(auto), signed(gap)]);

  return nl ? [
    heading('Met alleen foto’s die een kenner goedkeurde, valt de trend in seizoenslengte vaak hoger uit'),
    ...charts,
    p(`Gebruik je voor fenologie alleen foto’s die een kenner goedkeurde, dan kan de trend anders uitvallen. Bij ${num(hi.species)} seizoensgebonden soorten steeg het aandeel automatisch goedgekeurde foto’s tussen ${first}–${first + 2} en ${last - 2}–${last} met minstens 50 procentpunt. Over deze soorten is het mediane verschil met alle goedgekeurde foto’s ${margin(hi.width_bias)} dagen per decennium voor de lengte van het seizoen en ${margin(hi.onset_bias)} voor het begin. De mediane trend in lengte is ${margin(hi.width_all)} met alle foto’s en ${margin(hi.width_expert)} met alleen kenners. Voor het begin is dat ${margin(hi.onset_all)} en ${margin(hi.onset_expert)}. Het verschil is dus duidelijker dan de trends zelf. Een afwijkend jaar verschuift beide trends samen en telt daardoor minder mee in het verschil. Over alle ${num(ph.photos.all.species)} soorten is het mediane verschil in lengte ${signed(ph.photos.all.width_bias[0])}. Bij ${pct(ph.photos.longer)} is de trend in lengte hoger met alleen kenners, bij ${pct(ph.photos.shorter)} lager en bij de rest gelijk. Welke trend klopt, is niet bekend: ook alle goedgekeurde foto’s samen zijn geen vaste steekproef.`),
    fold('De cijfers per groep',
      table(['Groep (soorten)', 'Groei automatisch', 'Alle foto’s', 'Alleen kenners', 'Verschil'], groupRows, 'tested narrow'),
      p('De groei van automatische goedkeuring staat in procentpunten. ‘Alle foto’s’ en ‘Alleen kenners’ geven de trend in lengte, in dagen per decennium. ‘Verschil’ is de trend met alleen kenners min die met alle foto’s. De tabel toont niet alle groepen. Alle cijfers zijn medianen per groep. Het mediane verschil per soort is niet gelijk aan het verschil tussen de medianen.')),
    p(`Het verschil komt niet alleen door nieuwe waarnemers. Bij ${num(ph.veterans.observers)} waarnemers met minstens 10 foto’s in zowel ${first}–${first + 2} als ${last - 2}–${last} is het ongeveer even groot: ${margin(vet.width_bias)} dagen per decennium voor de lengte en ${margin(vet.onset_bias)} voor het begin (${num(vet.species)} soorten). Ook het kleinere aantal foto’s verklaart het verschil niet. Worden bij de ${num(hi.species)} soorten per jaar willekeurig evenveel foto’s gekozen als de kenners goedkeurden, dan is het verschil ${signed(thin.width_bias)} voor de lengte en ${signed(thin.onset_bias)} voor het begin.`),
    p(`In ${last} waren vroege en late foto’s vaker door een kenner goedgekeurd dan foto’s midden in het seizoen, bij dezelfde waarnemer en soort: gemiddeld ${pct(wo.all.tail)} tegen ${pct(wo.all.core)}. Dat is ${times(wo.all)} keer zo vaak, bij dagvlinders ${times(wo.butterflies)} en bij nachtvlinders ${times(wo.moths)} keer. Dit geldt voor soorten waarvan minstens de helft van de foto’s automatisch is goedgekeurd. Bij die soorten was van de vroege en late foto’s gemiddeld ${pct(1 - wo.all.tail)} per waarnemer en soort automatisch goedgekeurd.`),
    fold('Zo is het seizoen gemeten, en het beeld met waarnemingen zonder foto',
      p(`Voor elke soort (niet op de Lijst Kwetsbare Soorten) met per jaar minstens 15 door kenners goedgekeurde waarnemingen en in totaal minstens 20, in minstens 9 van de 11 jaren (${first}–${last}) zijn per jaar de 10%- en 90%-datum berekend. Alleen seizoensgebonden soorten tellen mee (mediane begindatum op of na dag 45 van het jaar, mediane einddatum uiterlijk op dag 320). De cijfers tonen de mediaan van de lineaire trend per soort, met een marge van 95% over trekkingen uit soorten en jaren samen. Elf jaar is weinig en opeenvolgende jaren kunnen op elkaar lijken. De marges zijn dus waarschijnlijk te smal. Worden steeds drie opeenvolgende jaren samen getrokken, dan zijn ze ruimer: voor het lengteverschil +1,4 tot +14,8 en voor het begin −6,9 tot −0,2. Over alle ${num(ph.photos.all.species)} seizoensgebonden soorten samen hangt het lengteverschil samen met de groei van automatische goedkeuring (r = ${once(ph.photos.corr_width, 2)}).`),
      p(`Vroeg en laat is hier: vóór de 5%-datum of na de 95%-datum van waarnemingen die een kenner goedkeurde, tot en met ${first + 2}. Dit gaat over ${num(wo.all.pairs)} combinaties van waarnemer en soort, bij soorten met minstens 100 foto’s in ${last}, waarvan minstens de helft automatisch is goedgekeurd.`),
      p(`Met alle waarnemingen, met en zonder foto, is er ook een verschil. Bij de ${num(allRec.species)} soorten met minstens 50% automatische goedkeuring in ${last - 2}–${last} is het ${margin(allRec.width_bias)} dagen per decennium voor de lengte en ${margin(allRec.onset_bias)} voor het begin. Bij de ${num(allGrow.species)} soorten met minstens 50 procentpunt groei is het ${margin(allGrow.width_bias)} dagen voor de lengte. Dit zijn deels andere soorten dan bij de foto’s, dus de cijfers zijn niet rechtstreeks te vergelijken. Waarnemingen zonder foto van vóór 2018 staan nu vaak ook als automatisch goedgekeurd in het archief.`),
      p('Tot en met 2018 lag het verschil in lengte rond nul. Daarna werd het groter, net als het aandeel automatisch goedgekeurde foto’s. De soorten in deze tabel verschillen per jaar. Het archief toont alleen goedgekeurde waarnemingen, met de status van nu. Of automatische goedkeuring vroege en late foto’s vaker overslaat, of kenners die juist vaker bekijken, is er niet uit af te leiden. Vergelijk daarom bij een trend de uitkomst met en zonder automatische goedkeuring.'),
      table(['Jaar', 'Soorten', 'Automatisch, gemiddeld per soort', 'Gemiddeld verschil in lengte (dagen)'], yearRows, 'tested narrow')),
  ] : [
    heading('With expert-approved photos alone, the trend in season length often comes out higher'),
    ...charts,
    p(`If you use only expert-approved photos for phenology, the trend can come out differently. In ${num(hi.species)} seasonal species, the automatically approved share of photos rose by at least 50 percentage points between ${first}–${first + 2} and ${last - 2}–${last}. Per species, the median difference from all approved photos is ${margin(hi.width_bias)} days per decade for season length and ${margin(hi.onset_bias)} for onset. The median trend in length is ${margin(hi.width_all)} with all photos and ${margin(hi.width_expert)} with experts alone. For onset it is ${margin(hi.onset_all)} and ${margin(hi.onset_expert)}. So the difference is clearer than the trends themselves. An unusual year shifts both trends together, so it counts for less in the difference. Across all ${num(ph.photos.all.species)} species, the median difference in length is ${signed(ph.photos.all.width_bias[0])}. The trend in length is higher with experts alone in ${pct(ph.photos.longer)}, lower in ${pct(ph.photos.shorter)} and equal in the rest. Which trend is right is not known: all approved photos together are not a fixed sample either.`),
    fold('The figures per group',
      table(['Group (species)', 'Auto growth', 'All photos', 'Expert only', 'Gap'], groupRows, 'tested narrow'),
      p('The growth of automatic approval is in percentage points. ‘All photos’ and ‘Expert only’ give the trend in length, in days per decade. ‘Gap’ is the trend with experts alone minus that with all photos. The table does not show all groups. All figures are group medians. The median difference per species is not the difference between the medians.')),
    p(`New observers alone do not explain the difference. Among ${num(ph.veterans.observers)} observers with at least 10 photos in both ${first}–${first + 2} and ${last - 2}–${last} it is about as large: ${margin(vet.width_bias)} days per decade for length and ${margin(vet.onset_bias)} for onset (${num(vet.species)} species). Having fewer photos does not explain it either. If as many photos as the experts approved are picked at random per year for the ${num(hi.species)} species, the difference is ${signed(thin.width_bias)} for length and ${signed(thin.onset_bias)} for onset.`),
    p(`In ${last}, early and late photos were expert-approved more often than mid-season photos by the same observer of the same species: ${pct(wo.all.tail)} against ${pct(wo.all.core)} on average. That is ${times(wo.all)} times as often, ${times(wo.butterflies)} times for butterflies and ${times(wo.moths)} times for moths. This covers species with at least half of their photos approved automatically. In those species, an average of ${pct(1 - wo.all.tail)} of early and late photos per observer and species was approved automatically.`),
    fold('How the season was measured, and the picture including records without a photo',
      p(`For each species not on the NDFF list of vulnerable species with at least 15 expert-approved and 20 total records per year in at least 9 of the 11 years (${first}–${last}), the 10th and 90th percentile days of year were computed per year. Only seasonal species are included (median onset at least day 45, median end at most day 320). Figures give the median species-level linear slope in days per decade, with 95% margins over draws of species and years together. Eleven years is a short series, and successive years can resemble each other. So the margins are probably too narrow. If three successive years are always drawn together, they are wider: +1.4 to +14.8 for the difference in length and −6.9 to −0.2 for onset. Across all ${num(ph.photos.all.species)} seasonal species, the length gap tracks the rise in automatic approval (r = ${once(ph.photos.corr_width, 2)}).`),
      p(`Early and late here mean before the 5% date or after the 95% date of expert-approved records up to ${first + 2}. This covers ${num(wo.all.pairs)} combinations of observer and species, for species with at least 100 photos in ${last}, at least half of them approved automatically.`),
      p(`Across all records, with and without a photo, there is a difference too. Among the ${num(allRec.species)} species with at least 50% automatic approval in ${last - 2}–${last}, it is ${margin(allRec.width_bias)} days per decade for length and ${margin(allRec.onset_bias)} for onset. Among the ${num(allGrow.species)} species whose automatic share grew by at least 50 points, it is ${margin(allGrow.width_bias)} days for length. These are partly different species from those with photos, so the figures cannot be compared directly. Records without a photo from before 2018 are now often marked as approved automatically in the archive too.`),
      p('Through 2018 the difference in length was near zero. After that it grew, as did the share of automatically approved photos. The species in this table differ from year to year. The archive shows only approved records, with their status today. It cannot tell whether automatic approval skips early and late photos more often, or whether experts check those more often. So for a trend, compare the result with and without automatic approval.'),
      table(['Year', 'Species', 'Automatic, mean per species', 'Mean length gap (d)'], yearRows, 'tested narrow')),
  ];
}
