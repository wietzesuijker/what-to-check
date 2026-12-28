import { el } from './dom.js';
import { lang, num } from './i18n.js';
import { fold, of, small, table } from './tables.js';

const RED_LIST = 'https://assets.vlinderstichting.nl/docs/6e8186e5-9be6-49a0-aad4-5a091da66f0e.pdf';
const p = (...parts) => el('p', {}, ...parts);
const link = (text) => el('a', { href: RED_LIST, rel: 'noopener' }, text);

export function rarity({ rarity: { windows, squares } }) {
  const nl = lang() === 'nl';
  const at = (first, last) => windows.find((w) => w.first === first && w.last === last);
  const { last } = windows[0];
  const ten = windows[0], recent = at(last - 2, last - 2);
  const name = (w) => (w.first === w.last ? `${w.first}` : `${w.first}–${w.last}`);
  const rows = (list, ...more) => list.map((w) => [name(w), num(w.species), num(w.fall), small(w.fall, w.species), ...more.map((of) => of(w))]);
  const chance = (w) => small(w.chance, w.species);
  const several = windows.filter((w) => w.first < w.last), single = windows.filter((w) => w.first === w.last);
  const heading = (text) => el('h2', { tabindex: '-1', id: 'zeldzaam' }, text);
  return nl ? [
    heading('Lijkt een soort zeldzamer zonder automatische goedkeuring? Met tien jaar aan waarnemingen bijna nooit'),
    p(`Hoe zeldzaam een soort is, wordt vaak afgelezen aan het deel van de kaartvakken met een waarneming. Zonder automatische goedkeuringen zakken met tien jaar aan waarnemingen ${of(ten.fall, ten.species)} soorten een klasse (${small(ten.fall, ten.species)}). Met alleen de waarnemingen van ${recent.first} zijn het er ${of(recent.fall, recent.species)} (${small(recent.fall, recent.species)}). Met één jaar maakt het dus uit of automatische goedkeuringen meetellen. Met minder waarnemingen per vak valt een vak sneller weg.`),
    table(['Jaren', 'Soorten die kunnen zakken', 'Zakt een klasse', 'Aandeel'], rows(several.concat(recent))),
    p('Een soort die zakt, heeft vakken waar geen kenner een waarneming goedkeurde. Dat zegt niet dat de namen daar fout zijn. Ook een kenner kan zich vergissen.'),
    fold('Zo is geteld, en de cijfers per jaar',
      p(`Geteld zijn soorten uit het Nederlands Soortenregister, zonder exoten en soorten van de Lijst Kwetsbare Soorten, op ${num(squares)} vakken op het land van ongeveer 3,4 bij 5,6 km. Dat zijn niet de officiële atlasblokken. De klassen zijn minder dan 1%, minder dan 5%, minder dan 12,5% en meer van de vakken. Bij planten, mossen en gewervelde dieren ligt de laatste grens op 25%. De grenzen komen uit het `, link('Rode Lijst-rapport over libellen van 2024'), '. Voor paddenstoelen en korstmossen noemt dat rapport geen grens. Hier is gekozen voor 12,5%. Een soort in de laagste klasse kan niet zakken en telt niet mee. ', `In ${recent.first} verdwijnen er zo ${num(recent.gone)} helemaal. De meeste soorten die in dat jaar zakken, zijn planten en nachtvlinders.`),
      p('“Bij toeval” is het aandeel als evenveel goedkeuringen per soort willekeurig over de waarnemingen waren verdeeld. Het echte aandeel is lager. Kenners bereiken dus meer vakken dan bij toeval, en het zakken komt door het kleinere aantal waarnemingen.'),
      table(['Jaar', 'Soorten die kunnen zakken', 'Zakt een klasse', 'Aandeel', 'Bij toeval'], rows(single, chance)),
      p(`Over ${last - 1} en ${last} kunnen nog goedkeuringen volgen. Daarom staat hierboven ${recent.first} als voorbeeld van één jaar. Een echte Rode Lijst gebruikt meer bronnen, voortplanting en de verandering sinds 1950. Dat een eerdere telling met tien jaar aan waarnemingen weinig verschil gaf, was vooraf al bekend. De grenzen voor de zinnen hierboven lagen vast voordat de andere perioden werden geteld.`)),
  ] : [
    heading('Does a species look rarer without automatic approval? Over ten years, almost never'),
    p(`How rare a species is, is often read from the share of map squares with a record. Without automatic approvals, ${of(ten.fall, ten.species)} species fall a class over ten years (${small(ten.fall, ten.species)}). With the records of ${recent.first} alone it is ${of(recent.fall, recent.species)} (${small(recent.fall, recent.species)}). So with a single year it matters whether automatic approvals count. With fewer records per square, a square is lost more easily.`),
    table(['Years', 'Species that can fall', 'Fall a class', 'Share'], rows(several.concat(recent))),
    p('A species that falls has squares where no expert approved a record. That does not mean the names there are wrong. An expert can be mistaken too.'),
    fold('How this was counted, and the figures per year',
      p(`Counted are species in the Dutch Species Register, without exotic and vulnerable species, on ${num(squares)} squares on land of about 3.4 by 5.6 km. These are not the official atlas squares. The classes are under 1%, under 5%, under 12.5% and above. For plants, mosses and vertebrates the last limit is 25%. The limits come from the `, link('2024 Red List report on dragonflies'), '. That report gives no limit for fungi and lichens. Here 12.5% was chosen. A species in the lowest class cannot fall and is left out. ', `In ${recent.first}, ${num(recent.gone)} of those disappear altogether. Most species that fall in that year are plants and moths.`),
      p('“By chance” is the share if the same number of approvals per species had been spread at random over its records. The real share is lower. So experts reach more squares than chance would, and the falls come from the smaller number of records.'),
      table(['Year', 'Species that can fall', 'Fall a class', 'Share', 'By chance'], rows(single, chance)),
      p(`Approvals can still follow for ${last - 1} and ${last}. That is why ${recent.first} is the example of a single year above. A real Red List uses more sources, breeding and the change since 1950. An earlier count over ten years had already shown little difference. The limits for the sentences above were set before the other periods were counted.`)),
  ];
}
