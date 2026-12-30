import { el } from './dom.js';
import { lang } from './i18n.js';
import { fold, table } from './tables.js';

// Every test whose requirement was written down before it ran: question, requirement, outcome.
const dutch = {
  passed: [
    ['Komen verwisselingen door een fotomodel vaker voor op een opvallende plek of datum?', 'Ondergrens boven 2 keer', '2,5 keer (2,2–2,9)'],
    ['Vindt een fotomodel met afstand erbij meer fouten?', '2 punten meer bij 5% nakijken, ondergrens boven 0', '3,1 punten (0,8–5,4)'],
    ['Is een opvallende naam ook vanaf 99% zekerheid vaker fout?', 'Ondergrens boven 5 keer', '11,4 keer (7,1–17,6)'],
    ['Herkent een nieuwer fotomodel namen die met een lijkende soort zijn verwisseld?', '40% daarvan, ondergrens boven 25%', '96%. Die toets was te makkelijk, want deze foto’s hadden nog geen ander model misleid'],
    ['Wijst een nieuwer fotomodel aan wat je het eerst nakijkt?', '35% van de fouten bij 1% nakijken, ondergrens boven 25%', '39,3% (27,0–53,8)'],
    ['Vinden bewerkte kopieën meer fouten als afstand en aantal waarnemingen meetellen?', '28% van de fouten bij 1% nakijken, en winst boven 0', '31,3%, 16,0 punten winst'],
    ['Werkt de regel van de lijst ook in Duitsland?', 'Ondergrens boven 1,5 keer', '1,99 keer (1,73–2,28)'],
    ['Zet de volgorde van de lijst daar latere naamswijzigingen vooraan?', '10 keer zoveel als bij toeval in de eerste 1.000', '17 tegen 0,9'],
    ['Zegt het seizoen meer dan de afstand?', 'In twee andere perioden een hogere verhouding', '9,4 tegen 2,6 en 6,9 tegen 2,5'],
    ['Lijken soorten zeldzamer zonder automatische goedkeuring, als maar één jaar telt?', 'In 2024 en in 2026 10% van de soorten een klasse lager, en 3 keer het aandeel bij tien jaar', '12,8% en 22,3%, tegen 0,9% bij tien jaar'],
    ['Verdwijnt dat verschil als tien jaar telt?', 'Minder dan 2% van de soorten', '0,9%. Dat 77 soorten een klasse zakken, was al bekend toen de eis werd opgeschreven'],
    ['Liggen er museumexemplaren van soorten op de lijst uit dezelfde omgeving?', '200 vondsten met zo’n exemplaar, waarvan 100 met een exemplaar van Naturalis, en 1,5 keer zoveel als verwacht', '494, 254 en 2,3 keer. Gewogen naar het aantal waarnemingen per vak 1,3 keer'],
    ['Zijn er genoeg met een foto?', '100 vondsten met een foto uit Naturalis', '197'],
    ['Keurt een model met afstand en aantal minder fouten goed?', '25% minder fouten, ondergrens boven 10%', '35,3% minder, maar het laat zeldzame soorten vallen. Niet aangeraden'],
    ['Keurt een kenner na een eerste foto in 2024 of 2025 iets goed op die plek?', 'Bij de helft, ook aan de ondergrens', '58,4% (56,2–60,6). Dat blijkt vooral het gewone aandeel bij foto’s. De tabel hierboven telt elk jaar apart en komt lager uit'],
    ['Houden regel en volgorde stand bij de nieuwste naamswijzigingen, sinds oktober 2025?', 'Verhouding met ondergrens boven 1, en in de eerste 1.000 en 2.500 minstens zoveel wijzigingen als op afstand alleen', '2,5 keer (2,1–3,0), 11 tegen 6 en 24 tegen 11. Voor de volgorde is dit geen onafhankelijke toets, want de weging is deels op dezelfde periode gekozen'],
    ['Blijft het verschil in seizoenstrend weg bij even weinig willekeurige foto’s?', 'Hoogstens 20% van het verschil, voor lengte en begin', 'Minder dan 1%'],
    ['Houdt dat verschil stand als ook de jaren worden geloot?', 'Lengte: ondergrens boven 5 dagen per decennium, en één jaar weglaten verschuift die hoogstens een derde. Begin: bovengrens onder 0. Beide met twee rekenwijzen', '+10,1 (+5,7 tot +13,0) en −4,7 (−6,3 tot −2,7) dagen. Eén jaar weglaten verschuift de lengte hoogstens 10%. Met drie jaren tegelijk geloot, achteraf berekend, is de ondergrens voor de lengte 1,4, lager dan de eis van 5'],
    ['Stijgt de waarde voor stikstof van gevonden planten anders als alleen goedkeuringen door kenners tellen?', 'Verschil van 0,10 per decennium, met een marge voorbij 0,05. Even weinig willekeurige foto’s geven hoogstens 20% daarvan, en één jaar weglaten verschuift het hoogstens een derde', '0,14 lager (0,09–0,18), het midden van de verschillen per vak: +0,07 tegen +0,20 per decennium in 981 vakken van 2015 tot en met 2025, op een schaal van 0 tot 10. Willekeurige foto’s: 13%, de andere kant op. Eén jaar weglaten: hoogstens 12%. Met steeds drie jaren samen, achteraf berekend, is het verschil 0,06, lager dan de eis van 0,10. Dit zegt niet of de natuur rijker aan stikstof werd, en ook niet welke trend beter klopt. Waarden per soort: EIVE 1.0'],
    ['Blijft dat verschil bij waarnemers met minstens 10 plantenfoto’s in zowel 2015–2017 als 2023–2025?', 'Minstens 0,05 lager, met een marge onder 0, en minstens de helft van het verschil bij alle waarnemers in dezelfde vakken. Even weinig willekeurige foto’s van deze groep geven hoogstens 20% van het verschil bij de groep zelf', '0,13 lager (0,08–0,17) in 631 vakken, tegen 0,12 bij alle waarnemers daar. Willekeurige foto’s: 18%. Een duidelijke stijging blijft niet over: bij deze groep +0,02 (−0,06 tot +0,09) met alle goedkeuringen en −0,12 (−0,22 tot −0,03) met alleen kenners, tegen +0,20 en +0,07 bij alle waarnemers. Achteraf berekend: even weinig willekeurige foto’s van alle waarnemers geven +0,24. Een stijging in deze gegevens hangt dus sterk af van wie er waarneemt'],
    ['Valt die stijging grotendeels weg zonder nieuwkomers? Dat zijn waarnemers met een eerste plantenfoto in 2020 of later', 'In hetzelfde vak en jaar ligt de waarde van hun planten bij evenveel foto’s minstens 0,15 hoger, met een marge boven 0,05. Zonder hun foto’s blijft hoogstens de helft van de stijging over. Evenveel willekeurige foto’s weglaten laat meer dan driekwart over', '0,19 hoger (0,16–0,20) in 1.936 vakken. Zonder hun foto’s +0,07 (−0,04 tot +0,15) per decennium tegen +0,21 bij alle waarnemers, in 943 vakken. Evenveel willekeurige foto’s weglaten: +0,25. Ongeveer de helft van de stijging was er in 2019 al, dus vóór deze nieuwkomers. In 2023–2025 ligt de waarde zonder hen iets lager dan in 2019. Achteraf berekend hangt ongeveer de helft tot vier vijfde van hun hogere waarde samen met vaker algemene soorten fotograferen, afhankelijk van hoe algemeen is gemeten. Of ze ook andere plekken binnen het vak bezoeken, is niet bekend. Met 2018 als grens is de uitkomst gelijk. Met 2022 was de eis niet gehaald: 0,14 hoger, en +0,15 van de +0,20 blijft over. De vraag is na de uitkomst voorzichtiger gesteld: eerst luidde die of nieuwkomers de stijging veroorzaken. Dat is hiermee niet aangetoond'],
    ['Voorspelt de tijd van het jaar welke soorten zonder foto een eerste foto krijgen?', 'Volgorde op aantal foto’s rond de datum: meer in de top 10 dan op aantal foto’s zonder datum, ondergrens boven 0 in 2024 en 2025', '21,1 punten (18,9–23,5) en 21,6 punten (19,2–23,8) meer'],
    ['Is er bij vondsten die later een andere naam kregen vaker een lijkende soort gezien, en de soort zelf niet? Het gaat om vondsten van anderen, goed­gekeurd door een kenner, in hetzelfde vak en hoogstens drie dagen ervoor of erna', 'Verge­leken met andere vondsten van dezelfde soort: ondergrens boven 1,5 keer, en ook boven de uitkomst met wille­keurige soorten. Bij minstens 30 vondsten die de lijst mist, en bij 10 vondsten van soorten met vooral auto­matische goed­keuring', '3,1 keer (2,2–4,0), tegen 1,6 keer met wille­keurige soorten. 67 en 16 vondsten. Toch geen regel voor de lijst: het geldt ook voor meer dan 100.000 auto­matische goed­keuringen met foto sinds 2019, veel te veel om na te kijken. Zonder de eis dat de soort zelf er niet is gezien, blijft er 1,3 keer over (1,0–1,7), achteraf berekend'],
  ],
  failed: [
    ['Slaat een nieuwer fotomodel alarm bij fouten waar een ouder model zeker van was?', '40% van de fouten', '21%'],
    ['Helpen bewerkte kopieën van de foto?', '33% van de fouten bij 5% nakijken, en 10 punten winst', '32,7%, 16,7 punten winst. Met de eerdere, deels verkeerde namen was de eis wel gehaald'],
    ['Geven fotomodellen de soort van GBIF als die een andere is dan in het archief?', '10 soorten, en bij 80% van de foto’s, ondergrens boven 60%', '8 soorten, dus te weinig. Bij 144 van de 150 foto’s, waarvan 86 van één zweefvlieg'],
    ['Is met minder controles een foutpercentage te schatten?', 'Marge 20% smaller', '10 tot 33% breder'],
    ['Kan een kenner eerder stoppen met de steekproef?', 'Uitsluitsel in 80% van de gevallen', 'Ongeveer 50%'],
    ['Zet de volgorde van de lijst fouten van een fotomodel vooraan?', 'Zeker beter dan afstand alleen', '20 tegen 4 van de eerste 25, maar de marge begint onder nul'],
    ['Is een geleerde volgorde beter?', '1,5 keer zoveel naamswijzigingen', '9 tegen 10 in de eerste 1.000'],
    ['Helpt het te weten welke soort beter bij plek en datum past?', '22 naamswijzigingen in de eerste 1.000', '15'],
    ['Voorspellen eerdere naamswijzigingen welke soorten controle nodig hebben?', '50% van de latere wijzigingen', '37% (25–50)'],
    ['Helpt een seizoen per levensstadium?', '20 aangewezen naamswijzigingen', '13, daarna 4'],
    ['Zijn insecten ver van hun enige waardplant verdacht?', '20 naamswijzigingen die de afstand niet al aanwijst', '1'],
    ['Worden moeilijke nachtvlinders met foto vaak automatisch goedgekeurd?', '5.000 waarnemingen met foto', '0. Op naam van een soortpaar of groep ongeveer 15.000'],
    ['Krijgen moeilijke nachtvlinders later vaker een andere naam dan makkelijke?', 'Ondergrens boven 1,5 keer', 'Ongeveer 0,5 keer (0–8,7). Alleen bij benadering berekend, bij de controle. De marge is te ruim voor een conclusie'],
    ['Krijgen foto’s van soortparen die kenners openlaten automatisch een soortnaam?', '1.000 waarnemingen met foto', '0'],
    ['Zijn er veel meer gebieden dan bij toeval waar een soort alleen automatisch bekend is?', '2 keer zoveel als bij toeval', '1,95 keer'],
    ['Zijn er soorten met minder dan 50 door kenners goedgekeurde foto’s en minstens tien keer zoveel automatische?', '100 soorten', '0'],
    ['Zijn nieuwe soorten eerder gezien dan gedacht?', '10 uitheemse of invasieve soorten', '2'],
    ['Lijken soorten ook met tien jaar aan waarnemingen zeldzamer zonder automatische goedkeuring?', '100 soorten', '77'],
    ['Is dat met weinig controles op te lossen?', '50 soorten met 1.000 goedkeuringen', '44 soorten met 1.450'],
    ['Begint het seizoen later zonder kenners?', '2 dagen', '1,3 dag'],
    ['Mist minstens drie kwart van de downloads van GBIF de status van goedkeuring?', 'Ondergrens 75%', '74,7% (72,8–76,4)'],
    ['Verschuift de noordgrens van soorten in Nederland anders als alleen goedkeuringen door kenners tellen?', 'Verschil van 5 km per decennium, met een marge voorbij 2 km', 'Met alleen kenners 1,9 km per decennium meer naar het noorden (0,5–3,0), over 1.048 soorten waarvan het aandeel zonder kenner sterk groeide. Geteld per vak in plaats van per foto, achteraf berekend, draait de richting om'],
    ['Voorspelt het aantal foto’s rond de datum eerste foto’s beter dan het aandeel van de meldingen van de soort?', '5 punten meer in de top 10, ondergrens boven 0 in 2024 en 2025', '−0,8 punt (−3,2 tot 1,9) en +0,4 punt (−1,7 tot 2,8). De volgorde op de kaart bleef zoals die was'],
    ['Lijken de plekken en maanden van automatische goed­keuringen deels op die van een lijkende soort?', 'Bij de helft van de soorten hoogstens 5 punten ruis: zoveel lijken ze ook op een wille­keurige soort. Meer op de lijkende soort dan op wille­keurige soorten. En dat sterker bij soorten die vaker een andere naam kregen', 'Alle drie niet gehaald. 10,6 punten ruis bij de middelste van 102 soorten, geen verschil met wille­keurige soorten (−0,2 punt, −0,8 tot 0,8) en geen sterkere gelijkenis bij soorten die vaker een andere naam kregen. Een paar procent fouten is zo niet te zien. Dat zegt niet dat ze er niet zijn'],
  ],
};

