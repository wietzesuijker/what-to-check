import { el } from './dom.js';
import { lang, num, pct } from './i18n.js';
import { once } from './tables.js';

const REPO = 'https://github.com/wietzesuijker/what-to-check';
const a = (href, text) => el('a', { href }, text);
const p = (...parts) => el('p', {}, ...parts);
const h2 = (text) => el('h2', { tabindex: '-1' }, text);
const list = (...rows) => el('ul', {}, rows.map(([lead, ...rest]) => el('li', {}, el('strong', {}, lead), ' ', ...rest)));

const dutch = ({ records, share, ratio, top }) => [
  el('h1', {}, 'Zo werkt deze site, en dit is nog onbekend'),
  p(`Op Waarneming.nl delen vrijwilligers de planten en dieren die ze zien. Samen maakten ze een schat aan gegevens. Het openbare archief telt ${records} miljoen goedgekeurde Nederlandse waarnemingen. Daarvan is ${share} automatisch goedgekeurd, zonder dat een kenner keek. Deze site helpt kenners kiezen welke ze het eerst bekijken.`),
  h2('Een voorbeeld'),
  p('Stel, iemand fotografeert een zweefvlieg en de waarneming wordt automatisch goedgekeurd. De dichtstbijzijnde plek waar een kenner die soort heeft bevestigd, ligt 10 kilometer verderop.'),
  p('Misschien is het een andere zweefvlieg die er sprekend op lijkt. Misschien had daar nog niemand gekeken en is het een mooie vondst. Een kenner ziet dat vaak aan de foto. De lijst bestaat uit zulke foto’s, van een ongewone plek of uit een ongewone tijd van het jaar. Een tweede lijst toont soorten van de Rode Lijst op plekken waar nog geen kenner ze heeft bevestigd.'),
  h2('De hoofdpunten'),
  list(['Op de lijst staan betekent niet fout.', 'Het betekent dat nakijken de moeite waard is.'],
    ['Hoeveel automatische goedkeuringen fout zijn, is niet bekend.', 'Er is geen gepubliceerd cijfer gevonden. De ', a('#steekproef', 'steekproef'), ' is er om het te meten.'],
    ['De lijst mist de meeste bekende verwisselingen.', `Waarnemingen die later een andere soortnaam kregen, voldeden ${ratio} keer zo vaak aan een regel van de lijst als andere van dezelfde soort. Maar bij soorten waarvan meer dan ${top.from} van de fotowaarnemingen automatisch is goedgekeurd, voldeden maar ${top.seen} van de ${top.renames} hernoemde waarnemingen.`],
    ['Sommige vondsten ontbreken met opzet.', 'Soorten waarvan de vindplaats geheim blijft om ze te beschermen, staan er niet op. Ook zijn andere vondsten door loting van de lijst gehouden. Zo is in 2028 te meten of vondsten op de lijst vaker worden nagekeken.'],
    ['Voor wie met de gegevens werkt', 'is er een ', a(`${REPO}#using-these-records-from-gbif`, 'tabel per soort'), ', te gebruiken bij bestanden van GBIF. Alle ', a(REPO, 'code'), ' staat op GitHub.']),
];

const english = ({ records, share, ratio, top }) => [
  el('h1', {}, 'How this site works, and what is not known'),
  p(`On Waarneming.nl, volunteers share the plants and animals they see. Together they built a wealth of data. The public archive holds ${records} million approved Dutch records. Of these, ${share} were approved automatically, without an expert. This site helps experts choose which of those to look at first.`),
  h2('An example'),
  p('Imagine someone photographs a hoverfly, and the record is approved automatically. The nearest place where an expert has confirmed that species is 10 kilometres away.'),
  p('Perhaps it is another hoverfly that looks the same. Perhaps nobody had looked there before, and it is a good find. An expert can often tell from the photo. The list holds photos like this one, from an unusual place or an unusual time of year. A second list shows Red List species in places where no expert has confirmed them yet.'),
  h2('The main points'),
  list(['Listed does not mean wrong.', 'It means worth checking.'],
    ['How many automatic approvals are wrong is not known.', 'No published figure was found. The ', a('#steekproef', 'sample'), ' is there to measure it.'],
    ['The list misses most known mix-ups.', `Records that later got another species name had met a rule of the list ${ratio} times as often as others of the same species. But where more than ${top.from} of a species’ photo records are approved automatically, only ${top.seen} of the ${top.renames} renamed records had.`],
    ['Some finds are missing on purpose.', 'Species whose locations are kept secret to protect them are left out. Other finds were kept off the list at random, to measure in 2028 whether finds on the list get checked more often.'],
    ['For people who work with the data', 'there is a ', a(`${REPO}#using-these-records-from-gbif`, 'table per species'), ' to use with files from GBIF. All ', a(REPO, 'code'), ' is on GitHub.']),
];

export function about(meta) {
  const { records, auto } = meta.totals, { from, seen, renames } = meta.swaps.bands.at(-1);
  return (lang() === 'nl' ? dutch : english)({ records: num(Math.round(records / 1e6)), share: pct(auto / records),
    ratio: once(meta.backtest.rules.listed[2]), top: { from: `${num(from * 100)}%`, seen: num(seen), renames: num(renames) } });
}
