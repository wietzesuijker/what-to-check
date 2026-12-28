import { el, load, menu } from './dom.js';
import { address, isoDate, lang, setLang, t } from './i18n.js';
import * as map from './map.js';
import * as check from './check.js';
import * as sample from './sample.js';
import * as method from './method.js';

const views = { nakijken: check, kaart: map, steekproef: sample, methode: method };
const titles = { kaart: 'map', nakijken: 'check', steekproef: 'sample', methode: 'method' };
const $ = (id) => document.getElementById(id);

let again = () => route(false);
function fail(error) {
  console.error(error);
  for (const id of Object.keys(views)) $(`view-${id}`).hidden = true;
  $('status').hidden = false;
  $('status').replaceChildren(t('failed'), ' ', el('button', { type: 'button', onclick: () => again() }, t('retry')));
}

let meta;
function translate() {
  document.documentElement.lang = lang();
  for (const node of document.querySelectorAll('[data-t]')) node.textContent = t(node.dataset.t);
  for (const node of document.querySelectorAll('[data-t-label]')) node.setAttribute('aria-label', t(node.dataset.tLabel));
  for (const node of document.querySelectorAll('[data-t-placeholder]')) node.setAttribute('placeholder', t(node.dataset.tPlaceholder));
  if (meta) $('archive').textContent = t('archive', isoDate(meta.archive));
  $('language').textContent = t('other');
  $('language').lang = lang() === 'nl' ? 'en' : 'nl';
}

// A link in the text with a choice in it lands on that choice. The menu starts at the top.
const landing = { nakijken: 'check-filters', kaart: 'square' };
function land() {
  const choice = location.hash.split('?')[1];
  const view = $('main').dataset.view;
  // Looked up each time, as a change of language makes new headings.
  const target = () => choice && ($(choice) ?? (view !== 'kaart' || new URLSearchParams(choice).has('square') ? $(landing[view]) : null));
  if (!target()) return false;
  const go = () => scrollTo(0, target().getBoundingClientRect().top + scrollY - 16);
  go();
  target().focus({ preventScroll: true });
  // Letters that load late move the text. Correct that, unless the visitor has scrolled.
  const at = scrollY;
  document.fonts.ready.then(() => { if (scrollY === at && target()?.offsetParent) go(); });
  return true;
}

// A link opens a view at the top, Back and Forward where the visitor left it.
let places = new Map();
let linked = false;
let latest = 0;
async function route(moved) {
  const mine = ++latest;
  address();
  const [name, query] = location.hash.slice(1).split('?');
  const view = views[name] ? name : 'nakijken';
  for (const link of document.querySelectorAll('.top nav a')) {
    if (link.hash.split('?')[0] === `#${view}`) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  }
  document.title = `${t(titles[view])} | ${t('title')}`;
  $('status').hidden = false;
  $('status').textContent = t('loading');
  try {
    await views[view].show(new URLSearchParams(query));
  } catch (error) { if (mine === latest) fail(error); return; }
  // A slow view must not replace the one the visitor chose after it.
  if (mine !== latest) return;
  $('status').hidden = true;
  for (const id of Object.keys(views)) $(`view-${id}`).hidden = id !== view;
  views[view].shown?.();
  const before = $('main').dataset.view;
  $('main').dataset.view = view;
  if (moved && before !== view && !(linked === 'page' && query && land())) {
    scrollTo(0, linked ? 0 : places.get(view) ?? 0);
    $('main').focus({ preventScroll: true });
  }
  linked = false;
}

async function begin() {
  try {
    // Place names are welcome but not needed, so a slow file holds the page up for a second at most.
    const names = load('places').catch(() => []);
    if (!/^#(kaart|steekproef|methode)/.test(location.hash)) load('check').catch(() => {});
    meta = { ...await load('meta'), places: [] };
    const added = names.then((list) => { meta.places = list; });
    await Promise.race([added, new Promise((done) => { setTimeout(done, 1000); })]);
  } catch (error) { again = begin; return fail(error); }
  again = () => route(false);
  translate();
  // A view writes its own choices in the address, which are no link to land on.
  const linkedTo = location.hash.includes('?');
  for (const view of Object.values(views)) view.init(meta, fail);
  history.scrollRestoration = 'manual';
  addEventListener('pagehide', () => { places.set($('main').dataset.view, scrollY); try { sessionStorage.setItem('places', JSON.stringify([...places])); } catch { /* storage is off */ } });
  addEventListener('click', (event) => {
    const link = event.target.closest?.('a[href^="#"]');
    const newTab = event.metaKey || event.ctrlKey || event.shiftKey;
    if (link && !newTab && link.hash === location.hash) { event.preventDefault(); return; }
    // A link without a choice does what the menu does, so choices made earlier stay.
    if (link && !newTab && !link.closest('.top nav') && views[link.hash.slice(1)]) { event.preventDefault(); menu(link.hash.slice(1)).click(); return; }
    linked = link && !newTab && !event.defaultPrevented ? (link.closest('.top') ? 'menu' : 'page') : false;
  });
  // Back over a change of language sends no hashchange, as the address then differs before the # too.
  addEventListener('popstate', () => { places.set($('main').dataset.view, scrollY); route(true); });
  $('language').addEventListener('click', () => { setLang(lang() === 'nl' ? 'en' : 'nl'); translate(); route(false); });
  if (performance.getEntriesByType('navigation')[0]?.type !== 'navigate') {
    try { places = new Map(JSON.parse(sessionStorage.getItem('places'))); } catch { /* storage is off */ }
  }
  await route(false);
  const place = places.get($('main').dataset.view);
  if (place !== undefined || !linkedTo || !land()) scrollTo(0, place ?? 0);
}

translate();
$('skip').addEventListener('click', (event) => { event.preventDefault(); $('main').focus(); });
await begin();