const english = {
  passed: [
    ['Are mix-ups by a photo model more common at an unusual place or date?', 'Lower limit above 2 times', '2.5 times (2.2–2.9)'],
    ['Does a photo model find more mistakes with distance added?', '2 points more at 5% checked, lower limit above 0', '3.1 points (0.8–5.4)'],
    ['Is an unusual name also wrong more often from 99% confidence?', 'Lower limit above 5 times', '11.4 times (7.1–17.6)'],
    ['Does a newer photo model notice names swapped with a look-alike?', '40% of them, lower limit above 25%', '96%. That test was too easy, as these photos had not fooled another model first'],
    ['Does a newer photo model show what to check first?', '35% of the mistakes at 1% checked, lower limit above 25%', '39.3% (27.0–53.8)'],
    ['Do altered copies find more mistakes when distance and number of records count too?', '28% of the mistakes at 1% checked, and a gain above 0', '31.3%, a gain of 16.0 points'],
    ['Does the rule of the list also work in Germany?', 'Lower limit above 1.5 times', '1.99 times (1.73–2.28)'],
    ['Does the order of the list put later name changes first there?', '10 times as many as by chance in the first 1,000', '17 against 0.9'],
    ['Does the season say more than the distance?', 'A higher ratio in two other periods', '9.4 against 2.6 and 6.9 against 2.5'],
    ['Do species look rarer without automatic approval when only one year counts?', 'In 2024 and in 2026, 10% of the species a class lower, and 3 times the share with ten years', '12.8% and 22.3%, against 0.9% with ten years'],
    ['Does that difference disappear when ten years count?', 'Under 2% of the species', '0.9%. That 77 species fall a class was already known when the requirement was written'],
    ['Are there museum specimens of listed species from the same area?', '200 finds with such a specimen, 100 of them with one from Naturalis, and 1.5 times as many as expected', '494, 254 and 2.3 times. Weighted by the number of records per square 1.3 times'],
    ['Do enough of them have a photo?', '100 finds with a photo from Naturalis', '197'],
    ['Does a model approve fewer mistakes with distance and number?', '25% fewer mistakes, lower limit above 10%', '35.3% fewer, but it drops rare species. Not advised'],
    ['Does an expert approve something at a place after a first photo in 2024 or 2025?', 'At half of them, also at the lower limit', '58.4% (56.2–60.6). That turns out to be mostly the usual share for photos. The table above counts each year apart and comes out lower'],
    ['Do the rule and the order hold for the newest name changes, since October 2025?', 'Ratio with a lower limit above 1, and in the first 1,000 and 2,500 at least as many changes as by distance alone', '2.5 times (2.1–3.0), 11 against 6 and 24 against 11. For the order this is no independent test, as the weighing was partly chosen on the same period'],
    ['Does the difference in season trend stay away with equally few random photos?', 'At most 20% of the difference, for length and onset', 'Under 1%'],
    ['Does that difference hold when years are drawn too?', 'Length: lower limit above 5 days per decade, and leaving out one year shifts it by a third at most. Onset: upper limit below 0. Both with two methods', '+10.1 (+5.7 to +13.0) and −4.7 (−6.3 to −2.7) days. Leaving out one year shifts the length by 10% at most. Drawn three years at a time, calculated afterwards, the lower limit for length is 1.4, below the required 5'],
    ['Does the nitrogen value of plants found rise differently when only expert approvals count?', 'A difference of 0.10 per decade, with a margin beyond 0.05. Equally few random photos give at most 20% of it, and leaving out one year shifts it by a third at most', '0.14 lower (0.09–0.18), the median of the differences per square: +0.07 against +0.20 per decade in 981 squares from 2015 to 2025, on a scale from 0 to 10. Random photos: 13%, the other way. Leaving out one year: 12% at most. With three years taken together, calculated afterwards, the difference is 0.06, below the required 0.10. This does not show whether nature became richer in nitrogen, nor which trend is closer to the truth. Values per species: EIVE 1.0'],
    ['Does that difference remain among observers with at least 10 plant photos in both 2015–2017 and 2023–2025?', 'At least 0.05 lower, with a margin below 0, and at least half of the difference among all observers in the same squares. Equally few random photos from this group give at most 20% of the group’s own difference', '0.13 lower (0.08–0.17) in 631 squares, against 0.12 among all observers there. Random photos: 18%. No clear rise remains: in this group +0.02 (−0.06 to +0.09) with all approvals and −0.12 (−0.22 to −0.03) with experts alone, against +0.20 and +0.07 among all observers. Calculated afterwards: equally few random photos from all observers give +0.24. A rise in these data therefore depends strongly on who is observing'],
    ['Does most of that rise disappear without newcomers? These are observers whose first plant photo dates from 2020 or later', 'In the same square and year, with equally many photos, their plants score at least 0.15 higher, with a margin above 0.05. Without their photos at most half of the rise remains. Leaving out equally many random photos keeps more than three quarters', '0.19 higher (0.16–0.20) in 1,936 squares. Without their photos +0.07 (−0.04 to +0.15) per decade against +0.21 among all observers, in 943 squares. Leaving out equally many random photos: +0.25. About half of the rise was already there in 2019, before these newcomers. In 2023–2025 the value without them is slightly lower than in 2019. Calculated afterwards, about half to four fifths of their higher value goes with photographing common species more often, depending on how common is measured. Whether they also visit other spots within the square is not known. With 2018 as the limit the outcome is the same. With 2022 the requirement would not have been met: 0.14 higher, and +0.15 of the +0.20 remains. The question was worded more cautiously after the outcome: it first asked whether newcomers cause the rise. This does not show that'],
    ['Does the time of year predict which photo-less species get a first photo?', 'Order by number of photos around the date: more in the top 10 than by number of photos without a date, lower limit above 0 in 2024 and 2025', '21.1 points (18.9–23.5) and 21.6 points (19.2–23.8) more'],
    ['Was a look-alike seen more often around finds that were given another name later, and the species itself not? This is about finds by others, approved by an expert, in the same square and at most three days before or after', 'Compared with other finds of the same species: lower limit above 1.5 times, and also above the outcome with random species. At least 30 finds that the list misses, and 10 finds of species with mostly automatic approval', '3.1 times (2.2–4.0), against 1.6 times with random species. 67 and 16 finds. Still not a rule for the list: it also holds for more than 100,000 automatic approvals with a photo since 2019, far too many to check. Without the requirement that the species itself was not seen there, 1.3 times remains (1.0–1.7), calculated afterwards'],
  ],
  failed: [
    ['Does a newer photo model raise the alarm at mistakes an older one was sure of?', '40% of the mistakes', '21%'],
    ['Do altered copies of the photo help?', '33% of the mistakes at 5% checked, and a gain of 10 points', '32.7%, a gain of 16.7 points. With the earlier, partly wrong names it met the requirement'],
    ['Do photo models give the species of GBIF when it differs from the one in the archive?', '10 species, and in 80% of the photos, lower limit above 60%', '8 species, so too few. In 144 of the 150 photos, 86 of them of one hoverfly'],
    ['Can an error rate be estimated from fewer checks?', 'Margin 20% narrower', '10 to 33% wider'],
    ['Can an expert stop the sample early?', 'An answer in 80% of cases', 'About 50%'],
    ['Does the order of the list put mistakes of a photo model first?', 'Certainly better than distance alone', '20 against 4 of the first 25, but the margin starts below zero'],
    ['Is a learned order better?', '1.5 times as many name changes', '9 against 10 in the first 1,000'],
    ['Does it help to know which species fits the place and date better?', '22 name changes in the first 1,000', '15'],
    ['Do earlier name changes show which species need a check?', '50% of the later changes', '37% (25–50)'],
    ['Does a season for each life stage help?', '20 name changes pointed out', '13, then 4'],
    ['Are insects far from their only host plant suspect?', '20 name changes that distance does not already point out', '1'],
    ['Are hard moths with a photo often approved automatically?', '5,000 records with a photo', '0. Under the name of a species pair or group about 15,000'],
    ['Are hard moths given another name later more often than easy ones?', 'Lower limit above 1.5 times', 'About 0.5 times (0–8.7). Only approximated, during the review. The margin is too wide for a conclusion'],
    ['Do photos of species pairs that experts leave open get a species name automatically?', '1,000 records with a photo', '0'],
    ['Are there far more areas than by chance where a species is known only automatically?', '2 times as many as by chance', '1.95 times'],
    ['Are there species with under 50 expert-approved photos and at least ten times as many automatic ones?', '100 species', '0'],
    ['Were new species seen earlier than thought?', '10 alien or invasive species', '2'],
    ['Do species also look rarer with ten years of records without automatic approval?', '100 species', '77'],
    ['Can few checks settle that?', '50 species with 1,000 approvals', '44 species with 1,450'],
    ['Does the season start later without experts?', '2 days', '1.3 days'],
    ['Do at least three quarters of downloads from GBIF lack the approval status?', 'Lower limit 75%', '74.7% (72.8–76.4)'],
    ['Does the northern limit of species in the Netherlands shift differently when only expert approvals count?', 'A difference of 5 km per decade, with a margin beyond 2 km', 'With experts alone 1.9 km per decade more to the north (0.5–3.0), over 1,048 species whose automatic share grew strongly. Counted per square instead of per photo, calculated afterwards, the direction reverses'],
    ['Does the number of photos around the date predict first photos better than the share of the species’ records?', '5 points more in the top 10, lower limit above 0 in 2024 and 2025', '−0.8 points (−3.2 to 1.9) and +0.4 points (−1.7 to 2.8). The order on the map stayed as it was'],
    ['Do the places and months of automatic approvals partly resemble those of a look-alike?', 'In half of the species at most 5 points of noise, which is how much they also resemble a random species. More like the look-alike than like random species. And more so in species that were given another name more often', 'None of the three was met. 10.6 points of noise for the middle one of 102 species, no difference from random species (−0.2 points, −0.8 to 0.8) and no stronger resemblance in species that were given another name more often. Mistakes of a few percent cannot be seen this way. That does not mean there are none'],
  ],
};

