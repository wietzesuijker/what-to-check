import { el, load } from './dom.js';
import { isoDate, lang, num, pct, t } from './i18n.js';
import { common, groupName } from './names.js';

let meta, sources, headings = [];
const link = (href, text) => el('a', { href, rel: 'noopener' }, text);
const h2 = (text, id) => el('h2', { tabindex: '-1', ...(id && { id }) }, text);
const p = (...parts) => el('p', {}, ...parts);
const fold = (summary, ...nodes) => el('details', {}, el('summary', {}, summary), nodes);
const ul = (...items) => el('ul', {}, items.map((item) => el('li', {}, item)));
const ARCHIVE = 'https://doi.org/10.15468/5nilie';
const INAT = 'https://doi.org/10.15468/ab3s5x';
const BIOCLIP = 'https://huggingface.co/imageomics/bioclip-2.5-vith14';
const ABOUT = 'https://www.gbif.org/dataset/8a863029-f435-446a-821e-275f4f641165#methodology';

function facts() {
  const sum = (key) => Object.values(meta.groups).reduce((n, g) => n + g[key], 0);
  const { records, auto, photos, auto_photos: autoPhotos } = meta.totals;
  const spread = meta.spread.years.map(([year, , , all, lone]) => [year, all, lone]);
  const at = (year) => { const [, all, lone] = spread.find((row) => row[0] === year); return pct(lone / all); };
  const whole = (year) => { const [, all, lone] = meta.spread.years.find((row) => row[0] === year); return pct(lone / all); };
  const train = meta.training.splits.find(([name]) => name === 'train_id');
  return { spread, at, whole, last: spread.at(-1), checked: [2017, spread.at(-1)[0]].map((year) => { const [, all, lone] = spread.find((row) => row[0] === year); return num(all - lone); }), train, trainYear: meta.training.years.at(-1), records, auto, photos, autoPhotos, cells: sum('cells'), lone: sum('lone'), found: sum('elsewhere'),
    archive: isoDate(meta.archive) };
}

const span = ([, low, high], to) => `${num(low)} ${to} ${num(high)}`;
const once = (n, digits = 1) => n.toLocaleString(lang() === 'nl' ? 'nl-NL' : 'en-GB', { minimumFractionDigits: digits, maximumFractionDigits: digits });
const ratio = ([, , ...values], digits) => { const [value, low, high] = values.map((n) => once(n, digits)); return `${value} (${low}–${high})`; };
// Safari does not let the keyboard scroll a wide table, so a table that does not fit can take the focus.
const fits = new ResizeObserver((entries) => entries.forEach(({ target }) => { const box = target.closest('.scroll'); box.tabIndex = box.scrollWidth > box.clientWidth ? 0 : -1; }));
const scroll = (table) => {
  const box = el('div', { class: 'scroll', role: 'group', 'aria-label': [...table.tHead.rows[0].cells].map((cell) => cell.textContent).join(', ') }, table);
  fits.observe(box);
  fits.observe(table);
  return box;
};
// Share of the renamed records and of the others that each rule would have picked.
const tested = (head, rows) => scroll(el('table', { class: 'tested' },
  el('thead', {}, el('tr', {}, head.map((text) => el('th', { scope: 'col' }, text)))),
  el('tbody', {}, rows.map(([name, result]) => el('tr', {}, el('th', { scope: 'row' }, name), el('td', {}, pct(result[0])), el('td', {}, pct(result[1])), el('td', {}, ratio(result)))))));
const testedRules = (names) => Object.entries(names).map(([rule, name]) => [name, meta.backtest.rules[rule]]);
const ordered = (head) => scroll(el('table', { class: 'tested' },
  el('thead', {}, el('tr', {}, head.map((text) => el('th', { scope: 'col' }, text)))),
  el('tbody', {}, meta.backtest.order_before.first.map(([n, listed, plain, chance]) => el('tr', {}, el('th', { scope: 'row' }, num(n)), el('td', {}, num(listed)), el('td', {}, num(plain)), el('td', {}, once(chance)))))));
const farFinds = (head) => scroll(el('table', { class: 'tested' },
  el('thead', {}, el('tr', {}, head.map((text) => el('th', { scope: 'col' }, text)))),
  el('tbody', {}, Object.entries(meta.caution).map(([year, row]) => el('tr', {}, el('th', { scope: 'row' }, year), el('td', {}, `${num(row.automatic)} ${lang() === 'nl' ? 'van' : 'of'} ${num(row.far)}`), el('td', {}, num(Math.round(row.expected))), el('td', {}, ratio([0, 0, ...row.ratio], 2)))))));
const photoVisits = (head) => scroll(el('table', { class: 'tested' },
  el('thead', {}, el('tr', {}, head.map((text) => el('th', { scope: 'col' }, text)))),
  el('tbody', {}, Object.entries(meta.revisit).map(([year, { photo: [n, share, low, high], plain, same }]) => el('tr', {}, el('th', { scope: 'row' }, year), el('td', {}, num(n)), el('td', {}, `${pct(share)} (${pct(low)}–${pct(high)})`), el('td', {}, pct(plain[1])), el('td', {}, `${pct(same[1])} / ${pct(same[2])}`))))));
const suggested = (head) => scroll(el('table', { class: 'tested narrow' },
  el('thead', {}, el('tr', {}, head.map((text) => el('th', { scope: 'col' }, text)))),
  el('tbody', {}, Object.entries(meta.photo_test.cuts).map(([cut, row]) => el('tr', {}, el('th', { scope: 'row' }, `${cut * 100}%`), el('td', {}, num(row.suggestions)), el('td', {}, `${pct(row.if_flagged[0])} (${pct(row.if_flagged[1])}–${pct(row.if_flagged[2])})`), el('td', {}, pct(row.otherwise[0])))))));
const combined = (head) => scroll(el('table', { class: 'tested narrow' },
  el('thead', {}, el('tr', {}, head.map((text) => el('th', { scope: 'col' }, text)))),
  el('tbody', {}, Object.entries(repeat().effort).map(([share, row]) => el('tr', {}, el('th', { scope: 'row' }, `${share * 100}%`), el('td', {}, pct(row.confidence[0])), el('td', {}, pct(row.combined[0])), el('td', {}, points(row.difference)))))));
const surest = () => Object.values(meta.photo_test.cuts).at(-1);
const repeat = () => meta.photo_test.second;
const points = (values) => ratio([0, 0, ...values.map((share) => share * 100)]);
const sure = () => Object.values(meta.photo_test.cuts)[0];
const newest = () => { const [year, row] = Object.entries(meta.revisit).at(-1); return { year, ...row }; };
const first = () => meta.backtest.order.first[0];
const recent = () => meta.backtest.recent;
// The weighing was not chosen on these renames.
const unseen = () => meta.backtest.order_before.first[0];
const batches = () => meta.backtest.batches;
const together = () => meta.backtest.with_batches;
const later = () => meta.followup;
const vetch = () => meta.followup.approved['Vicia cracca'];
const small = (part, whole) => (part / whole).toLocaleString(lang() === 'nl' ? 'nl-NL' : 'en-GB', { style: 'percent', minimumFractionDigits: 2, maximumFractionDigits: 2 });
const beside = () => meta.backtest.company.rules.beside;
const testedGroups = () => Object.entries(meta.backtest.groups)
  .map(([name, group]) => [`${groupName(name)} (${num(group.corrected)})`, group.rules.listed]).sort((a, b) => b[1][2] - a[1][2]);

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
  const table = (top, rows) => scroll(el('table', { class: 'tested' },
    el('thead', {}, el('tr', {}, top.map((text) => el('th', { scope: 'col' }, text)))),
    el('tbody', {}, rows.map(([first, ...cells]) => el('tr', {}, el('th', { scope: 'row' }, first), cells.map((cell) => el('td', {}, cell)))))));
  return el('details', {}, el('summary', {}, summary),
    table([head, ...when.map(String)], names.map((name) => [groupName(name), ...when.map((year) => pct(share(name, year)))])),
    table(speciesHead, species.map(([latin, dutchName, , all, lone]) => [common([latin, dutchName]), num(all), num(lone)])));
}

function years(head, rows) {
  return scroll(el('table', {},
    el('thead', {}, el('tr', {}, head.map((text) => el('th', { scope: 'col' }, text)))),
    el('tbody', {}, rows.map(([year, all, auto]) => {
      const bar = el('span');
      bar.style.width = `${(100 * auto) / all}%`;
      return el('tr', { title: `${num(auto)} / ${num(all)}` }, el('td', {}, String(year)), el('td', { class: 'bar' }, bar), el('td', {}, pct(auto / all)));
    }))));
}

