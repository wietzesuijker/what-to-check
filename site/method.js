import { el, load } from './dom.js';
import { lang, num, pct } from './i18n.js';
import { common, groupName } from './names.js';

let meta, sources;
const link = (href, text) => el('a', { href, rel: 'noopener' }, text);
const h2 = (text) => el('h2', {}, text);
const p = (...parts) => el('p', {}, ...parts);
const ul = (...items) => el('ul', {}, items.map((item) => el('li', {}, item)));
const ARCHIVE = 'https://doi.org/10.15468/5nilie';
const ABOUT = 'https://www.gbif.org/dataset/8a863029-f435-446a-821e-275f4f641165#methodology';

function facts() {
  const sum = (key) => Object.values(meta.groups).reduce((n, g) => n + g[key], 0);
  const { records, auto, photos, auto_photos: autoPhotos } = meta.totals;
  const spread = meta.spread.years.map(([year, , , all, lone]) => [year, all, lone]);
  const at = (year) => { const [, all, lone] = spread.find((row) => row[0] === year); return pct(lone / all); };
  const whole = (year) => { const [, all, lone] = meta.spread.years.find((row) => row[0] === year); return pct(lone / all); };
  const train = meta.training.splits.find(([name]) => name === 'train_id');
  const [y, m, d] = meta.archive.split('-').map(Number);
  return { spread, at, whole, last: spread.at(-1), train, trainYear: meta.training.years.at(-1), records, auto, photos, autoPhotos, cells: sum('cells'), lone: sum('lone'), found: sum('elsewhere'),
    archive: new Date(Date.UTC(y, m - 1, d)).toLocaleDateString(lang() === 'nl' ? 'nl-NL' : 'en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }) };
}

// Share of the corrected moth records and of the others that each rule would have picked.
function tested(head, names) {
  const once = (n) => n.toLocaleString(lang() === 'nl' ? 'nl-NL' : 'en-GB', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  return el('div', { class: 'scroll' }, el('table', { class: 'tested' },
    el('thead', {}, el('tr', {}, head.map((text) => el('th', { scope: 'col' }, text)))),
    el('tbody', {}, Object.entries(names).map(([rule, name]) => {
      const [corrected, others, ratio, low, high] = meta.backtest.rules[rule];
      return el('tr', {}, el('th', { scope: 'row' }, name), el('td', {}, pct(corrected)), el('td', {}, pct(others)), el('td', {}, `${once(ratio)} `, el('span', {}, `(${once(low)}–${once(high)})`)));
    }))));
}

function credits(summary) {
  const label = (url) => (url.includes('zero') ? 'CC0' : url.includes('by-nc') ? 'CC BY-NC 4.0' : 'CC BY 4.0');
  return el('details', {}, el('summary', {}, summary(num(sources.length))),
    el('ul', {}, sources.map(([, title, doi, licence]) => el('li', {}, link(`https://doi.org/${doi}`, title), `, ${label(licence)}`))));
}

// Share of new squares without an expert, per group in three years, and the species with most.
function newcomers(head, speciesHead, summary) {
  const { groups, species } = meta.spread;
  const when = [...new Set(groups.map(([, year]) => year))].sort();
  const share = (name, year) => { const row = groups.find((g) => g[0] === name && g[1] === year); return row ? row[3] / row[2] : 0; };
  const names = [...new Set(groups.map(([name]) => name))].sort((a, b) => share(b, when.at(-1)) - share(a, when.at(-1)));
  const table = (top, rows) => el('div', { class: 'scroll' }, el('table', { class: 'tested' },
    el('thead', {}, el('tr', {}, top.map((text) => el('th', { scope: 'col' }, text)))),
    el('tbody', {}, rows.map(([first, ...cells]) => el('tr', {}, el('th', { scope: 'row' }, first), cells.map((cell) => el('td', {}, cell)))))));
  return el('details', {}, el('summary', {}, summary),
    table([head, ...when.map(String)], names.map((name) => [groupName(name), ...when.map((year) => pct(share(name, year)))])),
    table(speciesHead, species.map(([latin, dutchName, , all, lone]) => [common([latin, dutchName]), num(all), num(lone)])));
}

function years(head, rows) {
  return el('div', { class: 'scroll' }, el('table', {},
    el('thead', {}, el('tr', {}, head.map((text) => el('th', { scope: 'col' }, text)))),
    el('tbody', {}, rows.map(([year, all, auto]) => {
      const bar = el('span');
      bar.style.width = `${(100 * auto) / all}%`;
      return el('tr', { title: `${num(auto)} / ${num(all)}` }, el('td', {}, String(year)), el('td', { class: 'bar' }, bar), el('td', {}, pct(auto / all)));
    }))));
}

const dutch = (f) => [
  el('h1', {}, 'Zo is dit gemaakt, en dit weten we niet'),
  p('Vrijwilligers en automatische goedkeuring maken samen een schat aan gegevens mogelijk. Kenners hebben te weinig tijd om alles te bekijken. Deze site helpt kiezen waar hun blik het meeste toevoegt.'),
  h2('Automatisch goedgekeurd is niet hetzelfde als door AI goedgekeurd'),
  p(`Het archief van ${f.archive} telt ${num(f.records)} Nederlandse waarnemingen. Daarvan zijn er ${num(f.auto)} (${pct(f.auto / f.records)}) automatisch goedgekeurd. Maar ${num(f.autoPhotos)} daarvan (${pct(f.autoPhotos / f.auto)}) hebben een foto. Het archief zegt niet per waarneming welke methode is gebruikt.`),
  p('Volgens ', link(ABOUT, 'Observation.org'), ' stellen kenners regels op waarmee gewone soorten zonder foto automatisch worden goedgekeurd. Een waarneming met foto kan automatisch worden goedgekeurd als de beeldherkenning zeker is en de waarneming bij die regels past.'),
  p('Bij waarnemingen met een foto groeit het aandeel met automatische goedkeuring snel. Dit gaat om het jaar van de waarneming, niet van de goedkeuring. Recente waarnemingen kunnen nog door een kenner worden bekeken.'),
  years(['Jaar', 'Met foto en automatisch goedgekeurd', 'Aandeel'], meta.years),
  h2('De kaart'),
  p(`Een vak is 0,05 bij 0,05 graad, ongeveer 3,4 bij 5,6 kilometer. Preciezere coördinaten geeft het archief niet voor Nederland. Voor elke soort in elk vak telde ik of minstens één waarneming door een kenner is goedgekeurd. In ${num(f.lone)} van de ${num(f.cells)} combinaties was dat niet zo.`),
  p(`In ${num(f.found)} daarvan (${pct(f.found / f.lone)}) staat de soort wel in een andere bron op GBIF, in hetzelfde vak of een vak ernaast. Denk aan museumcollecties, iNaturalist en meetnetten. Dat is steun, geen bewijs: iemand kan dezelfde vondst op twee plekken invoeren, en oude vondsten zeggen weinig over nu. Niet meegeteld: automatische namen van Pl@ntNet, fossielen, levende collecties, een telling die zelf uit Observation.org komt, en locaties met meer dan 5 kilometer onzekerheid.`),
  h2('Nieuwe plekken met foto krijgen minder vaak een kennersoordeel'),
  p(`Als een soort voor het eerst in een vak wordt gemeld, met foto, keurde een kenner dan een waarneming uit dat eerste jaar goed? In 2017 bleef dat bij ${f.at(2017)} van de nieuwe combinaties uit. In ${f.last[0]} was dat ${f.at(f.last[0])}: ${num(f.last[2])} van de ${num(f.last[1])}.`),
  years(['Eerste jaar', 'Met foto, zonder kenner in dat jaar', 'Aandeel'], f.spread),
  p('Alleen goedkeuringen van waarnemingen uit het eerste jaar tellen. Anders lijken oude vakken beter, omdat die meer jaren hadden om een kenner te krijgen. Kenners kunnen recente waarnemingen nog bekijken. Dit laat zien wie er keek, niet of de naam klopt. De groepen lopen sterk uiteen.'),
  p(`Zonder foto is het beeld anders. Alles samen daalde het aandeel van ${f.whole(2012)} in 2012 naar ${f.whole(2020)} in 2020 en steeg het daarna naar ${f.whole(f.last[0])} in ${f.last[0]}.`),
  newcomers('Groep, met en zonder foto', ['Soort, nieuwe vakken sinds 2021', 'Nieuw', 'Nu nog zonder kenner'], 'Toon per groep, en de tien soorten met de meeste vakken'),
  h2('Automatische goedkeuring komt terug in trainingsgegevens voor AI'),
  p(link('https://huggingface.co/datasets/yuyan-chen/open-insect', 'Open-Insect'), `, een openbare verzameling om beeldherkenning van nachtvlinders te trainen en te toetsen, gebruikt foto’s van Observation.org. Ik zocht de Nederlandse trainingsfoto’s voor West-Europa op in het archief. Van de ${num(f.train[1])} foto’s horen er ${num(f.train[2])} (${pct(f.train[2] / f.train[1])}) bij een waarneming die alleen automatisch is goedgekeurd. Bij waarnemingen uit ${f.trainYear[0]} is dat ${pct(f.trainYear[2] / f.trainYear[1])}.`),
  p('Zo kan het oordeel van de ene computer de les voor de volgende worden. Of dat modellen slechter maakt, heb ik niet gemeten. Automatisch goedgekeurd betekent niet onjuist, en de status is die van nu, niet van toen de verzameling werd gemaakt. Wie zulke gegevens gebruikt, kan de status in het archief opzoeken en apart houden.'),
  h2('De lijst'),
  ul('Alleen automatisch goedgekeurde waarnemingen met een foto.',
    'Plaats: geen door een kenner goedgekeurde waarneming van de soort in het vak of de acht vakken eromheen. Dat kan al bij zo’n 7 kilometer zijn.',
    'Buiten het seizoen: geen door een kenner goedgekeurde waarneming binnen 21 dagen van de datum, bij soorten met minstens 50 gedateerde waarnemingen.'),
  p(`Kies je bij Toon voor "Rode Lijst zonder kenner", dan zie je ${num(meta.checks.gap)} waarnemingen met foto van soorten op de Rode Lijst, in vakken waar nog geen kenner de soort goedkeurde. Een goedgekeurde foto per vak is genoeg.`),
  p('Dit zijn eenvoudige regels. Soorten die zich uitbreiden vallen ook op. Rode Lijst en invasieve soorten staan bovenaan, daarna telt de afstand.'),
  h2('Vindt de lijst waarnemingen die later een andere naam kregen?'),
  p(`Voor nachtvlinders kon ik dat toetsen. Ik vergeleek een openbare kopie van oktober 2023 met het archief van nu. ${num(meta.backtest.corrected)} waarnemingen van ${num(meta.backtest.species)} soorten kregen intussen een andere soortnaam. Andere spellingen, nieuwe geslachtsnamen en naamswijzigingen van 20 of meer tegelijk telden niet mee. De vergelijking is met ${num(meta.backtest.others)} andere waarnemingen van dezelfde soorten.`),
  tested(['Regel', 'Later hernoemd', 'Niet hernoemd', 'Verhouding (95%)'], { listed: 'Op de lijst', far_4: 'Minstens 4 vakken ver', far_6: 'Minstens 6 vakken ver', alone: 'Niet in andere bronnen' }),
  p('Later hernoemde waarnemingen voldeden dus vaker aan de regels, en hoe verder weg, hoe sterker. Ontbreken in andere bronnen zei bijna niets, daarom telt het niet mee in de volgorde.'),
  p(`Dit heeft grenzen. Het gaat alleen om nachtvlinders en om weinig gevallen. Nu zijn ${num(meta.backtest.expert_now)} van de ${num(meta.backtest.corrected)} door een kenner goedgekeurd, en kenners bekijken een ongewone plek misschien eerder. Een deel van het verschil kan dus aandacht zijn, geen fout. Het zegt ook niet hoe vaak automatische goedkeuring fout is.`),
  h2('De steekproef'),
  p('Voor twaalf groepen met genoeg opvallende waarnemingen zijn 100 willekeurige getrokken en tot 100 extra uit de opvallende. Omdat bekend is hoe groot elk deel is, kan uit de antwoorden een foutpercentage met onzekerheid worden berekend. Dat percentage geldt alleen voor waarnemingen in dit archief met een foto die goed genoeg is om te beoordelen. Wat al is afgekeurd zit er niet in. Je ziet de gemelde naam, dus dat kan je oordeel sturen.'),
  p('Zolang kenners de steekproef niet hebben gedaan, staat hier geen foutpercentage.'),
  h2('Wat je moet weten'),
  ul('Ik lees "Approved | Expert" en "Approved | Expert | Evidence" als beoordeling door een mens, en "Approved | Automated" als automatisch. Dit is nog niet bevestigd door Observation.org.',
    'Het archief bevat alleen goedgekeurde waarnemingen. Afgekeurde en openstaande waarnemingen ontbreken.',
    'De Rode Lijst voor vogels gaat over broedvogels. Een wintergast kan dus een status tonen die er niet bij past.',
    'Voor paddenstoelen en groepen met alleen een Rode Lijst uit 2004 toont deze site geen status. Geen label betekent dus niet: niet bedreigd.',
    'Namen kunnen tussen bronnen verschillen. Daardoor kan steun uit een andere bron worden gemist.'),
  h2('Privacy en foto’s'),
  p('Deze site noemt en vergelijkt geen waarnemers of kenners. Een foto wordt pas geladen als je erop klikt, rechtstreeks van observation.org. Die site ziet dan je internetadres. Je antwoorden en taalkeuze blijven in je browser.'),
  h2('Bronnen'),
  ul(el('span', {}, link(ARCHIVE, 'Observation.org, Nature data from around the World'), `, archief van ${f.archive}, CC BY-NC 4.0`),
    el('span', {}, link('https://registry.opendata.aws/gbif/', 'GBIF, maandelijkse kopie op Amazon'), ', 1 december 2026'),
    el('span', {}, link('https://www.nederlandsesoorten.nl/', 'Nederlands Soortenregister'), ', Naturalis, CC BY 4.0'),
    link('https://zenodo.org/records/11358689', 'AMI, kopie van nachtvlinderwaarnemingen uit oktober 2023'),
    'GRIIS, invasieve exoten in Nederland, CC BY 4.0', 'Besluiten Rode Lijsten in de Staatscourant, 2015 tot en met 2026',
    el('span', {}, 'Lettertype ', link('https://github.com/huertatipografica/Alegreya-Sans', 'Alegreya Sans'), ', SIL Open Font License')),
  credits((n) => `De ${n} andere bronnen op GBIF die als steun zijn geteld`),
];

const english = (f) => [
  el('h1', {}, 'How this was made, and what is not known'),
  p('Volunteers and automatic approval together make a very large body of data possible. Experts have too little time to look at everything. This site helps to choose where their look adds most.'),
  h2('Approved automatically does not mean approved by AI'),
  p(`The archive of ${f.archive} holds ${num(f.records)} Dutch records. Of these, ${num(f.auto)} (${pct(f.auto / f.records)}) were approved automatically, but only ${num(f.autoPhotos)} of those (${pct(f.autoPhotos / f.auto)}) have a photo. The archive does not say per record which method was used.`),
  p('According to ', link(ABOUT, 'Observation.org'), ', experts set rules by which common species without a photo are approved automatically. A record with a photo can be approved automatically when image recognition is certain and the record fits those rules.'),
  p('Among records with a photo, the automatic share is growing fast. This is the year of the sighting, not of the approval. Experts may still look at recent records.'),
  years(['Year', 'With photo and approved automatically', 'Share'], meta.years),
  h2('The map'),
  p(`A square is 0.05 by 0.05 degrees, about 3.4 by 5.6 kilometres. The archive gives no finer coordinates for the Netherlands. For every species in every square I counted whether an expert approved at least one record. In ${num(f.lone)} of the ${num(f.cells)} combinations none had been.`),
  p(`In ${num(f.found)} of those (${pct(f.found / f.lone)}) another source on GBIF does have the species, in the same square or one next to it. Examples are museum collections, iNaturalist and monitoring schemes. This is support, not proof: one find can be entered in two places, and old finds say little about today. Not counted: automatic names from Pl@ntNet, fossils, living collections, a count that itself comes from Observation.org, and locations with more than 5 kilometres of uncertainty.`),
  h2('New places with a photo get an expert’s judgement less often'),
  p(`When a species is first reported in a square, with a photo, did an expert approve a record from that first year? In 2017 none did for ${f.at(2017)} of the new combinations. In ${f.last[0]} it was ${f.at(f.last[0])}: ${num(f.last[2])} of ${num(f.last[1])}.`),
  years(['First year', 'With photo, no expert that year', 'Share'], f.spread),
  p('Only approvals of records from the first year count. Otherwise old squares look better, because they had more years to get an expert. Experts may still look at recent records. This shows who looked, not whether the name is right. The groups differ widely.'),
  p(`Without photos the picture differs. Taken together, the share fell from ${f.whole(2012)} in 2012 to ${f.whole(2020)} in 2020 and then rose to ${f.whole(f.last[0])} in ${f.last[0]}.`),
  newcomers('Group, with and without photo', ['Species, new squares since 2021', 'New', 'Still no expert'], 'Show per group, and the ten species with most squares'),
  h2('Automatic approval returns in training data for AI'),
  p(link('https://huggingface.co/datasets/yuyan-chen/open-insect', 'Open-Insect'), `, a public collection for training and testing image recognition of moths, uses photos from Observation.org. I looked up the Dutch training photos for Western Europe in the archive. Of the ${num(f.train[1])} photos, ${num(f.train[2])} (${pct(f.train[2] / f.train[1])}) belong to a record that was only approved automatically. For records from ${f.trainYear[0]} it is ${pct(f.trainYear[2] / f.trainYear[1])}.`),
  p('In this way one computer’s judgement can become the next one’s lesson. Whether that makes models worse I have not measured. Approved automatically does not mean incorrect, and the status is that of today, not of when the collection was made. Anyone using such data can look up the status in the archive and keep those labels apart.'),
  h2('The list'),
  ul('Only records with a photo that were approved automatically.',
    'Place: no expert-approved record of the species in the square or the eight around it. That can be as near as about 7 kilometres.',
    'Out of season: no expert-approved record within 21 days of the date, for species with at least 50 dated records.'),
  p(`If you choose "Red List without expert" under Show, you see ${num(meta.checks.gap)} records with a photo of Red List species, in squares where no expert has approved the species yet. One approved photo per square is enough.`),
  p('These are simple rules. Species that are spreading also stand out. Red List and invasive species come first, then distance counts.'),
  h2('Does the list find records that later got another name?'),
  p(`For moths I could test this. I compared a public copy from October 2023 with the archive of today. ${num(meta.backtest.corrected)} records of ${num(meta.backtest.species)} species have since been given another species name. Other spellings, new genus names and changes of 20 or more at once were left out. The comparison is with ${num(meta.backtest.others)} other records of the same species.`),
  tested(['Rule', 'Renamed later', 'Not renamed', 'Ratio (95%)'], { listed: 'On the list', far_4: 'At least 4 squares away', far_6: 'At least 6 squares away', alone: 'Not in other sources' }),
  p('Records that were renamed later met the rules more often, and more so the further away they were. Being absent from other sources said almost nothing, so it does not affect the order.'),
  p(`This has limits. It covers moths only, and few cases. Experts have by now approved ${num(meta.backtest.expert_now)} of the ${num(meta.backtest.corrected)}, and experts may look sooner at an unusual place. Part of the difference may therefore be attention, not error. Nor does it say how often automatic approval is wrong.`),
  h2('The sample'),
  p('For twelve groups with enough unusual records, 100 random records were drawn, and up to 100 extra from the unusual ones. Because the size of each part is known, the answers can give an error rate with its uncertainty. That rate only covers records in this archive whose photo is good enough to judge. Records already rejected are not in it. You see the reported name, which can steer your judgement.'),
  p('Until experts have done the sample, no error rate is shown here.'),
  h2('Good to know'),
  ul('I read "Approved | Expert" and "Approved | Expert | Evidence" as judged by a person, and "Approved | Automated" as automatic. Observation.org has not confirmed this yet.',
    'The archive holds approved records only. Rejected and open records are missing.',
    'The Red List for birds covers breeding birds, so a winter visitor can show a status that does not fit.',
    'For fungi, and for groups whose only Red List dates from 2004, this site shows no status. No label therefore does not mean: not threatened.',
    'Names can differ between sources, so support from another source can be missed.'),
  h2('Privacy and photos'),
  p('This site does not name or compare observers or experts. A photo loads only when you click it, directly from observation.org, which then sees your internet address. Your answers and language stay in your browser.'),
  h2('Sources'),
  ul(el('span', {}, link(ARCHIVE, 'Observation.org, Nature data from around the World'), `, archive of ${f.archive}, CC BY-NC 4.0`),
    el('span', {}, link('https://registry.opendata.aws/gbif/', 'GBIF monthly copy on Amazon'), ', 1 December 2026'),
    el('span', {}, link('https://www.nederlandsesoorten.nl/', 'Dutch Species Register'), ', Naturalis, CC BY 4.0'),
    link('https://zenodo.org/records/11358689', 'AMI, copy of moth records from October 2023'),
    'GRIIS, invasive species in the Netherlands, CC BY 4.0', 'Red List decrees in the Dutch government gazette, 2015 to 2026',
    el('span', {}, 'Typeface ', link('https://github.com/huertatipografica/Alegreya-Sans', 'Alegreya Sans'), ', SIL Open Font License')),
  credits((n) => `The ${n} other sources on GBIF that were counted as support`),
];

export function init(loaded) { meta = loaded; }
export async function show() { sources = await load('sources'); document.getElementById('view-methode').replaceChildren(...(lang() === 'nl' ? dutch : english)(facts())); }