export function bars() {
  const nl = lang() === 'nl';
  const { passed, failed } = nl ? dutch : english;
  const head = nl ? ['Vraag', 'Eis vooraf', 'Uitkomst'] : ['Question', 'Requirement beforehand', 'Outcome'];
  const list = (title, rows) => fold(`${title} (${rows.length})`, table(head, rows, 'tested narrow'));
  return [
    el('h2', { id: 'toetsen' }, nl ? 'Alle toetsen met een eis vooraf' : 'All tests with a requirement beforehand'),
    el('p', {}, nl
      ? 'Bij veel vragen is eerst opgeschreven welke uitkomst goed genoeg was, en daarna pas gemeten. Meer toetsen zakten dan er slaagden. Wat zakte, kwam meestal niet op de site. Wie alleen de rest van deze pagina leest, ziet dus een te gunstig beeld.'
      : 'For many questions, the outcome that would be good enough was written down first and measured only then. More tests failed than passed. What failed mostly stayed off the site, so the rest of this page alone gives too bright a picture.'),
    el('p', {}, nl
      ? 'De eisen zijn vooraf niet openbaar gemaakt. Van buitenaf is dus niet te controleren dat ze er eerst waren. Een toets die slaagt, zegt ook niet meer dan de vraag die erbij staat.'
      : 'The requirements were not made public beforehand, so nobody outside can check that they came first. A test that passes also says no more than the question beside it.'),
    list(nl ? 'Geslaagd' : 'Passed', passed),
    list(nl ? 'Gezakt' : 'Failed', failed),
    el('p', {}, nl
      ? 'Vier toetsen tellen niet mee, en de loting loopt nog tot 2028. Bij de nagespeelde verwisselingen is de eis beoordeeld met een verkeerde verdeling van soorten, en daarna niet opnieuw. De vergelijking van dezelfde vondsten op Observation.org en iNaturalist haalde de eis, maar een eerdere meting op deels dezelfde vondsten was toen al bekend. Na de eerste uitkomst zijn ook verkeerd gekoppelde soortnamen hersteld, en ook daarvoor was de eis gehaald. Dezelfde persoon kan een vondst op beide sites plaatsen, dus gelijke namen zijn geen onafhankelijke controle. Bij waarnemingen die later zijn hernoemd en nu automatisch zijn goedgekeurd, werd de eis gehaald met een vergelijking die achteraf te gunstig bleek. Daarom staat onder ‘Hoe de toets werkt’ alleen de ruimere vergelijking. Meer afwisseling in de lijst bleek al bereikt. Van vijf andere ideeën die zakten, is niet vastgelegd dat de eis er vóór de uitkomst was. De overige ideeën vielen af zonder eis vooraf.'
      : 'Four tests are not counted, and the random draw runs until 2028. For the simulated mix-ups, the requirement was judged with a wrong division of species, and not again afterwards. The comparison of the same finds on Observation.org and iNaturalist met its requirement, but an earlier measurement on partly the same finds was already known by then. Wrongly linked species names were also repaired after the first outcome, and the requirement was met before that too. The same person can post a find on both sites, so matching names are not an independent check. For records that were renamed later and are approved automatically today, the requirement was met with a comparison that turned out to be too favourable. So only the wider comparison is given, under ‘How the test works’. More variety in the list turned out to be there already. For five other ideas that failed, there is no record that the requirement came before the outcome. The remaining ideas were dropped without a requirement beforehand.'),
  ];
}