const dutch = (f) => [
  el('h1', {}, 'Zo is dit gemaakt, en dit is nog onbekend'),
  p('Vrijwilligers en automatische goedkeuring maken samen een schat aan gegevens mogelijk. Kenners kunnen niet alles bekijken. Deze site wijst waarnemingen aan die een extra blik waard zijn. Of dat helpt, meet een proef.'),
  h2('In het kort'),
  ul(el('span', {}, 'Hoe vaak automatische goedkeuring fout is, is niet bekend. Daarvoor is de ', el('a', { href: '#steekproef' }, 'steekproef'), '.'),
    `${pct(f.auto / f.records)} van de Nederlandse waarnemingen in het archief is automatisch goedgekeurd. Van die waarnemingen heeft ${pct(f.autoPhotos / f.auto)} een foto.`,
    `Bij ${pct(f.lone / f.cells)} van de combinaties van soort en kaartvak keurde nog geen kenner een waarneming goed.`,
    `Bij nieuwe combinaties met foto ontbrak een kenner in het eerste jaar bij ${f.at(2017)} in 2017 en bij ${f.at(f.last[0])} in ${f.last[0]}. Sinds 2022 groeit dat niet duidelijk verder.`,
    `Waarnemingen die later een andere naam kregen, vielen ${once(meta.backtest.rules.listed[2])} keer zo vaak op volgens de regels van de lijst als andere waarnemingen. Toch viel ${pct(1 - meta.backtest.rules.listed[0])} van de hernoemde niet op. De lijst mist verwisselingen van gewone soorten op gewone plekken. Naamswijzigingen bij 20 of meer waarnemingen tellen hier niet mee.`,
    `In een toets van deze volgorde op oudere hernoemingen, zonder voorrang voor Rode Lijst en invasieve soorten, waren van de eerste ${num(unseen()[0])} waarnemingen er maar ${num(unseen()[1])} hernoemd, tegen ${once(unseen()[3])} bij willekeurig kiezen. Bijna al die ${num(unseen()[0])} waren door een kenner bekeken. Over waarnemingen die niemand bekeek, zegt de toets dus weinig.`,
    `Een openbaar fotomodel, getoetst op foto’s van iNaturalist, had ${pct(repeat().sure.if_flagged[0])} van de namen op een opvallende plek fout, tegen ${pct(repeat().sure.otherwise[0])} van de andere. Het model was bij al die namen minstens 99% zeker. Bij ongeveer gelijke zekerheid, een achteraf gekozen vergelijking, is een opvallende naam nog ${ratio([0, 0, ...repeat().same_confidence])} keer zo vaak fout. De meeste fouten mist de regel.`),
  fold('Zo lees je een verhouding en een marge',
    p(`Een verhouding vergelijkt twee aandelen. Van de later hernoemde waarnemingen voldeed ${pct(meta.backtest.rules.listed[0])} aan een regel van de lijst, van de andere ${pct(meta.backtest.rules.listed[1])}. Dat is ${ratio(meta.backtest.rules.listed)} keer zo vaak. Bij een verhouding van 1 is er geen verschil.`),
    p('Tussen haakjes staat de marge van 95%. Waarnemingen van één soort lijken op elkaar. Daarom is de berekening vele malen herhaald met telkens een andere trekking uit de soorten, en bij sommige cijfers ook uit de waarnemers. De marge omvat de middelste 95% van die uitkomsten. Ligt bij een verhouding 1 binnen de marge, of bij een verschil 0, dan is er geen duidelijk verschil. De marges van de loting en de steekproef worden anders berekend.'),
    p('De marge gaat alleen over toeval. Een vertekening in de gegevens zit er niet in, zoals kenners die ongewone plekken eerder bekijken.')),
  h2('Automatisch goedgekeurd is niet hetzelfde als door AI goedgekeurd'),
  p(`Het archief van ${f.archive} telt ${num(f.records)} Nederlandse waarnemingen. Daarvan zijn er ${num(f.auto)} (${pct(f.auto / f.records)}) automatisch goedgekeurd. Slechts ${num(f.autoPhotos)} daarvan (${pct(f.autoPhotos / f.auto)}) hebben een foto. Het archief zegt niet per waarneming welke methode is gebruikt.`),
  p('Volgens ', link(ABOUT, 'Observation.org'), ' stellen kenners regels op waarmee gewone soorten zonder foto automatisch worden goedgekeurd. Een waarneming met foto kan automatisch worden goedgekeurd als de beeldherkenning zeker is en de waarneming bij die regels past.'),
  p('Bij waarnemingen met een foto groeit het aandeel met automatische goedkeuring snel. Dit gaat om het jaar van de waarneming, niet van de goedkeuring. Recente waarnemingen kunnen nog door een kenner worden bekeken.'),
  years(['Jaar', 'Met foto en automatisch goedgekeurd', 'Aandeel'], meta.years),
  fold('Welke statussen het archief gebruikt',
    p('Bij elke waarneming staat een van drie statussen: ‘Approved | Automated’, ‘Approved | Expert’ of ‘Approved | Expert | Evidence’. De eerste geldt hier als automatisch, de andere twee als goedgekeurd door een kenner.'),
    p('Het archief toont alleen de status van nu. Keurt een kenner een automatisch goedgekeurde waarneming alsnog goed, dan staat ze in een volgend archief als goedgekeurd door een kenner. Hoeveel waarnemingen eerst automatisch waren, is er dus niet uit af te lezen.')),
  h2('Moeilijke nachtvlinders staan met foto nooit op automatisch goedgekeurd'),
  p(`Sommige nachtvlinders zijn vaak pas onder een microscoop te herkennen. Van ${num(meta.difficulty.species)} van zulke soorten staat geen enkele waarneming met foto op automatisch goedgekeurd. Kenners keurden er ${num(meta.difficulty.expert)} goed. Dat past bij een voorzichtige aanpak, maar het bewijst die niet: de meeste van deze soorten worden ook weinig gemeld. Zonder foto staan er wel ${num(meta.difficulty.no_photo)} op automatisch goedgekeurd.`),
  fold('Zo zijn die soorten gekozen',
    p('Britse vlinderkenners geven elke nachtvlinder een cijfer voor hoe moeilijk de soort te herkennen is. Hier tellen de soorten met een 4: vaak is onderzoek van de geslachtsdelen nodig. De cijfers gelden voor Groot-Brittannië. In Nederland kan een soort makkelijker of moeilijker zijn. Kwetsbare soorten tellen niet mee.'),
    p(`Veel van deze soorten worden weinig gemeld, en ook makkelijke soorten met weinig waarnemingen worden zelden automatisch goedgekeurd. Van evenveel makkelijke soorten met ongeveer even veel waarnemingen hadden er meestal ${span(meta.difficulty.alike, 'tot')} minstens één automatisch goedgekeurde foto. Het verschil met nul is dus klein.`),
    p('Bij andere groepen betekent een hoog cijfer vaak dat een soort in Groot-Brittannië zeldzaam is. Die groepen zijn daarom niet zo vergeleken.')),
  h2('De kaart'),
  p(`Een vak is 0,05 bij 0,05 graad, ongeveer 3,4 bij 5,6 kilometer. Preciezere coördinaten geeft het archief niet voor Nederland. Voor elke soort in elk vak, zonder de kwetsbare soorten, is geteld of minstens één waarneming door een kenner is goedgekeurd. In ${num(f.lone)} van de ${num(f.cells)} combinaties was dat niet zo. Alleen Nederlandse waarnemingen tellen mee. Dicht bij de grens kan een soort dus vlakbij in België of Duitsland bekend zijn, zonder dat je dat hier ziet.`),
  fold('Staat de soort dan wel in een andere bron?',
    p(`In ${num(f.found)} daarvan (${pct(f.found / f.lone)}) staat de soort wel in een andere bron op GBIF, in hetzelfde vak of een vak ernaast. Denk aan museumcollecties, iNaturalist en meetnetten. Dat is steun, geen bewijs: iemand kan dezelfde vondst op twee plekken invoeren, en oude vondsten zeggen weinig over nu. Niet meegeteld: automatische namen van Pl@ntNet, fossielen, levende collecties, een telling die zelf uit Observation.org komt, en locaties met meer dan 5 kilometer onzekerheid.`)),
  fold('Hoe de kaart telt',
    ul('Elke waarneming met plaats en jaar komt in één vak terecht, op de plek die het archief geeft.',
      'Ondersoorten tellen mee bij hun soort. Oude namen gaan naar de naam in het Nederlands Soortenregister.',
      'Eén goedkeuring door een kenner is genoeg, uit welk jaar ook. Dan rust de soort in dat vak niet meer alleen op automatische goedkeuring.',
      'Een andere bron telt mee in hetzelfde vak of een van de acht eromheen.'),
    p('Bronnen op GBIF kunnen een andere naam gebruiken voor dezelfde soort. Kent het Soortenregister die naam, dan volgt de kaart het register. Anders telt hij als dezelfde soort als minstens 20 waarnemingen beide namen dragen, en minstens 95% van de waarnemingen onder die naam bij die ene soort hoort.')),
  h2('Nieuwe vindplaatsen met foto: vaker nog geen kenner dan in 2017'),
  p(`Als een soort voor het eerst in een vak wordt gemeld, met foto, keurde een kenner dan een waarneming uit dat eerste jaar goed? In 2017 bleef dat bij ${f.at(2017)} van de nieuwe combinaties uit. In ${f.last[0]} was dat ${f.at(f.last[0])}: ${num(f.last[2])} van de ${num(f.last[1])}.`),
  years(['Eerste jaar', 'Met foto, zonder kenner in dat jaar', 'Aandeel'], f.spread),
  p(`Het aantal nieuwe combinaties mét goedkeuring door een kenner groeide ook, van ${f.checked[0]} naar ${f.checked[1]}. Het archief bevat alleen goedgekeurde waarnemingen. In 2017 werd bijna geen foto automatisch goedgekeurd, dus een foto die geen kenner goedkeurde ontbreekt dan meestal. Het lage aandeel van toen komt daar voor een groot deel door. De foto en de goedkeuring hoeven niet bij dezelfde waarneming te horen.`),
  fold('Zo is geteld, en het beeld zonder foto',
    p('Alleen goedkeuringen van waarnemingen uit het eerste jaar tellen. Anders lijken oude vakken beter, omdat die meer jaren hadden om een kenner te krijgen. Kenners kunnen recente waarnemingen nog bekijken. Dit laat zien wie er keek, niet of de naam klopt. De groepen lopen sterk uiteen.'),
    p(`Met en zonder foto samen is het beeld anders: het aandeel daalde van ${f.whole(2012)} in 2012 naar ${f.whole(2020)} in 2020 en was ${f.whole(f.last[0])} in ${f.last[0]}.`)),
  newcomers('Groep, alleen met foto', ['Soort, nieuwe vakken sinds 2021', 'Nieuw', 'Nu nog zonder kenner'], 'Toon per groep, en de tien soorten met de meeste nieuwe vakken zonder kenner'),
  h2('Na automatische goedkeuring keurde zelden nog een kenner de waarneming goed'),
  p(`GBIF bewaart bestanden die onderzoekers er opvragen. Die bevatten sinds september 2024 ook de goedkeuring van dat moment. Doorzocht zijn ${num(later().files)} bestanden die in artikelen zijn genoemd, tot en met januari 2026. In ${num(later().with_records)} daarvan staan samen ${num(later().all.records)} Nederlandse waarnemingen met automatische goedkeuring die tot op de soort te volgen zijn. Hun status is 11 tot 27 maanden later opnieuw opgezocht. Zonder vogelwikke kreeg ${small(later().others.expert, later().others.records)} intussen goedkeuring van een kenner: ${num(later().others.expert)} van de ${num(later().others.records)}. Met foto was dat ${small(later().others_photo.expert, later().others_photo.records)}.`),
  p('De onderzoekers kozen de soorten, dus dit is geen steekproef van alle automatische goedkeuringen. Wat een kenner al eerder goedkeurde, telt niet mee. En wie kijkt zonder iets te wijzigen, laat in het archief geen spoor na.'),
  fold('De uitzondering: vogelwikke',
    p('De uitzondering is vogelwikke (', el('i', {}, 'Vicia cracca'), `). Van de ${num(vetch().records)} waarnemingen met foto hebben er ${num(vetch().expert)} nu goedkeuring van een kenner. Bij ${num(vetch().five_days)} daarvan is de laatste wijziging op een van vijf dagen gedaan. Of een kenner elke foto apart bekeek, is niet bekend. Er kregen er ${num(vetch().renamed)} een andere naam, meestal bonte wikke (`, el('i', {}, 'Vicia villosa'), `). Nog eens ${num(vetch().gone)} staan niet meer in het archief, en waarom is niet bekend. Dit gaat over één soort. Het is geen foutpercentage van automatische goedkeuring.`),
    p(`Van de hernoemde vogelwikkes waren er ${num(vetch().tested)} te toetsen. Daarvan voldeden er ${num(vetch().listed)} aan een regel van de lijst op deze site. De lijst vindt ongewone plekken en data. Verwisselt iemand twee gewone soorten die op elkaar lijken en op dezelfde plek groeien, dan kan ze dat missen.`)),
  fold('Hoe de waarnemingen zijn gevolgd',
    ul('Sinds september 2024 staat de goedkeuringsstatus in bestanden die onderzoekers bij GBIF opvragen. De maandelijkse kopieën van GBIF hebben die niet.',
      'Gebruikt zijn bestanden die in artikelen uit 2024 tot en met 2026 staan, met minstens 20 waarnemingen en kleiner dan 5 GB, uit artikelen met hoogstens 12 bestanden.',
      'Van elke waarneming telt het oudste bestand. Alleen wat daarin automatisch was goedgekeurd, is gevolgd.',
      'Het nummer van de waarneming wijst haar aan in het archief van nu. Daar is ze door een kenner goedgekeurd, hernoemd, verdwenen of niet veranderd.'),
    p('Wat een kenner al vóór het eerste bestand goedkeurde, zit er niet in. Het aandeel met een kenner valt daardoor te laag uit.')),
  h2('Ver van bekende plekken staat een foto minder vaak op automatisch goedgekeurd'),
  p('Dit gaat over goedgekeurde waarnemingen met foto op meer dan drie vakken van elke plek waar het archief de soort in eerdere jaren heeft. Ze staan een kwart tot de helft zo vaak op automatisch goedgekeurd als andere vondsten van dezelfde soort in dat jaar. Verwacht is het aantal dat je zou zien als verre vondsten even vaak automatisch goedgekeurd waren als die andere vondsten.'),
  farFinds(['Jaar', 'Automatisch', 'Verwacht', 'Verhouding (95%)']),
  p('Dit is de status van nu. Het archief laat niet zien wat is afgewezen, en ook niet of een kenner een automatische goedkeuring later overnam. Of het systeem zelf anders beslist bij verre vondsten, volgt hier dus niet uit.'),
  fold('Zo zijn verre vondsten geteld',
    p('Het gaat om soorten met minstens 50 eerdere waarnemingen die een kenner goedkeurde, en minstens 10 andere vondsten met foto in dat jaar. Kwetsbare soorten tellen niet mee. In 2025 had ruim een derde van de verre vondsten in hetzelfde jaar al een eerdere waarneming in de buurt. De marge houdt rekening met soorten en waarnemers die veel vondsten leveren. Verschillen tussen de jaren zijn niet aangetoond, en 2026 is nog niet compleet.')),
  h2('Helpt een nieuwe foto?', 'foto'),
  p(`Op veel plekken is een soort alleen bekend van automatische goedkeuringen zonder foto. Daar valt achteraf weinig te bekijken. Wat gebeurt er als zo’n plek een foto krijgt? In ${newest().year} kregen ${num(newest().photo[0])} plekken er een. Bij ${pct(newest().photo[1])} is nu een waarneming uit dat jaar door een kenner goedgekeurd. Bij plekken waar alleen waarnemingen zonder foto bij kwamen is dat ${pct(newest().plain[1])}.`),
  photoVisits(['Jaar', 'Plekken met foto', 'Kenner, met foto (95%)', 'Kenner, zonder foto', 'Zelfde soorten: met / zonder']),
  p(`Bij Rode Lijst en invasieve soorten is het ${pct(newest().listed[1])} (${pct(newest().listed[2])}–${pct(newest().listed[3])}). Bij spinnen is het ${pct(newest().groups.spiders[1])} en bij zweefvliegen ${pct(newest().groups.hoverflies[1])}. Hun foto’s worden vooral automatisch goedgekeurd.`),
  p('Dit laat niet zien dat de foto de oorzaak is. Wie een foto maakt, kan ook een opvallender vondst hebben. Het archief toont geen afgewezen foto’s en geen foto’s die nog wachten, dus de echte kans ligt waarschijnlijk lager. Recente jaren kunnen nog stijgen als kenners later kijken.'),
  fold('Zo zijn nieuwe foto’s geteld',
    p('Een plek is een soort in een vak. Hij telt mee als alle eerdere waarnemingen er automatisch zijn goedgekeurd en geen foto hebben. Daarna tellen alleen waarnemingen uit het genoemde jaar, met de status van nu. De laatste kolom vergelijkt alleen soorten die in dat jaar beide soorten plekken hebben, en weegt elke soort in beide cijfers naar het aantal plekken met foto. Kwetsbare soorten tellen niet mee. De marge houdt rekening met soorten en waarnemers die veel plekken leveren.')),
  h2('Automatische goedkeuring komt terug in trainingsgegevens voor AI'),
  p(link('https://huggingface.co/datasets/yuyan-chen/open-insect', 'Open-Insect'), `, een openbare verzameling om beeldherkenning van nachtvlinders te trainen en te toetsen, gebruikt foto’s van Observation.org. De Nederlandse trainingsfoto’s voor West-Europa zijn opgezocht in het archief. Van de ${num(f.train[1])} teruggevonden foto’s horen er ${num(f.train[2])} (${pct(f.train[2] / f.train[1])}) bij een waarneming die alleen automatisch is goedgekeurd. Bij waarnemingen uit ${f.trainYear[0]} (tot en met augustus) is dat ${pct(f.trainYear[2] / f.trainYear[1])}.`),
  p('Zo kan een model leren van namen die geen kenner per foto heeft bekeken. Of dat modellen slechter maakt, is niet gemeten. Automatisch goedgekeurd betekent niet onjuist, en de status is die van nu, niet van toen de verzameling werd gemaakt. Wie zulke gegevens gebruikt, kan de status in het archief opzoeken en die foto’s apart houden.'),
  fold('Hoe de trainingsfoto’s zijn opgezocht',
    p('De trainingsset geeft van elke foto het internetadres. Daar staat een fotonummer in. Datzelfde nummer staat in het archief bij de waarneming, met de status. De foto’s zelf zijn niet gedownload.'),
    p('Het gaat om de status van nu. Een kenner kan een waarneming hebben goedgekeurd nadat de set werd gemaakt. Toen kan het aandeel met automatische goedkeuring dus hoger zijn geweest.')),
  h2('De lijst'),
  ul('Alleen automatisch goedgekeurde waarnemingen met een foto.',
    'Plaats: geen door een kenner goedgekeurde waarneming van de soort in het vak of de acht vakken eromheen. Dat kan al bij zo’n 7 kilometer zijn, gemeten tussen de middens van de vakken.',
    'Buiten het seizoen: geen door een kenner goedgekeurde waarneming binnen 21 dagen van de datum, bij soorten met minstens 50 gedateerde waarnemingen die een kenner goedkeurde.'),
  p(`Kies je bij Toon voor "Rode Lijst, nog niet door een kenner goedgekeurd", dan zie je ${num(meta.checks.gap)} waarnemingen met foto van soorten op de Rode Lijst, in vakken waar nog geen kenner de soort goedkeurde. Keurt een kenner per soort en vak één foto goed, dan verdwijnt de combinatie bij de volgende versie van het archief uit deze lijst. Dat bevestigt de vondst, niet dat de soort er leeft.`),
  p(`Bij ${num(meta.checks.specimens)} vondsten staat ook een museumexemplaar van Naturalis: dezelfde soort, volgens het museum eerder verzameld in of naast hetzelfde vak. Dat wijst erop dat de soort er toen voorkwam, niet dat de nieuwe waarneming klopt. Het museum kan zich vergissen in plaats of naam, en soms gaat het om een aangeplante plant. Daarom tellen alleen exemplaren mee met een plaatsnaam op het etiket die binnen 10 kilometer van de coördinaten ligt, en niet die uit kwekerijen en tuinen, voor zover dat erbij staat. Zijn er meer, dan zie je het nieuwste. De gegevens komen uit de `, link('https://docs.biodiversitydata.nl/', 'Netherlands Biodiversity API'), ' van Naturalis (CC0). De foto’s laadt je browser rechtstreeks van het museum.'),
  p('Dit zijn eenvoudige regels. Soorten die zich uitbreiden vallen ook op. Bovenaan staan de soorten van de Rode Lijst en de invasieve soorten. Eerst één vak van elke soort, dan een tweede en een derde. Daarna telt de afstand tot het dichtstbijzijnde Nederlandse vak waar een kenner de soort goedkeurde. Die weegt zwaarder als er van de soort meer goedgekeurde waarnemingen zijn: ver van honderden bekende plekken zegt meer dan ver van drie.'),
  fold('Hoe de lijst rekent',
    p('Plaats: de afstand loopt van het midden van het vak naar het midden van het dichtstbijzijnde vak waar een kenner de soort goedkeurde. Een vak is gerekend als 3,41 bij 5,56 kilometer, de maat in het midden van Nederland.'),
    p('Seizoen: de datum wordt vergeleken met alle gedateerde goedkeuringen door kenners van die soort, in alle jaren samen. Het venster loopt door over de jaarwisseling, van eind december naar begin januari.'),
    p('Volgorde: elke vondst krijgt het gewicht afstand × ln(1 + aantal gedateerde goedkeuringen door kenners). Op 20 kilometer geeft dat met 300 goedkeuringen 114, en met 3 goedkeuringen 28. Vondsten die alleen buiten het seizoen vallen, komen na de verre vondsten. Vakken buiten alle provincies, meestal op zee, komen als laatste. Daar gaat het vaak om gewone trekkende soorten. In de toetsen hieronder gold dat nog niet.'),
    p('Meeste waarnemingen per goedkeuring: per soort komt eerst de waarneming die bij goedkeuring de meeste andere van de lijst haalt, in haar vak en de acht eromheen. Die groep gaat eruit en het zoeken begint opnieuw. De grootste groepen staan bovenaan. Waarnemingen buiten het seizoen blijven staan, want goedkeuring vlakbij maakt een datum niet gewoner.')),
  h2('Kwetsbare soorten'),
  p('Van sommige soorten kan een bekende plek de soort schaden. De ', link('https://ndff.nl/natuurdata/open-data/lijst-kwetsbare-soorten/', 'Lijst Kwetsbare Soorten'), ' van de NDFF zegt welke dat zijn. Voor elke soort op die lijst wijst deze site geen losse waarneming aan: niet op de kaart, niet bij Nakijken en niet in de steekproef. De regel geldt het hele jaar, ook als de NDFF alleen nesten of het broedseizoen afschermt.'),
  p('Tot 27 december 2026 telden de meeste van deze soorten op de kaart nog mee per vak. Een vak kon daardoor voor één waarneming staan. Dat was een fout en is hersteld. Tot 28 december stonden elf soorten er nog op onder een nieuwere naam dan de lijst gebruikt. Ook dat is hersteld. De totalen van het archief en de toets hieronder gaan wel over alle soorten, de tellingen per vak niet.'),
  p('Kwetsbaar is ook een categorie van de Rode Lijst. Die zegt hoe bedreigd een soort is, niet of een bekende plek schaadt. Soorten met dat label staan dus wel op deze site, tenzij ze ook op de Lijst Kwetsbare Soorten staan.'),
  fold('Hoe soorten met een nieuwe naam worden herkend',
    p('Het archief gebruikt soms een nieuwere naam dan de Lijst Kwetsbare Soorten. Kopieën van oktober 2022, 2023 en 2025 bevatten dezelfde waarnemingen onder de oude naam. Droeg minstens de helft van de waarnemingen onder een nieuwe naam eerder de naam van een kwetsbare soort, dan geldt de bescherming ook voor de nieuwe naam. Dat geldt niet als het Nederlands Soortenregister beide namen kent, want dan zijn het daar twee soorten. Zes namen die zo niet te koppelen waren, zijn met de hand toegevoegd.'),
    p('De Nederlandse naam en de status op de Rode Lijst gaan pas mee als vrijwel de hele soort is verhuisd: minstens 20 koppelingen in de drie kopieën samen (één waarneming kan in elke kopie meetellen), en minstens 95% in beide richtingen.'),
    p('Een naam die al vóór oktober 2022 veranderde en in geen van de gebruikte lijsten als synoniem staat, kan zo worden gemist.')),
  h2('Vindt de lijst waarnemingen die later een andere naam kregen?'),
  p(`Dat is voor alle groepen getoetst. GBIF bewaart elke maand een kopie van het archief. De namen van oktober 2023 zijn vergeleken met die van nu. ${num(meta.backtest.corrected)} waarnemingen van ${num(meta.backtest.species)} soorten kregen intussen een andere soortnaam. Andere spellingen, nieuwe geslachtsnamen en dezelfde naamswijziging bij 20 of meer waarnemingen telden niet mee.`),
  tested(['Regel', 'Later hernoemd', 'Niet hernoemd', 'Verhouding (95%)'], testedRules({ listed: 'Voldoet aan een regel van de lijst', far_2: 'Plaats', off_season: 'Buiten het seizoen', alone: 'Niet in andere bronnen' })),
  p('Later hernoemde waarnemingen voldeden dus vaker aan de regels. Binnen een soort maakte nog verder weg het verband niet sterker. Ontbreken in andere bronnen is een zwak signaal, daarom telt het niet mee in de volgorde.'),
  p(`Dit heeft grenzen. ${pct(1 - meta.backtest.rules.listed[0])} van de hernoemde waarnemingen voldeed aan geen enkele regel. Naamswijzigingen die bij 20 of meer waarnemingen tegelijk voorkwamen, vindt de lijst niet aantoonbaar vaker: verhouding ${ratio(batches().rules.listed)}. De regels zijn hier ook toegepast op waarnemingen die niet automatisch zijn goedgekeurd. Een kenner kan bij een ongewone plek ook beter kijken, dus een deel van het verschil kan aandacht zijn. Een naam die niet veranderde is geen bewijs dat hij klopt. En dit zegt niet hoe vaak automatische goedkeuring fout is.`),
  fold('Hoe de toets werkt',
    p('Elke waarneming is vergeleken met waarnemingen die in oktober 2023 al in het archief stonden, onder de naam van toen. Die kopie bevat geen goedkeuringsstatus. Daarom telt als bekend wat nu door een kenner is goedgekeurd of intussen is hernoemd. De waarneming zelf en andere van dezelfde soort, plek en dag telden niet mee.'),
    p('Het aandeel bij de andere waarnemingen is gewogen: elke soort telt even zwaar als bij de hernoemde.'),
    p(`Dezelfde wijziging bij 20 of meer waarnemingen is vaak een besluit over een naam, maar soms een echte verwisseling, zoals vogelwikke die bonte wikke werd. Dat zijn ${num(batches().corrected)} waarnemingen van ${num(batches().species)} soorten. Daarvan voldeed ${once(batches().rules.listed[0] * 100)}% aan een regel, tegen ${once(batches().rules.listed[1] * 100)}% van de andere: verhouding ${ratio(batches().rules.listed)}, geen duidelijk verschil. Zulke wijzigingen vindt de lijst dus niet aantoonbaar beter dan toeval. Van alle hernoemde waarnemingen samen voldeed ${pct(together().rules.listed[0])} aan een regel.`),
    p(`Kenners bekijken een ongewone plek misschien eerder. Daarom is de toets ook gedaan met alleen waarnemingen die nu door een kenner zijn goedgekeurd, hernoemd of niet. De verhouding is dan ${ratio(meta.backtest.judged.rules.listed)}. Met alleen waarnemingen met foto is die ${ratio(meta.backtest.photo.rules.listed)}.`)),
  fold('Zet de volgorde latere hernoemingen vooraan?',
    p(`De weging is gekozen op hernoemingen van na oktober 2023. Bij de eerste ${num(first()[0])} waarnemingen vond ze er ${num(first()[1])}, tegen ${num(first()[2])} op afstand alleen. Zo’n keuze kan toeval zijn. Daarom is ze getoetst op andere hernoemingen, die van oktober 2022 tot oktober 2023: ${num(meta.backtest.order_before.corrected)} van ${num(meta.backtest.order_before.records)} waarnemingen met foto, van alle soorten samen. De tabel toont hoeveel daarvan vooraan stonden.`),
    ordered(['Eerste', 'Deze volgorde', 'Alleen afstand', 'Door toeval']),
    p('Vooraan vindt deze volgorde meer dan afstand alleen, en veel meer dan willekeurig kiezen. Verder naar achteren verdwijnt het verschil met afstand. De aantallen zijn klein, en ook vooraan zijn verreweg de meeste waarnemingen niet hernoemd. In deze toets telden Rode Lijst en invasief niet mee.'),
    p(`Deze toets heeft een belangrijke grens. Een andere naam gaat bijna altijd samen met een goedkeuring door een kenner. Neem de kopie van oktober 2023. Van de eerste ${num(first()[0])} waarnemingen in deze volgorde zijn er nu ${num(meta.backtest.order.judged)} door een kenner goedgekeurd. Van de ${num(meta.backtest.order.unjudged[0])} waarnemingen met foto die nu alleen automatisch zijn goedgekeurd, kregen er ${num(meta.backtest.order.unjudged[1])} een andere naam. Hoeveel fouten daar nog in zitten, laat deze toets niet zien. Daar is de steekproef voor.`),
    p(`Geldt dit ook nu veel meer foto’s automatisch worden goedgekeurd? Van oktober 2025 tot december 2026 kregen ${num(recent().corrected)} waarnemingen een andere soortnaam. Die voldeden ${ratio(recent().rules.listed)} keer zo vaak aan een regel van de lijst als andere. Bij de eerste ${num(recent().order.first[0][0])} waarnemingen met foto vond deze volgorde er ${num(recent().order.first[0][1])}, tegen ${num(recent().order.first[0][2])} op afstand alleen. Deze periode overlapt met die waarop de weging is gekozen. Voor de volgorde is dit dus geen onafhankelijke toets.`),
    p(`Je kunt de lijst ook ordenen op de meeste waarnemingen per goedkeuring. Dat dient een ander doel: verspreiding bevestigen. Neem de geïsoleerde vondsten van oktober 2023: verder dan het buurvak, tot vijf vakken ver, was de soort niet gemeld. Van de vondsten die later zijn hernoemd, had ${pct(beside()[0])} een waarneming van een ander bezoek in of naast het vak. Bij de niet hernoemde was dat ${pct(beside()[1])}. Wie fouten zoekt, begint dus beter bij losse vondsten. Maar een groepje is geen bewijs dat de naam klopt.`)),
  fold('Werkt de regel ook in een ander land?',
    p(`De regels zijn gemaakt voor Nederland. Daarom zijn ze ongewijzigd getoetst op waarnemingen uit Duitsland. Na Nederland heeft dat land de meeste waarnemingen in dit archief: ${num(meta.abroad.records)} met een soortnaam. De grens voor slagen lag vooraf vast: de hele marge van de verhouding boven 1,5.`),
    p(`Na oktober 2023 kregen ${num(meta.abroad.past.corrected)} Duitse waarnemingen een andere soortnaam. Daarvan voldeed ${pct(meta.abroad.past.rules.listed[0])} aan een regel, tegen ${pct(meta.abroad.past.rules.listed[1])} van andere waarnemingen van dezelfde soorten. Dezelfde naamswijziging bij 20 of meer waarnemingen telt ook hier niet mee. De verhouding is ${ratio(meta.abroad.past.rules.listed)}, dus de toets is geslaagd. In deze periode is het verband zwakker dan in Nederland. Van oktober 2025 tot december 2026, een deel van dezelfde periode, was de verhouding ${ratio(meta.abroad.recent.rules.listed)}. Dat verschilt niet duidelijk van Nederland.`),
    p(`Met alleen waarnemingen die nu door een kenner zijn goedgekeurd, is de verhouding na oktober 2023 ${ratio(meta.abroad.past.judged.rules.listed, 2)}. De marge begint dan net onder de grens van 1,5. Binnen dezelfde soort en deelstaat blijft er een verband, maar de verhouding zelf ligt daar onder die grens. Een deel van het verschil hangt dus samen met de streek. Het gaat bijna alleen om de plaats. Over het seizoen zegt deze toets niets.`),
    p(`Bij de eerste ${num(meta.abroad.past.order.first[0][0])} Duitse waarnemingen met foto stonden er ${num(meta.abroad.past.order.first[0][1])} die later zijn hernoemd, tegen ${once(meta.abroad.past.order.first[0][3])} door toeval. Op afstand alleen waren dat er ${num(meta.abroad.past.order.first[0][2])}, geen aantoonbaar verschil. Ook hier zijn de meeste van die eerste waarnemingen, ${num(meta.abroad.past.order.judged)}, nu door een kenner goedgekeurd. Over fouten bij automatische goedkeuring zegt dit dus weinig.`)),
  el('details', {}, el('summary', {}, 'Toon per groep, voor beide regels samen'), tested(['Groep (hernoemd)', 'Later hernoemd', 'Niet hernoemd', 'Verhouding (95%)'], testedGroups())),
  h2('Ziet de regel fouten van een fotomodel dat zeker is van zijn zaak?', 'fotomodel'),
  p(`Dit is een toets op foto’s van iNaturalist, niet op Observation.org en niet op het model dat daar goedkeurt. Een openbaar fotomodel, `, link(BIOCLIP, 'BioCLIP 2.5'), `, gaf ${num(meta.photo_test.photos)} Nederlandse foto’s een soortnaam. De foto’s zijn van na het model, dus het kan er niet van hebben geleerd. Daarna is bepaald of die soort volgens de regels voor plaats en seizoen opvallend was. Een naam is fout als hij verschilt van die op iNaturalist.`),
  p(`Van de namen waar het model minstens 99% zeker van was, was ${pct(surest().if_flagged[0])} fout als een regel ze opvallend vond, tegen ${pct(surest().otherwise[0])} bij de rest. In een tweede steekproef, die ook in het kort bovenaan staat, was dat ${pct(repeat().sure.if_flagged[0])} en ${pct(repeat().sure.otherwise[0])}. Verreweg de meeste opvallende namen waren dus goed. Maar de plaats zegt iets wat de zekerheid van het model niet zegt. Over het seizoen zegt deze toets niets: bij de namen in de eerste tabel was dat nooit de enige reden.`),
  suggested(['Zekerheid vanaf', 'Namen', 'Opvallend, fout (95%)', 'Overige']),
  p(`Je kunt ook evenveel foto’s nakijken waar het model het minst zeker van was. Geen van beide is duidelijk beter. Vanaf 90% zekerheid vond de regel ${pct(sure().rule_finds[0])} van de ${num(sure().wrong)} fouten en deze twijfel ${pct(sure().doubt_finds[0])}. Vanaf 99% was dat ${pct(surest().rule_finds[0])} en ${pct(surest().doubt_finds[0])} van ${num(surest().wrong)} fouten. Het waren wel vooral andere fouten: maar ${num(sure().both)} en ${num(surest().both)} vonden ze allebei.`),
  p(`Werkt het samen beter? Dat is getoetst op ${num(repeat().photos)} nieuwe foto’s, met vooraf vastgelegde regels. Stel dat kenners 5% van de foto’s bekijken. Beginnen ze bij de namen waar het model het minst zeker van is, dan zien ze ${pct(repeat().effort['0.05'].confidence[0])} van alle fouten. Telt ook de afstand tot bekende vakken mee, dan is dat ${pct(repeat().effort['0.05'].combined[0])}. De winst is dus klein: met zekerheid alleen vind je evenveel fouten als je ${pct(repeat().matching)} van de foto’s bekijkt. De winst wordt kleiner als kenners meer nakijken, en bij 20% is ze niet meer duidelijk.`),
  combined(['Nagekeken', 'Op zekerheid', 'Met afstand erbij', 'Verschil in punten (95%)']),
  p(`De regel mist de meeste fouten: dan hebben kenners de soort van de foute naam wel eerder in de buurt goedgekeurd. De namen op iNaturalist komen van de gebruikers daar. Ook zij letten op de plaats, en dat kan het verschil groter maken.`),
  fold('Zo is het fotomodel getoetst',
    p(`Het zijn willekeurige foto’s van maart tot half december 2026 met de kwaliteit ‘research grade’, van ${num(meta.photo_test.species)} soorten. Over andere foto’s zegt de toets niets. De plek was op 1 km of beter bekend, of had geen opgegeven nauwkeurigheid (${pct(meta.photo_test.unplaced)}). Het model koos uit alle soortnamen in het Nederlandse archief en had het bij ${pct(meta.photo_test.right)} goed. Dat is iets te gunstig: foto’s met een naam die niet in dat archief staat (${pct(meta.photo_test.unnamed)}) deden niet mee. De regels gebruikten alleen wat kenners op Observation.org tot en met 2025 hadden goedgekeurd.`),
    p(`Vooraf lag één toets vast, op de helft van de foto’s en vanaf ${pct(meta.photo_test.least)} zekerheid. In tien groepen van ongeveer gelijke zekerheid moest een opvallende naam samen meer dan twee keer zo vaak fout zijn, ook aan de onderkant van de marge. Dat werd ${ratio([0, 0, ...meta.photo_test.preset])}. Die groepen zijn grof. Met vijftig groepen is het ${ratio([0, 0, ...meta.photo_test.finer])}, en dan ligt de onderkant onder de twee. Bij alle namen vanaf 90% zekerheid is het met vijftig groepen ${ratio([0, 0, ...meta.photo_test.finer_sure])}. Soms kent het model een nieuwere naam niet, en dan telt een goede naam als fout. Zonder de ${num(meta.photo_test.misnamed)} soorten met minstens drie foto’s die het minstens de helft van de keren mis had, is de verhouding in de vaste toets ${ratio([0, 0, ...meta.photo_test.without_misnamed])}. De eerste tabel en alle andere vergelijkingen op deze foto’s zijn daarna gekozen. Zeldzaamheid verklaart een deel, maar niet alles. Vanaf 90% zekerheid, binnen groepen soorten die ook in ongeveer evenveel vakken bekend zijn, is de verhouding ${ratio([0, 0, ...meta.photo_test.same_rarity])}. De marge houdt rekening met soorten die veel foto’s leveren, niet met waarnemers.`),
    p(`Omdat veel achteraf is gekozen, is een tweede steekproef getrokken uit de overige foto’s van dezelfde maanden. Vooraf lagen twee eisen vast. Bij 5% nakijkwerk moest de volgorde met afstand minstens 2 punten meer fouten vinden, met een marge boven nul. Het werden ${points(repeat().effort['0.05'].difference)} punten. En vanaf 99% zekerheid moest een opvallende naam meer dan vijf keer zo vaak fout zijn, ook aan de onderkant van de marge. Het werd ${ratio([0, 0, ...repeat().ratio])}: ${pct(repeat().sure.if_flagged[0])} tegen ${pct(repeat().sure.otherwise[0])}. Een groot deel daarvan komt doordat het model ook minder zeker was van opvallende namen. Binnen vijftig groepen van ongeveer gelijke zekerheid is de verhouding ${ratio([0, 0, ...repeat().same_confidence])}. Met daarbij alleen ongeveer even zeldzame soorten is ze ${ratio([0, 0, ...repeat().same_rarity])}. Die twee vergelijkingen zijn achteraf gekozen.`),
    p(`De regel vond in deze steekproef ${num(repeat().sure.flagged)} opvallende namen vanaf 99% zekerheid, met ${num(Math.round(repeat().sure.rule_finds[0] * repeat().sure.wrong))} fouten. Bij evenveel van de minst zekere namen vanaf 99% zijn dat er ${num(Math.round(repeat().sure.doubt_finds[0] * repeat().sure.wrong))}. Hoe zwaar de afstand telt, is ingesteld op de eerste steekproef. De twee steekproeven staan niet helemaal los van elkaar: bij ${pct(repeat().repeated)} van de nieuwe foto’s zat dezelfde soort, van dezelfde dag en ongeveer dezelfde vierkante kilometer, al in de eerste. Zonder die foto’s is de winst bij 5% nakijkwerk ${points(repeat().without_repeated)} punten.`)),
  h2('Helpt deze lijst? Een loting moet het uitwijzen', 'loting'),
  p(`Kenners bekijken ongewone waarnemingen ook zonder deze site. Daarom besloot het lot welke vondsten hier staan. Van de ${num(meta.checks.held[1])} gewone vondsten in de lijst worden er ${num(meta.checks.held[0])} achtergehouden. Een vondst is hier een soort in een vak. Later wordt vergeleken welk deel is afgehandeld: goedgekeurd door een kenner, of uit het archief verdwenen. Is dat aandeel bij de getoonde vondsten duidelijk groter (het hele interval van 95% ligt boven nul), dan is de lijst de waarschijnlijkste verklaring.`),
  p('Soorten op de Rode Lijst, invasieve soorten en waarnemingen in de steekproef doen niet mee aan de loting. Daarvan is door de proef niets weggelaten. De achtergehouden vondsten blijven gewoon te vinden op Waarneming.nl. Op de kaart telt hun vak ook mee, maar zonder link naar de waarneming.'),
  fold('De afspraken vooraf',
    p('De proef begint met het archief van 22 december 2026. Tot in de avond van 27 december stonden alle vondsten nog op de site. Het eerste archief dat Observation.org zelf publiceert met een bestandsdatum in 2028 beslist. Is dat er op 1 juli 2028 niet, dan blijft de proef onbeslist. Dat geldt ook als een waarneming uit de proef daarin een andere status heeft dan ‘Approved | Automated’ of een die begint met ‘Approved | Expert’. Een vondst is afgehandeld als een kenner minstens één van de waarnemingen van 22 december goedkeurde, of als er minstens één uit het archief is verdwenen. Alleen waarnemingen die toen opvielen tellen mee, niet andere van dezelfde soort in dat vak. Verdwenen telt mee omdat een afgekeurde waarneming uit het archief gaat. Een waarnemer kan er ook zelf een verwijderen. Dat gebeurt in beide delen. Het aandeel met alleen goedkeuring komt er apart bij te staan. Eerdere uitkomsten zijn een tussenstand.'),
    p('Gebruikt bijna niemand de lijst, dan is er geen verschil te zien. Een klein verschil kan de proef ook missen. Wordt zonder de lijst 0,6% afgehandeld, dan moet het met de lijst ongeveer 2% zijn voor een kans van 80% dat de proef het ziet. Die 0,6% is een ruwe schatting uit de waarnemingen met foto in de bestanden die onderzoekers opvroegen, zonder vogelwikke. Dat is geen steekproef, en het gaat om losse waarnemingen over verschillende perioden, niet om opvallende vondsten over een jaar. Kenners kunnen ook aandacht verschuiven van de ene vondst naar de andere. En wie een getoonde vondst opent, kan zo ook een achtergehouden vondst vlakbij vinden. Dan lijkt het verschil kleiner. De proef bewijst dus niet dat er in totaal meer wordt bekeken. Ze zegt ook niet of een naam klopte. De loting volgt uit de soortnaam en het vak, en staat in ', link('https://github.com/wietzesuijker/what-to-check/blob/main/src/what_to_check/trial.py', 'de code'), '.')),
  fold('Zo werkt de loting',
    p('Een vondst is een soort in een vak. De computer maakt van de soortnaam en het vak een getal met een vaste rekenregel (SHA-256). Is dat getal deelbaar door vijf, dan wordt de vondst achtergehouden. Dat gebeurt dus bij ongeveer één op de vijf. Niemand kiest zelf, en iedereen kan de loting narekenen.')),
  h2('De steekproef'),
  p(`Voor ${Object.keys(meta.audit).length} groepen met genoeg opvallende waarnemingen zijn 100 willekeurige automatisch goedgekeurde waarnemingen met foto getrokken, en tot 100 extra uit de opvallende. Omdat bekend is hoe groot elk deel is, kan uit de antwoorden een foutpercentage met onzekerheid worden berekend. Dat percentage geldt alleen voor waarnemingen in dit archief met een foto die goed genoeg is om te beoordelen. Wat al is afgekeurd zit er niet in, en kwetsbare soorten ook niet. Je ziet de gemelde naam, dus dat kan je oordeel sturen. Alleen antwoorden van validators en van mensen die zeggen dat ze de groep goed kennen, tellen mee voor het percentage. Dat is niet te controleren.`),
  p('Zolang kenners de steekproef niet hebben gedaan, staat hier geen foutpercentage.'),
  p('Het helpt het meest als één groep helemaal af is. Stel dat alles in een groep te beoordelen is en niets fout blijkt. Dan loopt de marge van 95% voor het foutpercentage nog tot ongeveer 3,7%. Na één ronde van 20 is die marge veel breder.'),
  fold('Zo wordt het foutpercentage berekend',
    ul('De willekeurige en de extra waarnemingen staan door elkaar. Je ziet niet welke welke zijn.',
      'Beoordelen meer mensen dezelfde waarneming, dan telt ze alleen als allen die een oordeel gaven het eens zijn. Anders blijft ze onbeslist.',
      'Elk deel van de groep, opvallend en niet opvallend, krijgt een eigen foutpercentage. Bij het optellen weegt een deel zo zwaar als het aantal waarnemingen dat naar schatting te beoordelen is.',
      'Elk deel krijgt een marge van 95% die ook bij weinig fouten klopt (Wilson). Die twee worden samengevoegd tot één marge (MOVER).'),
    p('Zonder de weging zouden de extra opvallende waarnemingen het percentage vertekenen.')),
  h2('Wat je moet weten'),
  ul('"Approved | Expert" en "Approved | Expert | Evidence" gelden hier als beoordeling door een mens, "Approved | Automated" als automatisch. Dit is nog niet bevestigd door Observation.org.',
    'Het archief bevat alleen goedgekeurde waarnemingen. Afgekeurde en openstaande waarnemingen ontbreken.',
    'De Rode Lijst voor vogels gaat over broedvogels. Een wintergast kan dus een status tonen die er niet bij past.',
    'Voor paddenstoelen en groepen met alleen een Rode Lijst uit 2004 toont deze site geen status. Geen label betekent dus niet: niet bedreigd.',
    'Namen kunnen tussen bronnen verschillen. Daardoor kan steun uit een andere bron worden gemist.'),
  h2('Privacy en foto’s'),
  p('Deze site noemt en vergelijkt geen waarnemers of kenners. De foto’s komen rechtstreeks van observation.org, en die van museumexemplaren van Naturalis (medialib.naturalis.nl). Ze laden zodra ze bijna in beeld zijn. Die sites zien dan je internetadres. De site zelf staat bij GitHub, dat ook je internetadres ziet. Je antwoorden en taalkeuze blijven in je browser.'),
  h2('Bronnen'),
  ul(el('span', {}, link(ARCHIVE, 'Observation.org, Nature data from around the World'), `, archief van ${f.archive}, CC BY-NC 4.0`),
    el('span', {}, link('https://registry.opendata.aws/gbif/', 'GBIF, maandelijkse kopie op Amazon'), ', 1 december 2026, en 1 oktober 2022, 2023 en 2025'),
    el('span', {}, link('https://github.com/wietzesuijker/what-to-check/blob/main/src/what_to_check/downloads.txt', `${later().files} bestanden die onderzoekers bij GBIF opvroegen`), ', september 2024 tot en met januari 2026'),
    el('span', {}, link('https://github.com/BiologicalRecordsCentre/record-cleaner-rules', 'Record Cleaner'), ', cijfers van de National Moth Recording Scheme, 20 januari 2026'),
    el('span', {}, link('https://www.nederlandsesoorten.nl/', 'Nederlands Soortenregister'), ', Naturalis, CC BY 4.0'),
    el('span', {}, link(INAT, 'iNaturalist, Research-grade Observations'), ', foto’s en namen van maart tot half december 2026, via GBIF'),
    el('span', {}, link('https://lks.ndff.nl/versions/1.2.0/', 'NDFF, Lijst Kwetsbare Soorten'), ', versie 1.2.0'),
    el('span', {}, link('https://www.geonames.org/', 'GeoNames'), ', plaatsnamen, CC BY 4.0'),
    'GRIIS, invasieve exoten in Nederland, CC BY 4.0', 'Besluiten Rode Lijsten in de Staatscourant, 2015 tot en met 2026',
    el('span', {}, 'Lettertype ', link('https://github.com/huertatipografica/Alegreya-Sans', 'Alegreya Sans'), ', SIL Open Font License')),
  credits((n) => `De ${n} andere bronnen op GBIF die als steun zijn geteld`),
];

