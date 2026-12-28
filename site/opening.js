import { el, load } from './dom.js';
import { date, lang, num, t } from './i18n.js';
import { plate } from './check.js';
import { place, season } from './evidence.js';
import { common, groupName, placeName, tags, title } from './names.js';

// One real record from the top of the list, told as a story, and then the way to your own group.
export async function opening(told, meta) {
  const box = document.getElementById('opening');
  // The map works without the story, so a slow file holds it up for three seconds at most.
  const late = new Promise((done) => { setTimeout(done, 3000); });
  const story = told && await Promise.race([load('opening').catch(() => {}), late]);
  box.hidden = !story;
  if (!story) return;
  const { species, evidence: [squares, days], record: [id, , square, year, day, km, , photo], licence, groups } = story;
  const names = Object.keys(groups).sort((a, b) => groupName(a).localeCompare(groupName(b), lang()));
  box.replaceChildren(
    el('div', { class: 'caption' },
      el('p', {}, t('openLead')),
      el('h2', {}, title(species)),
      el('p', { class: 'tags' }, tags(species)),
      el('p', { class: 'where' }, `${date(year, day)}. ${placeName(meta.squares[square], meta)}.`),
      el('p', {}, t('openKnown', t('squaresOf', num(squares.length)), num(km))),
      el('p', {}, t('openAsk')),
      el('button', { type: 'button', class: 'to-know', onclick: () => { const know = document.getElementById('know'); know.scrollIntoView(); know.focus({ preventScroll: true }); } }, t('toKnow'))),
    el('div', { class: 'evidence' }, place(meta.squares, squares, square, km), season(days, year, day)),
    plate(photo, licence, common(species), id),
    el('nav', { class: 'know', 'aria-labelledby': 'know' },
      el('h2', { id: 'know', tabindex: '-1' }, t('know')),
      el('p', {}, t('knowText')),
      el('ul', {}, names.map((name) => el('li', {}, el('a', { href: `#nakijken?group=${name}` }, groupName(name)), ` ${num(groups[name])}`)))));
}
