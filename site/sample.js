import { el, load, options, remember } from './dom.js';
import { lang, num, t } from './i18n.js';
import { plate } from './card.js';
import { common, groupName, recordUrl, title } from './names.js';

const ANSWERS = ['correct', 'wrong', 'unsure'];
// Only the answers of the first two count towards the error rate, see score.py.
const LEVELS = ['validator', 'good', 'some'];
const ROUND = 20;
const $ = (id) => document.getElementById(id);
const group = () => $('sample-filters').elements.group.value;
// `drawn` is the group of `records`. The menu can already show the next one.
let meta, records, drawn, position = 0, memory = {};

const key = () => `sample-${meta.archive}-${drawn}`;
function answers() {
  try { return JSON.parse(localStorage.getItem(key())) ?? {}; } catch { return memory[key()] ?? {}; }
}
function save(next) {
  memory[key()] = next;
  try { localStorage.setItem(key(), JSON.stringify(next)); } catch { /* kept in memory instead */ }
}

// The name typed after 'another species', in quotes because it can hold a comma. Signs that start a formula are left out when it is saved.
const other = (given, id) => (given[id] === 'wrong' && given.names?.[id] ? `"${given.names[id].replaceAll('"', '""')}"` : '');

function download() {
  const given = answers();
  const lines = records.filter(([id]) => given[id]).map(([id, latin]) => [id, drawn, latin, given[id], meta.archive, given.level, other(given, id)].join(','));
  const url = URL.createObjectURL(new Blob([['id,group,species,answer,archive,level,other', ...lines].join('\n') + '\n'], { type: 'text/csv' }));
  el('a', { href: url, download: `steekproef-${drawn}.csv` }).click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function draw(focus) {
  const given = answers();
  const count = records.filter(([id]) => given[id]).length;
  const [id, latin, dutch, photo, licence] = records[position];
  const species = [latin, dutch];
  const go = (to) => { position = Math.min(records.length - 1, Math.max(0, to)); draw(true); };
  let sure = false;
  // A judgement counts only after the photo or the record was looked at.
  const seen = () => {
    for (const button of choices.children) button.disabled = false;
    hint.hidden = true;
  };
  const choices = el('div', { class: 'answers', role: 'group' }, ANSWERS.map((answer) => el('button', {
    type: 'button', 'aria-pressed': String(given[id] === answer), disabled: !given[id],
    onclick: () => {
      save({ ...answers(), [id]: answer });
      go(answer === 'wrong' ? position : position + 1);
      if (answer === 'wrong') $('other').focus();
    },
  }, t(answer))));
  const hint = el('p', { class: 'note', hidden: Boolean(given[id]) }, t('lookFirst'));
  const otherName = given[id] === 'wrong' && el('form', { class: 'other', onsubmit: (event) => { event.preventDefault(); go(position + 1); } },
    el('label', { for: 'other' }, t('otherName')),
    el('input', { id: 'other', maxlength: 100, autocomplete: 'off', value: given.names?.[id] ?? '', oninput: ({ target }) => { const now = answers(); save({ ...now, names: { ...now.names, [id]: target.value.replace(/^[\s=+@-]+/, '').trim() } }); } }),
    position < records.length - 1 && el('button', {}, t('goOn')));
  const clear = el('button', { type: 'button', class: 'quiet', disabled: !count, onclick: () => {
    if (!sure) { sure = true; clear.textContent = t('clearSure'); return; }
    save({}); position = 0; draw(true);
  } }, t('clear'));
  const fetchFile = el('button', { type: 'button', disabled: !count || !given.level, onclick: download }, t('download'));
  const level = el('select', { name: 'level', onchange: () => { save({ ...answers(), level: level.value }); fetchFile.disabled = !count || !level.value; } });
  options(level, [...(given.level ? [] : [['', t('levelPick')]]), ...LEVELS.map((name) => [name, t('levels')[name]])]);
  if (given.level) level.value = given.level;
  const question = el('h2', { id: 'question' }, t('question', common(species)));
  const slot = plate(photo, licence, common(species), id, seen);
  const sheet = slot.querySelector('.plate');
  sheet.setAttribute('role', 'group');
  sheet.setAttribute('aria-labelledby', 'question');
  $('sample').replaceChildren(
    el('p', { role: 'status' }, el('b', {}, count === records.length ? t('done') : count && count % ROUND === 0 ? t('roundDone', count / ROUND) : t('progress', count % ROUND, Math.floor(count / ROUND) + 1)), ` ${t('inGroup', num(count), num(records.length))}`),
    el('div', { class: 'judge' },
      slot,
      el('div', { class: 'caption' }, question, el('p', {}, title(species)),
        hint, choices, otherName,
        el('p', {}, el('a', { href: recordUrl(id), rel: 'noopener', onclick: seen }, t('openRecord'))),
        el('div', { class: 'steps' },
          el('button', { type: 'button', class: 'quiet', disabled: position === 0, onclick: () => go(position - 1) }, t('previous')),
          el('span', {}, `${position + 1} / ${records.length}`),
          el('button', { type: 'button', class: 'quiet', disabled: position === records.length - 1, onclick: () => go(position + 1) }, t('next'))))),
    el('p', { class: 'keep' }, t('kept'), el('a', { href: 'https://github.com/wietzesuijker/what-to-check/issues/new', rel: 'noopener' }, t('shareLink')), '.'),
    el('div', { class: 'filters' }, el('label', {}, el('span', {}, t('level')), level)),
    el('div', { class: 'steps' }, fetchFile, clear));
  if (focus) sheet.focus();
}

async function refresh() {
  const asked = group();
  const next = await load(`audit/${asked}`);
  if (asked !== group()) return;
  if (next !== records) {
    records = next;
    drawn = asked;
    const given = answers();
    position = Math.max(0, records.findIndex(([id]) => !given[id]));
  }
  remember('steekproef', { group: drawn });
  draw(false);
}

export function init(loaded, fail) {
  meta = loaded;
  $('sample-filters').addEventListener('change', () => {
    const asked = group();
    refresh().catch((error) => { if (asked === group() && !$('view-steekproef').hidden) fail(error); });
  });
}

export async function show(query) {
  const groups = Object.keys(meta.audit).sort((a, b) => groupName(a).localeCompare(groupName(b), lang()));
  options($('sample-filters').elements.group, groups.map((g) => [g, `${groupName(g)} (${meta.audit[g]})`]));
  const asked = query.get('group');
  if (groups.includes(asked)) $('sample-filters').elements.group.value = asked;
  await refresh();
}