const english = (f) => [
  el('h1', {}, 'How this was made, and what is not known'),
  p('Volunteers and automatic approval together make a very large body of data possible. Experts cannot look at everything. This site points out records that are worth another look. A trial measures whether that helps.'),
  h2('In short'),
  ul(el('span', {}, 'How often automatic approval is wrong is not known. That is what the ', el('a', { href: '#steekproef' }, 'sample'), ' is for.'),
    `${pct(f.auto / f.records)} of the Dutch records in the archive were approved automatically. Of those, ${pct(f.autoPhotos / f.auto)} have a photo.`,
    `For ${pct(f.lone / f.cells)} of the combinations of species and map square, no expert has approved a record yet.`,
    `Among new combinations with a photo, ${f.at(2017)} had no expert in their first year in 2017, and ${f.at(f.last[0])} in ${f.last[0]}. Since 2022 there is no clear further growth.`,
    `Records that were given another name later met a rule of the list ${once(meta.backtest.rules.listed[2])} times as often as others. Still, ${pct(1 - meta.backtest.rules.listed[0])} of the renamed ones met none. The list misses mix-ups of common species in common places. Name changes shared by 20 or more records are not counted here.`,
    `In a test of this order on older renames, without Red List and invasive species first, only ${num(unseen()[1])} of the first ${num(unseen()[0])} records had been renamed, against ${once(unseen()[3])} when choosing at random. An expert had looked at nearly all of those ${num(unseen()[0])}. So the test says little about records nobody looked at.`,
    `A public photo model, tested on photos from iNaturalist, was mistaken in ${pct(repeat().sure.if_flagged[0])} of its names at an unusual place, against ${pct(repeat().sure.otherwise[0])} of the others. The model was at least 99% sure of all those names. At about equal confidence, a comparison chosen afterwards, an unusual name is still a mistake ${ratio([0, 0, ...repeat().same_confidence])} times as often. The rule misses most mistakes.`),
  fold('How to read a ratio and a margin',
    p(`A ratio compares two shares. Of the records renamed later, ${pct(meta.backtest.rules.listed[0])} met a rule of the list, of the others ${pct(meta.backtest.rules.listed[1])}. That is ${ratio(meta.backtest.rules.listed)} times as often. A ratio of 1 means no difference.`),
    p('The margin of 95% stands in brackets. Records of one species are alike. So the calculation was repeated many times, each time with another draw from the species, and for some figures from the observers too. The margin holds the middle 95% of those results. If 1 lies within the margin of a ratio, or 0 within that of a difference, there is no clear difference. The margins of the draw and the sample are calculated in another way.'),
    p('The margin covers chance only. It does not cover a bias in the data, such as experts who look at unusual places sooner.')),
  h2('Approved automatically does not mean approved by AI'),
  p(`The archive of ${f.archive} holds ${num(f.records)} Dutch records. Of these, ${num(f.auto)} (${pct(f.auto / f.records)}) were approved automatically, but only ${num(f.autoPhotos)} of those (${pct(f.autoPhotos / f.auto)}) have a photo. The archive does not say per record which method was used.`),
  p('According to ', link(ABOUT, 'Observation.org'), ', experts set rules by which common species without a photo are approved automatically. A record with a photo can be approved automatically when image recognition is certain and the record fits those rules.'),
  p('Among records with a photo, the automatic share is growing fast. This is the year of the sighting, not of the approval. Experts may still look at recent records.'),
  years(['Year', 'With photo and approved automatically', 'Share'], meta.years),
  fold('Which statuses the archive uses',
    p('Each record has one of three statuses: ‘Approved | Automated’, ‘Approved | Expert’ or ‘Approved | Expert | Evidence’. The first counts here as automatic, the other two as approved by an expert.'),
    p('The archive shows only the status of today. If an expert later approves a record that was approved automatically, the next archive lists it as approved by an expert. So it cannot tell how many records were automatic at first.')),
  h2('Difficult moths with a photo are never marked as approved automatically'),
  p(`Some moths can often only be told apart under a microscope. Of ${num(meta.difficulty.species)} such species, not one record with a photo is marked as approved automatically. Experts approved ${num(meta.difficulty.expert)} of their records. That fits a cautious approach but does not prove one, as most of these species are also seldom reported. Without a photo, ${num(meta.difficulty.no_photo)} are marked as approved automatically.`),
  fold('How these species were chosen',
    p('British moth experts grade how hard each moth is to identify. This counts the species with a 4, which often need their genitalia examined. The grades hold for Great Britain. A species can be easier or harder in the Netherlands. Vulnerable species are left out.'),
    p(`Many of these species are seldom reported, and easy species with few records are rarely approved automatically either. Among as many easy species with about as many records, usually ${span(meta.difficulty.alike, 'to')} had at least one photo approved automatically. So the difference from zero is small.`),
    p('In other groups a high grade often means that a species is rare in Great Britain. Those groups were therefore not compared this way.')),
  h2('The map'),
  p(`A square is 0.05 by 0.05 degrees, about 3.4 by 5.6 kilometres. The archive gives no finer coordinates for the Netherlands. For every species in every square, vulnerable species left out, the map counts whether an expert approved at least one record. In ${num(f.lone)} of the ${num(f.cells)} combinations none had been. Only Dutch records count. Close to the border a species can therefore be known nearby in Belgium or Germany without showing here.`),
  fold('Does another source have the species?',
    p(`In ${num(f.found)} of those (${pct(f.found / f.lone)}) another source on GBIF does have the species, in the same square or one next to it. Examples are museum collections, iNaturalist and monitoring schemes. This is support, not proof: one find can be entered in two places, and old finds say little about today. Not counted: automatic names from Pl@ntNet, fossils, living collections, a count that itself comes from Observation.org, and locations with more than 5 kilometres of uncertainty.`)),
  fold('How the map counts',
    ul('Each record with a place and a year falls in one square, at the spot the archive gives.',
      'Subspecies count with their species. Old names go to the name in the Dutch Species Register.',
      'One approval by an expert is enough, from any year. The species in that square then no longer rests on automatic approval alone.',
      'Another source counts in the same square or one of the eight around it.'),
    p('Sources on GBIF may use another name for the same species. If the Species Register knows that name, the map follows the register. Otherwise it counts as the same species if at least 20 records carry both names, and at least 95% of the records under that name belong to that one species.')),
  h2('New places with a photo: more often no expert yet than in 2017'),
  p(`When a species is first reported in a square, with a photo, did an expert approve a record from that first year? In 2017 none did for ${f.at(2017)} of the new combinations. In ${f.last[0]} it was ${f.at(f.last[0])}: ${num(f.last[2])} of ${num(f.last[1])}.`),
  years(['First year', 'With photo, no expert that year', 'Share'], f.spread),
  p(`The number of new combinations with an expert’s approval grew too, from ${f.checked[0]} to ${f.checked[1]}. The archive holds approved records only. In 2017 almost no photo was approved automatically, so a photo no expert approved is mostly missing. That explains much of the low share then. The photo and the approval need not belong to the same record.`),
  fold('How this was counted, and the picture without photos',
    p('Only approvals of records from the first year count. Otherwise old squares look better, because they had more years to get an expert. Experts may still look at recent records. This shows who looked, not whether the name is right. The groups differ widely.'),
    p(`With and without a photo taken together, the picture differs: the share fell from ${f.whole(2012)} in 2012 to ${f.whole(2020)} in 2020 and was ${f.whole(f.last[0])} in ${f.last[0]}.`)),
  newcomers('Group, with photo only', ['Species, new squares since 2021', 'New', 'Still no expert'], 'Show per group, and the ten species with most new squares without an expert'),
  h2('In these files, automatic approval was rarely followed by an expert’s'),
  p(`GBIF keeps the files that researchers request. Since September 2024 these also hold the approval at that moment. The search covered ${num(later().files)} files named in papers, up to January 2026. In ${num(later().with_records)} of them there are ${num(later().all.records)} Dutch records with automatic approval whose species can be traced. Their status was looked up again 11 to 27 months later. Without tufted vetch, ${small(later().others.expert, later().others.records)} have since been approved by an expert: ${num(later().others.expert)} of ${num(later().others.records)}. With a photo it was ${small(later().others_photo.expert, later().others_photo.records)}.`),
  p('The researchers chose the species, so this is no sample of all automatic approvals. What an expert had already approved before does not count. And someone who looks without changing anything leaves no trace in the archive.'),
  fold('The exception: tufted vetch',
    p('The exception is tufted vetch (', el('i', {}, 'Vicia cracca'), `). Of the ${num(vetch().records)} records with a photo, ${num(vetch().expert)} are now approved by an expert. For ${num(vetch().five_days)} of those, the latest change was made on one of five days. Whether an expert looked at each photo separately is not known. ${num(vetch().renamed)} were given another name, mostly fodder vetch (`, el('i', {}, 'Vicia villosa'), `). Another ${num(vetch().gone)} are no longer in the archive, and why is not known. This is about one species. It is not an error rate of automatic approval.`),
    p(`Of the renamed vetches, ${num(vetch().tested)} could be tested. Of those, ${num(vetch().listed)} met a rule of the list on this site. The list finds unusual places and dates. If someone mixes up two common species that look alike and grow in the same place, it can miss that.`)),
  fold('How the records were followed',
    ul('Since September 2024, files that researchers request from GBIF hold the approval status. GBIF’s monthly copies do not.',
      'The files used are named in papers from 2024 to 2026, hold at least 20 records and are smaller than 5 GB, from papers with at most 12 files.',
      'For each record the oldest file counts. Only what was approved automatically in it was followed.',
      'The number of the record points to it in the archive of today. There it is approved by an expert, renamed, gone or unchanged.'),
    p('What an expert approved before the first file is not in it. That makes the share with an expert too low.')),
  h2('Far from known places, a photo is less often marked as approved automatically'),
  p('This is about approved records with a photo more than three squares from every place where the archive has the species in earlier years. They are marked as approved automatically a quarter to a half as often as other finds of the same species in that year. Expected is the number you would see if far finds had been approved automatically as often as those other finds.'),
  farFinds(['Year', 'Automatic', 'Expected', 'Ratio (95%)']),
  p('This is the status of today. The archive does not show what was refused, nor whether an expert later took over an automatic approval. So this does not show that the system itself decides differently on far finds.'),
  fold('How far finds were counted',
    p('This covers species with at least 50 earlier records that an expert approved, and at least 10 other finds with a photo in that year. Vulnerable species are left out. In 2025, more than a third of the far finds had an earlier record nearby in the same year. The margin allows for species and observers that supply many finds. Differences between the years are not established, and 2026 is not complete yet.')),
  h2('Does a new photo help?', 'foto'),
  p(`In many places a species is known only from automatic approvals without a photo. There is little to look at afterwards. What happens when such a place gets a photo? In ${newest().year}, ${num(newest().photo[0])} places got one. In ${pct(newest().photo[1])} of them an expert has now approved a record from that year. Where only records without a photo were added, it is ${pct(newest().plain[1])}.`),
  photoVisits(['Year', 'Places with a photo', 'Expert, with photo (95%)', 'Expert, without photo', 'Same species: with / without']),
  p(`For Red List and invasive species it is ${pct(newest().listed[1])} (${pct(newest().listed[2])}–${pct(newest().listed[3])}). For spiders it is ${pct(newest().groups.spiders[1])} and for hoverflies ${pct(newest().groups.hoverflies[1])}. Their photos are mostly approved automatically.`),
  p('This does not show that the photo is the cause. Whoever takes a photo may also have a more striking find. The archive shows no refused photos and none that still wait, so the real chance is probably lower. Recent years can still rise when experts look later.'),
  fold('How new photos were counted',
    p('A place is a species in a square. It counts when all earlier records there were approved automatically and have no photo. Then only records from the year named count, with the status of today. The last column compares only species that have both kinds of places in that year, and in both figures a species counts by its number of places with a photo. Vulnerable species are left out. The margin allows for species and observers that supply many places.')),
  h2('Automatic approval returns in training data for AI'),
  p(link('https://huggingface.co/datasets/yuyan-chen/open-insect', 'Open-Insect'), `, a public collection for training and testing image recognition of moths, uses photos from Observation.org. The Dutch training photos for Western Europe were looked up in the archive. Of the ${num(f.train[1])} photos found there, ${num(f.train[2])} (${pct(f.train[2] / f.train[1])}) belong to a record that was only approved automatically. For records from ${f.trainYear[0]} (up to August) it is ${pct(f.trainYear[2] / f.trainYear[1])}.`),
  p('In this way a model can learn from names that no expert checked photo by photo. Whether that makes models worse has not been measured. Approved automatically does not mean incorrect, and the status is that of today, not of when the collection was made. Anyone using such data can look up the status in the archive and keep those photos apart.'),
  fold('How the training photos were looked up',
    p('The training set gives the web address of each photo. It contains a photo number. The archive has the same number with the record and its status. The photos themselves were not downloaded.'),
    p('This is the status of today. An expert may have approved a record after the set was made. So at that time the share with automatic approval may have been higher.')),
  h2('The list'),
  ul('Only records with a photo that were approved automatically.',
    'Place: no expert-approved record of the species in the square or the eight around it. That can be as near as about 7 kilometres, measured between the centres of the squares.',
    'Out of season: no expert-approved record within 21 days of the date, for species with at least 50 dated records approved by an expert.'),
  p(`If you choose "Red List, not yet approved by an expert" under Show, you see ${num(meta.checks.gap)} records with a photo of Red List species, in squares where no expert has approved the species yet. Once an expert approves one photo per species and square, the combination leaves this list with the next version of the archive. That confirms the find, not that the species lives there.`),
  p(`${num(meta.checks.specimens)} finds also show a museum specimen from Naturalis: the same species, collected earlier in or next to the same square according to the museum. It suggests that the species occurred there then, not that the new record is right. The museum can be mistaken about place or name, and some plants were planted. So a specimen only counts if its label names a place within 10 kilometres of the coordinates, and not if the label or the notes say it came from a nursery or garden. If there are several, you see the latest. The data come from the `, link('https://docs.biodiversitydata.nl/', 'Netherlands Biodiversity API'), ' of Naturalis (CC0). Your browser loads the photos directly from the museum.'),
  p('These are simple rules. Species that are spreading also stand out. Red List and invasive species come first: one square of each species, then a second and a third. Then the distance to the nearest Dutch square where an expert approved the species counts. It weighs more if the species has more approved records: far from hundreds of known places says more than far from three.'),
  fold('How the list calculates',
    p('Place: the distance runs from the centre of the square to the centre of the nearest square where an expert approved the species. A square is taken as 3.41 by 5.56 kilometres, its size in the middle of the Netherlands.'),
    p('Season: the date is compared with all dated approvals by experts of that species, all years together. The window runs on past New Year, from late December into early January.'),
    p('Order: each find gets the weight distance × ln(1 + number of dated approvals by experts). At 20 kilometres that gives 114 with 300 approvals, and 28 with 3 approvals. Finds that are only out of season come after the far finds. Squares outside all provinces, mostly at sea, come last. Those are often common migrating species. The tests below did not have that rule yet.'),
    p('Most records per approval: within each species, the first record is the one whose approval takes most others off the list, in its square and the eight around it. That group is set aside and the search starts again. The largest groups come first. Records out of season stay, because approval nearby does not make a date less unusual.')),
  h2('Vulnerable species'),
  p('For some species a known location can do harm. The ', link('https://ndff.nl/natuurdata/open-data/lijst-kwetsbare-soorten/', 'list of vulnerable species'), ' of the NDFF, the Dutch national database of flora and fauna, says which. For every species on it, this site points to no single record: not on the map, not under the list and not in the sample. The rule holds all year, even where the NDFF shields only nests or the breeding season.'),
  p('Until 27 December 2026 most of these species still counted on the map, per square. A square could then stand for a single record. That was a mistake and has been corrected. Until 28 December eleven species were still there under a newer name than the list uses. That too has been corrected. The totals of the archive and the test below do cover all species, the counts per square do not.'),
  p('Vulnerable is also a category of the Red List. That says how threatened a species is, not whether a known location does harm. Species with that label are therefore on this site, unless they are on the list of vulnerable species too.'),
  fold('How species with a new name are recognised',
    p('The archive sometimes uses a newer name than the list of vulnerable species. Copies from October 2022, 2023 and 2025 hold the same records under the older name. If at least half of the records under a new name once carried the name of a vulnerable species, the protection also covers the new name. This does not apply if the Dutch Species Register knows both names, because it then treats them as two species. Six names that could not be linked this way were added by hand.'),
    p('The Dutch name and the Red List status pass on only if nearly the whole species has moved: at least 20 links in the three copies together (one record can count in each copy), and at least 95% in both directions.'),
    p('A name that changed before October 2022 and is a synonym in none of the lists used can be missed this way.')),
  h2('Does the list find records that later got another name?'),
  p(`This was tested for all groups. GBIF keeps a monthly copy of the archive. The names of October 2023 were compared with those of today. ${num(meta.backtest.corrected)} records of ${num(meta.backtest.species)} species have since been given another species name. Other spellings, new genus names and the same name change on 20 or more records were left out.`),
  tested(['Rule', 'Renamed later', 'Not renamed', 'Ratio (95%)'], testedRules({ listed: 'Meets a rule of the list', far_2: 'Place', off_season: 'Out of season', alone: 'Not in other sources' })),
  p('Records that were renamed later met the rules more often. Within a species, being even further away did not make the link stronger. Being absent from other sources is a weak signal, so it does not affect the order.'),
  p(`This has limits. ${pct(1 - meta.backtest.rules.listed[0])} of the renamed records met no rule at all. The list does not demonstrably find name changes shared by 20 or more records more often: ratio ${ratio(batches().rules.listed)}. The rules were also applied here to records that were not approved automatically. An expert may also look harder at an unusual place, so part of the difference can be attention. A name that did not change is no proof that it is right. Nor does this say how often automatic approval is wrong.`),
  fold('How the test works',
    p('Each record was compared with records that were already in the archive in October 2023, under the name they had then. That copy holds no approval status. So a record counts as known if an expert has approved it by now or if it has been renamed since. The record itself, and others of the same species, place and day, did not count.'),
    p('The share for the other records is weighted: each species counts as much as it does among the renamed ones.'),
    p(`The same change on 20 or more records is often a decision about a name, but sometimes a real mix-up, such as tufted vetch that became fodder vetch. Those are ${num(batches().corrected)} records of ${num(batches().species)} species. Of these, ${once(batches().rules.listed[0] * 100)}% met a rule, against ${once(batches().rules.listed[1] * 100)}% of the others: ratio ${ratio(batches().rules.listed)}, no clear difference. So the list does not demonstrably find such changes better than chance. Of all renamed records together, ${pct(together().rules.listed[0])} met a rule.`),
    p(`Experts may look sooner at an unusual place. So the test was also run with only records that an expert has approved by now, renamed or not. The ratio is then ${ratio(meta.backtest.judged.rules.listed)}. With only records that have a photo it is ${ratio(meta.backtest.photo.rules.listed)}.`)),
  fold('Does the order put later renames first?',
    p(`The weighing was chosen on renames made after October 2023. Among the first ${num(first()[0])} records it found ${num(first()[1])}, against ${num(first()[2])} by distance alone. Such a choice can be luck. So it was tested on other renames, those made between October 2022 and October 2023: ${num(meta.backtest.order_before.corrected)} of ${num(meta.backtest.order_before.records)} records with a photo, all species together. The table shows how many of those came first.`),
    ordered(['First', 'This order', 'Distance only', 'By chance']),
    p('At the front, this order finds more than distance alone, and far more than picking at random. Further down, the gain over distance disappears. The numbers are small, and even at the front by far most records were not renamed. Red List and invasive status played no part in this test.'),
    p(`This test has an important limit. A new name nearly always comes with an expert's approval. Take the copy of October 2023. Of the first ${num(first()[0])} records in this order, ${num(meta.backtest.order.judged)} are now approved by an expert. Of the ${num(meta.backtest.order.unjudged[0])} records with a photo that now have only automatic approval, ${num(meta.backtest.order.unjudged[1])} were given another name. This test cannot show how many mistakes are left among those. The sample is there for that.`),
    p(`Does this still hold now that many more photos are approved automatically? Between October 2025 and December 2026, ${num(recent().corrected)} records were given another species name. They met a rule of the list ${ratio(recent().rules.listed)} times as often as others. Among the first ${num(recent().order.first[0][0])} records with a photo this order found ${num(recent().order.first[0][1])}, against ${num(recent().order.first[0][2])} by distance alone. This period overlaps with the one the weighing was chosen on. For the order it is therefore not an independent test.`),
    p(`You can also order the list by most records per approval. That serves another aim: confirming where species occur. Take the isolated finds of October 2023: beyond the neighbouring squares, up to five squares away, the species was not reported. Of the finds renamed later, ${pct(beside()[0])} had a record from another visit in or next to the square. For those not renamed it was ${pct(beside()[1])}. So to look for mistakes, start with lone finds. But a cluster is no proof that the name is right.`)),
  fold('Does the rule work in another country?',
    p(`The rules were made for the Netherlands. So they were tested unchanged on records from Germany. After the Netherlands, that country has the most records in this archive: ${num(meta.abroad.records)} with a species name. The pass mark was set beforehand: the whole margin of the ratio above 1.5.`),
    p(`After October 2023, ${num(meta.abroad.past.corrected)} German records were given another species name. Of these, ${pct(meta.abroad.past.rules.listed[0])} met a rule, against ${pct(meta.abroad.past.rules.listed[1])} of other records of the same species. Here too, the same name change on 20 or more records is left out. The ratio is ${ratio(meta.abroad.past.rules.listed)}, so the test was passed. In this period the link is weaker than in the Netherlands. From October 2025 to December 2026, part of the same period, the ratio was ${ratio(meta.abroad.recent.rules.listed)}. That is not clearly different from the Netherlands.`),
    p(`With only records that an expert has approved by now, the ratio after October 2023 is ${ratio(meta.abroad.past.judged.rules.listed, 2)}. The margin then starts just below the pass mark of 1.5. Within the same species and federal state a link remains, but the ratio itself is below that mark. So part of the difference goes with the region. It is almost entirely about place. This test says nothing about the season.`),
    p(`Among the first ${num(meta.abroad.past.order.first[0][0])} German records with a photo, ${num(meta.abroad.past.order.first[0][1])} were renamed later, against ${once(meta.abroad.past.order.first[0][3])} by chance. By distance alone it was ${num(meta.abroad.past.order.first[0][2])}, not a demonstrable difference. Here too, most of those first records, ${num(meta.abroad.past.order.judged)}, are now approved by an expert. So this says little about mistakes in automatic approval.`)),
  el('details', {}, el('summary', {}, 'Show per group, for both rules together'), tested(['Group (renamed)', 'Renamed later', 'Not renamed', 'Ratio (95%)'], testedGroups())),
  h2('Does the rule see mistakes of a photo model that is sure of itself?', 'fotomodel'),
  p(`This is a test on photos from iNaturalist, not on Observation.org and not on the model that approves there. A public photo model, `, link(BIOCLIP, 'BioCLIP 2.5'), `, gave ${num(meta.photo_test.photos)} Dutch photos a species name. The photos were taken after the model came out, so it cannot have learned from them. Then the rules for place and season decided whether that species was unusual there. A name is a mistake if it differs from the one on iNaturalist.`),
  p(`Of the names the model was at least 99% sure of, ${pct(surest().if_flagged[0])} were mistakes when a rule found them unusual, against ${pct(surest().otherwise[0])} of the rest. In a second sample, the one in the summary at the top, that was ${pct(repeat().sure.if_flagged[0])} and ${pct(repeat().sure.otherwise[0])}. So by far most unusual names were right. But the place tells something that the confidence of the model does not. This test says nothing about the season: for the names in the first table it was never the only reason.`),
  suggested(['Confidence from', 'Names', 'Unusual, mistakes (95%)', 'Others']),
  p(`You can also check the same number of photos that the model was least sure of. Neither is clearly better. From 90% confidence, the rule found ${pct(sure().rule_finds[0])} of the ${num(sure().wrong)} mistakes and this doubt ${pct(sure().doubt_finds[0])}. From 99% that was ${pct(surest().rule_finds[0])} and ${pct(surest().doubt_finds[0])} of ${num(surest().wrong)} mistakes. But they were mostly different mistakes: only ${num(sure().both)} and ${num(surest().both)} were found by both.`),
  p(`Do they work better together? That was tested on ${num(repeat().photos)} new photos, with rules fixed beforehand. Suppose experts look at 5% of the photos. If they start with the names the model is least sure of, they see ${pct(repeat().effort['0.05'].confidence[0])} of all mistakes. If the distance to known squares counts too, that is ${pct(repeat().effort['0.05'].combined[0])}. So the gain is small: with confidence alone, checking ${pct(repeat().matching)} of the photos finds as many mistakes. The gain shrinks as experts check more, and at 20% it is no longer clear.`),
  combined(['Checked', 'By confidence', 'With distance', 'Difference in points (95%)']),
  p(`The rule misses most mistakes: in those, experts had approved the species of the wrong name nearby before. The names on iNaturalist come from the users there. They look at the place too, and that can make the difference larger.`),
  fold('How the photo model was tested',
    p(`These are random photos from March to mid-December 2026 of ‘research grade’ quality, of ${num(meta.photo_test.species)} species. The test says nothing about other photos. The location was known to 1 km or better, or had no stated accuracy (${pct(meta.photo_test.unplaced)}). The model chose from all species names in the Dutch archive and was right for ${pct(meta.photo_test.right)}. That is slightly flattering: photos with a name that is not in that archive (${pct(meta.photo_test.unnamed)}) were left out. The rules used only what experts on Observation.org had approved up to 2025.`),
    p(`One test was fixed beforehand, on half of the photos and from ${pct(meta.photo_test.least)} confidence. Within ten groups of about equal confidence, taken together, an unusual name had to be a mistake more than twice as often, also at the lower end of the margin. The result was ${ratio([0, 0, ...meta.photo_test.preset])}. Those groups are coarse. With fifty groups it is ${ratio([0, 0, ...meta.photo_test.finer])}, and then the lower end is below two. For all names from 90% confidence it is ${ratio([0, 0, ...meta.photo_test.finer_sure])} with fifty groups. Sometimes the model does not know a newer name, and then a right name counts as a mistake. Without the ${num(meta.photo_test.misnamed)} species with at least three photos that it got wrong at least half of the time, the ratio in the fixed test is ${ratio([0, 0, ...meta.photo_test.without_misnamed])}. The first table and all other comparisons on these photos were chosen afterwards. Rarity explains part of it, but not all. From 90% confidence, within groups of species that are also known from about as many squares, the ratio is ${ratio([0, 0, ...meta.photo_test.same_rarity])}. The margin allows for species that supply many photos, not for observers.`),
    p(`Because much of this was chosen afterwards, a second sample was drawn from the remaining photos of the same months. Two requirements were fixed beforehand. With 5% checked, the order with distance had to find at least 2 points more of the mistakes, with a margin above zero. It was ${points(repeat().effort['0.05'].difference)} points. And from 99% confidence, an unusual name had to be a mistake more than five times as often, also at the lower end of the margin. It was ${ratio([0, 0, ...repeat().ratio])}: ${pct(repeat().sure.if_flagged[0])} against ${pct(repeat().sure.otherwise[0])}. Much of that is because the model was also less sure of unusual names. Within fifty groups of about equal confidence, the ratio is ${ratio([0, 0, ...repeat().same_confidence])}. With only about equally rare species as well, it is ${ratio([0, 0, ...repeat().same_rarity])}. Those two comparisons were chosen afterwards.`),
    p(`In this sample the rule found ${num(repeat().sure.flagged)} unusual names from 99% confidence, with ${num(Math.round(repeat().sure.rule_finds[0] * repeat().sure.wrong))} mistakes. The same number of the least certain names from 99% holds ${num(Math.round(repeat().sure.doubt_finds[0] * repeat().sure.wrong))}. The weight of the distance was set on the first sample. The two samples are not fully separate: for ${pct(repeat().repeated)} of the new photos, the same species on the same day in about the same square kilometre was already in the first. Without those photos, the gain with 5% checked is ${points(repeat().without_repeated)} points.`)),
  h2('Does this list help? A random draw will tell', 'loting'),
  p(`Experts look at unusual records without this site too. So chance decided which finds appear here. Of the ${num(meta.checks.held[1])} ordinary finds on the list, ${num(meta.checks.held[0])} are held back. A find here is a species in a square. Later the two parts are compared on the share of finds that has been settled: approved by an expert, or gone from the archive. If that share is clearly larger among the finds shown (the whole 95% interval is above zero), the list is the most likely explanation.`),
  p('Red List species, invasive species and records in the sample take no part in the draw. The trial leaves none of those out. The finds held back can still be found on Waarneming.nl. Their squares also count on the map, but without a link to the record.'),
  fold('What was agreed beforehand',
    p('The trial starts with the archive of 22 December 2026. Until the evening of 27 December all finds were still on the site. The first archive that Observation.org itself publishes with a file date in 2028 decides. If there is none by 1 July 2028, the trial ends undecided. The same goes if a record of the trial has a status there other than ‘Approved | Automated’ or one starting with ‘Approved | Expert’. A find is settled if an expert approved at least one of its records of 22 December, or if at least one has gone from the archive. Only records that stood out then count, not others of the same species in that square. Gone counts because a rejected record leaves the archive. An observer can also delete one. That happens in both parts. The share with approval alone will be given next to it. Any earlier look is an interim result.'),
    p('If hardly anyone uses the list, there will be no difference to see. The trial can also miss a small difference. If 0.6% is settled without the list, it takes about 2% with the list for an 80% chance that the trial sees it. That 0.6% is a rough estimate from the records with a photo in the files that researchers requested, without tufted vetch. Those are no random sample, and they are single records over different periods, not unusual finds over a year. Experts may also shift attention from one find to another. And whoever opens a find shown here may come across a held-back one nearby. The difference then looks smaller. So the trial does not prove that more gets looked at in total. Nor does it say whether a name was right. The draw follows from the species name and the square, and is in ', link('https://github.com/wietzesuijker/what-to-check/blob/main/src/what_to_check/trial.py', 'the code'), '.')),
  fold('How the draw works',
    p('A find is a species in a square. The computer turns the name of the species and the square into a number by a fixed rule (SHA-256). If that number can be divided by five, the find is held back. That happens to about one in five. Nobody chooses, and anyone can repeat the draw.')),
  h2('The sample'),
  p(`For ${Object.keys(meta.audit).length} groups with enough unusual records, 100 random automatically approved records with a photo were drawn, and up to 100 extra from the unusual ones. Because the size of each part is known, the answers can give an error rate with its uncertainty. That rate only covers records in this archive whose photo is good enough to judge. Records already rejected are not in it, nor are vulnerable species. You see the reported name, which can steer your judgement. Only answers from validators and from people who say they know the group well count towards the rate. That cannot be checked.`),
  p('Until experts have done the sample, no error rate is shown here.'),
  p('It helps most if one group is done completely. Suppose everything in a group can be judged and nothing turns out wrong. Then the 95% margin of the error rate still runs up to about 3.7%. After one round of 20 that margin is much wider.'),
  fold('How the error rate is calculated',
    ul('The random and the extra records are mixed. You do not see which is which.',
      'If several people judge the same record, it only counts if all who gave a verdict agree. Otherwise it stays undecided.',
      'Each part of the group, unusual and not unusual, gets its own error rate. When they are added up, a part weighs as much as the number of its records that can be judged, by estimate.',
      'Each part gets a 95% margin that also holds when mistakes are few (Wilson). The two are combined into one margin (MOVER).'),
    p('Without the weighing, the extra unusual records would distort the rate.')),
  h2('Good to know'),
  ul('This site reads "Approved | Expert" and "Approved | Expert | Evidence" as judged by a person, and "Approved | Automated" as automatic. Observation.org has not confirmed this yet.',
    'The archive holds approved records only. Rejected and open records are missing.',
    'The Red List for birds covers breeding birds, so a winter visitor can show a status that does not fit.',
    'For fungi, and for groups whose only Red List dates from 2004, this site shows no status. No label therefore does not mean: not threatened.',
    'Names can differ between sources, so support from another source can be missed.'),
  h2('Privacy and photos'),
  p('This site does not name or compare observers or experts. The photos come directly from observation.org, and those of museum specimens from Naturalis (medialib.naturalis.nl). They load when they are almost in view. Those sites then see your internet address. The site itself is hosted by GitHub, which sees your internet address too. Your answers and language stay in your browser.'),
  h2('Sources'),
  ul(el('span', {}, link(ARCHIVE, 'Observation.org, Nature data from around the World'), `, archive of ${f.archive}, CC BY-NC 4.0`),
    el('span', {}, link('https://registry.opendata.aws/gbif/', 'GBIF monthly copy on Amazon'), ', 1 December 2026, and 1 October 2022, 2023 and 2025'),
    el('span', {}, link('https://github.com/wietzesuijker/what-to-check/blob/main/src/what_to_check/downloads.txt', `${later().files} files that researchers requested from GBIF`), ', September 2024 up to January 2026'),
    el('span', {}, link('https://github.com/BiologicalRecordsCentre/record-cleaner-rules', 'Record Cleaner'), ', grades of the National Moth Recording Scheme, 20 January 2026'),
    el('span', {}, link('https://www.nederlandsesoorten.nl/', 'Dutch Species Register'), ', Naturalis, CC BY 4.0'),
    el('span', {}, link(INAT, 'iNaturalist, Research-grade Observations'), ', photos and names from March to mid-December 2026, through GBIF'),
    el('span', {}, link('https://lks.ndff.nl/versions/1.2.0/', 'NDFF, Lijst Kwetsbare Soorten'), ', version 1.2.0'),
    el('span', {}, link('https://www.geonames.org/', 'GeoNames'), ', place names, CC BY 4.0'),
    'GRIIS, invasive species in the Netherlands, CC BY 4.0', 'Red List decrees in the Dutch government gazette, 2015 to 2026',
    el('span', {}, 'Typeface ', link('https://github.com/huertatipografica/Alegreya-Sans', 'Alegreya Sans'), ', SIL Open Font License')),
  credits((n) => `The ${n} other sources on GBIF that were counted as support`),
];

