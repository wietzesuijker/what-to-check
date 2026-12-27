import { el } from './dom.js';
import { lang, num, pct } from './i18n.js';

let meta;
const link = (href, text) => el('a', { href, rel: 'noopener' }, text);
const h2 = (text) => el('h2', {}, text);
const p = (...parts) => el('p', {}, ...parts);
const ul = (...items) => el('ul', {}, items.map((item) => el('li', {}, item)));
const ARCHIVE = 'https://doi.org/10.15468/5nilie';

function facts() {
  const sum = (key) => Object.values(meta.groups).reduce((n, g) => n + g[key], 0);
  const { records, auto, photos, auto_photos: autoPhotos } = meta.totals;
  const [y, m, d] = meta.archive.split('-').map(Number);
  return { records, auto, photos, autoPhotos, cells: sum('cells'), lone: sum('lone'), found: sum('elsewhere'),
    archive: new Date(Date.UTC(y, m - 1, d)).toLocaleDateString(lang() === 'nl' ? 'nl-NL' : 'en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }) };
}

function years(head) {
  return el('div', { class: 'scroll' }, el('table', {},
    el('thead', {}, el('tr', {}, head.map((text) => el('th', { scope: 'col' }, text)))),
    el('tbody', {}, meta.years.map(([year, all, auto]) => {
      const bar = el('span');
      bar.style.width = `${(100 * auto) / all}%`;
      return el('tr', { title: `${num(auto)} / ${num(all)}` }, el('td', {}, String(year)), el('td', { class: 'bar' }, bar), el('td', {}, pct(auto / all)));
    }))));
}

const dutch = (f) => [
  el('h1', {}, 'Zo is dit gemaakt, en dit weten we niet'),
  p('Miljoenen vrijwilligers en automatische goedkeuring maken samen een schat aan gegevens mogelijk. Kenners hebben te weinig tijd om alles te bekijken. Deze site helpt kiezen waar hun blik het meeste toevoegt.'),
  h2('Automatisch goedgekeurd is niet hetzelfde als door AI goedgekeurd'),
  p(`Het archief van ${f.archive} telt ${num(f.records)} Nederlandse waarnemingen. Daarvan zijn er ${num(f.auto)} (${pct(f.auto / f.records)}) automatisch goedgekeurd. Maar ${num(f.autoPhotos)} daarvan (${pct(f.autoPhotos / f.auto)}) hebben een foto. Zonder foto kan er geen beeldherkenning zijn gebruikt. Het archief zegt niet welke methode is toegepast.`),
  p('Bij waarnemingen met een foto groeit het aandeel met automatische goedkeuring snel. Dit gaat om het jaar van de waarneming, niet van de goedkeuring. Recente waarnemingen kunnen nog door een kenner worden bekeken.'),
  years(['Jaar', 'Met foto en automatisch goedgekeurd', 'Aandeel']),
  h2('De kaart'),
  p(`Een vak is 0,05 bij 0,05 graad, ongeveer 3,4 bij 5,6 kilometer. Preciezer zijn de locaties in het archief niet. Voor elke soort in elk vak telde ik of minstens één waarneming door een kenner is goedgekeurd. In ${num(f.lone)} van de ${num(f.cells)} combinaties was dat niet zo.`),
  p(`In ${num(f.found)} daarvan (${pct(f.found / f.lone)}) staat de soort wel in een andere bron op GBIF, in hetzelfde vak of een vak ernaast. Denk aan museumcollecties, iNaturalist en meetnetten. Dat is steun, geen bewijs: iemand kan dezelfde vondst op twee plekken invoeren, en oude vondsten zeggen weinig over nu.`),
  h2('De lijst'),
  ul('Alleen automatisch goedgekeurde waarnemingen met een foto.',
    'Ver weg: geen door een kenner goedgekeurde waarneming van de soort in het vak of de acht vakken eromheen.',
    'Buiten het seizoen: geen door een kenner goedgekeurde waarneming binnen 21 dagen van de datum, bij soorten met minstens 50 gedateerde waarnemingen.'),
  p('Dit zijn eenvoudige regels. Het is nog niet getoetst of ze fouten beter vinden dan toeval. Soorten die zich uitbreiden vallen ook op.'),
  h2('De steekproef'),
  p('Per groep zijn tot 100 willekeurige waarnemingen getrokken en tot 100 extra uit de opvallende. Omdat bekend is hoe groot elk deel is, kan uit de antwoorden een foutpercentage met onzekerheid worden berekend. Dat percentage geldt alleen voor waarnemingen met een foto die goed genoeg is om te beoordelen. Je ziet de gemelde naam, dus dat kan je oordeel sturen.'),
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
    'GRIIS, invasieve exoten in Nederland, CC BY 4.0', 'Besluiten Rode Lijsten in de Staatscourant, 2015 tot en met 2026',
    el('span', {}, 'Lettertype ', link('https://github.com/huertatipografica/Alegreya-Sans', 'Alegreya Sans'), ', SIL Open Font License')),
];

const english = (f) => [
  el('h1', {}, 'How this was made, and what is not known'),
  p('Volunteers and automatic approval together make a very large body of data possible. Experts have too little time to look at everything. This site helps to choose where their look adds most.'),
  h2('Approved automatically does not mean approved by AI'),
  p(`The archive of ${f.archive} holds ${num(f.records)} Dutch records. Of these, ${num(f.auto)} (${pct(f.auto / f.records)}) were approved automatically, but only ${num(f.autoPhotos)} of those (${pct(f.autoPhotos / f.auto)}) have a photo. Without a photo, image recognition cannot have been used. The archive does not say which method was applied.`),
  p('Among records with a photo, the automatic share is growing fast. This is the year of the sighting, not of the approval. Experts may still look at recent records.'),
  years(['Year', 'With photo and approved automatically', 'Share']),
  h2('The map'),
  p(`A square is 0.05 by 0.05 degrees, about 3.4 by 5.6 kilometres. The archive gives no finer location. For every species in every square I counted whether an expert approved at least one record. In ${num(f.lone)} of the ${num(f.cells)} combinations none had been.`),
  p(`In ${num(f.found)} of those (${pct(f.found / f.lone)}) another source on GBIF does have the species, in the same square or one next to it. Examples are museum collections, iNaturalist and monitoring schemes. This is support, not proof: one find can be entered in two places, and old finds say little about today.`),
  h2('The list'),
  ul('Only records with a photo that were approved automatically.',
    'Far away: no expert-approved record of the species in the square or the eight around it.',
    'Out of season: no expert-approved record within 21 days of the date, for species with at least 50 dated records.'),
  p('These are simple rules. It has not been tested yet whether they find errors better than chance. Species that are spreading also stand out.'),
  h2('The sample'),
  p('For each group, up to 100 random records were drawn, and up to 100 extra from the unusual ones. Because the size of each part is known, the answers can give an error rate with its uncertainty. That rate only covers records whose photo is good enough to judge. You see the reported name, which can steer your judgement.'),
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
    'GRIIS, invasive species in the Netherlands, CC BY 4.0', 'Red List decrees in the Dutch government gazette, 2015 to 2026',
    el('span', {}, 'Typeface ', link('https://github.com/huertatipografica/Alegreya-Sans', 'Alegreya Sans'), ', SIL Open Font License')),
];

export function init(loaded) { meta = loaded; }
export async function show() { document.getElementById('methode').replaceChildren(...(lang() === 'nl' ? dutch : english)(facts())); }