// Marks the section being read in the contents.
function mark() {
  const at = headings.findLastIndex((heading) => heading.getBoundingClientRect().top < innerHeight / 3);
  document.querySelectorAll('.contents button').forEach((button, i) => {
    if (i === at) button.setAttribute('aria-current', 'true'); else button.removeAttribute('aria-current');
  });
}

export function init(loaded) { meta = loaded; addEventListener('scroll', mark, { passive: true }); }
export async function show() {
  sources = await load('sources');
  const text = document.querySelector('#view-methode .text');
  const open = text ? [...text.querySelectorAll('details')].map((fold) => fold.open) : [];
  const [title, ...parts] = (lang() === 'nl' ? dutch : english)(facts());
  const contents = el('nav', { class: 'contents', 'aria-label': t('contents') }, el('details', { open: matchMedia('(min-width: 52.01rem)').matches }, el('summary', {}, t('contents')), el('ol', {}, parts.filter((part) => part.tagName === 'H2')
    .map((part) => el('li', {}, el('button', { type: 'button', class: 'quiet', onclick: () => { part.scrollIntoView(); part.focus({ preventScroll: true }); } }, part.textContent))))));
  headings = parts.filter((part) => part.tagName === 'H2');
  document.getElementById('view-methode').replaceChildren(title, contents, el('div', { class: 'text' }, parts));
  // Another language keeps the folds that the reader opened.
  document.querySelectorAll('#view-methode .text details').forEach((fold, i) => { fold.open = Boolean(open[i]); });
}
