// Combobox and IP-locate UI controller for #nakijken.
import { el } from './dom.js';
import { t } from './i18n.js';
import {
  detectIpLocation, formatNearParam, lookupPlace, matchLocalPlaces,
  mayAutoLocate, resolveQuery, shareLabel, suggestPlaces,
} from './locate.js';

const $ = (id) => document.getElementById(id);

export function createNear({ getMeta, isHidden, isProvinceAll, onApply, onClear }) {
  let active = null, ipHint = null, ipPromise = null, locating = false, noteState = null;
  let suggestTimer, suggestAbort, suggestions = [], activeIndex = -1, lookupSeq = 0;

  function syncButton() {
    const btn = $('locate-me'), label = $('locate-label');
    btn.disabled = locating;
    if (locating) {
      btn.setAttribute('aria-busy', 'true'); btn.setAttribute('aria-pressed', 'false');
      label.textContent = t('locating'); btn.removeAttribute('aria-label');
      return;
    }
    btn.removeAttribute('aria-busy');
    btn.setAttribute('aria-pressed', String(active?.source === 'ip'));
    if (ipHint?.ok && ipHint.inside) {
      label.textContent = t('nearCity', ipHint.label);
      btn.setAttribute('aria-label', t('nearCityLabel', ipHint.label));
    } else {
      label.textContent = t('nearYou'); btn.removeAttribute('aria-label');
    }
  }

  function drawNote() {
    const note = $('near-note');
    if (noteState?.kind === 'notFound') return note.replaceChildren(t('placeNotFound', noteState.text));
    if (noteState?.kind === 'ipOutside') return note.replaceChildren(t('ipOutside', noteState.where));
    if (noteState?.kind === 'ipFailed') return note.replaceChildren(t('ipFailed'));
    if (!active) return note.replaceChildren();
    const clear = el('button', { type: 'button', class: 'link', onclick: () => { clearState(); $('place-input').focus(); } }, t('clearPlace'));
    note.replaceChildren(active.source === 'ip' ? t('nearNoteIp', active.label) : t('nearNotePlace', active.label), ' ', clear);
  }

  function closeSuggestions() {
    suggestions = []; activeIndex = -1;
    $('place-list').hidden = true; $('place-list').replaceChildren();
    $('place-input').setAttribute('aria-expanded', 'false');
    $('place-input').removeAttribute('aria-activedescendant');
  }

  function setActiveSuggestion(index) {
    activeIndex = index;
    const list = $('place-list'), input = $('place-input');
    for (let i = 0; i < list.children.length; i++) {
      const selected = i === activeIndex;
      list.children[i].setAttribute('aria-selected', String(selected));
      if (selected) list.children[i].scrollIntoView({ block: 'nearest' });
    }
    if (activeIndex >= 0 && list.children[activeIndex]) input.setAttribute('aria-activedescendant', list.children[activeIndex].id);
    else input.removeAttribute('aria-activedescendant');
  }

  function renderSuggestions(items) {
    suggestions = items; activeIndex = -1;
    if (!items.length) return closeSuggestions();
    const types = t('placeTypes');
    $('place-list').replaceChildren(...items.map((item, i) => el('li', {
      id: `place-opt-${i}`, role: 'option', 'aria-selected': 'false',
      onmousedown: (event) => event.preventDefault(),
      onclick: () => resolveAndApply(item.label, () => lookupPlace(item)),
    }, el('span', {}, item.label), types[item.type] ? el('span', { class: 'place-type' }, types[item.type]) : null)));
    $('place-list').hidden = false;
    $('place-input').setAttribute('aria-expanded', 'true');
    $('place-input').removeAttribute('aria-activedescendant');
  }

  function apply(loc) {
    lookupSeq++; active = loc; noteState = null; closeSuggestions();
    $('place-input').value = loc.label;
    onApply(loc);
  }

  function clearState({ clearInput = true, redraw = true } = {}) {
    lookupSeq++; active = null; noteState = null; closeSuggestions();
    if (clearInput) $('place-input').value = '';
    onClear({ redraw });
  }

  async function resolveAndApply(label, run) {
    const seq = ++lookupSeq;
    clearTimeout(suggestTimer); suggestAbort?.abort(); closeSuggestions();
    $('place-input').value = label;
    try {
      const loc = await run();
      if (seq !== lookupSeq) return;
      if (!loc) { noteState = { kind: 'notFound', text: label }; drawNote(); return; }
      apply(loc);
    } catch {
      if (seq !== lookupSeq) return;
      noteState = { kind: 'notFound', text: label }; drawNote();
    }
  }

  function requestIp(force = false) {
    if (!force && ipPromise) return ipPromise;
    const meta = getMeta();
    const run = detectIpLocation(meta.squares, meta.places, { force })
      .then((result) => { ipHint = result; return result; })
      .finally(() => { if (ipPromise === run) ipPromise = null; });
    ipPromise = run;
    return run;
  }

  async function locateByIp() {
    if (active?.source === 'ip') return clearState();
    if (ipHint?.ok && ipHint.inside) return apply(ipHint);
    const seq = ++lookupSeq;
    noteState = null; locating = true; syncButton(); drawNote();
    const result = await requestIp(Boolean(ipHint && !ipHint.ok));
    locating = false; syncButton();
    if (seq !== lookupSeq || isHidden()) return;
    if (result?.ok && result.inside) return apply(result);
    noteState = result?.ok ? { kind: 'ipOutside', where: result.label } : { kind: 'ipFailed' };
    drawNote();
  }

  function bind() {
    const input = $('place-input');
    input.addEventListener('input', () => {
      clearTimeout(suggestTimer); suggestAbort?.abort();
      noteState = null; drawNote();
      const text = input.value.trim();
      if (!text) { closeSuggestions(); if (active) clearState({ clearInput: false }); return; }
      if (text.length < 2) return closeSuggestions();
      const places = getMeta().places;
      const local = matchLocalPlaces(text, places, 6);
      if (local.length) renderSuggestions(local);
      const controller = new AbortController();
      suggestAbort = controller;
      suggestTimer = setTimeout(async () => {
        try {
          const items = await suggestPlaces(text, places, { signal: controller.signal });
          if (!controller.signal.aborted && document.activeElement === input) renderSuggestions(items);
        } catch { /* aborted or offline; local suggestions already shown */ }
      }, 220);
    });
    input.addEventListener('keydown', (event) => {
      if (event.key === 'ArrowDown' && suggestions.length) { event.preventDefault(); setActiveSuggestion((activeIndex + 1) % suggestions.length); }
      else if (event.key === 'ArrowUp' && suggestions.length) { event.preventDefault(); setActiveSuggestion(activeIndex <= 0 ? suggestions.length - 1 : activeIndex - 1); }
      else if (event.key === 'Escape' && !$('place-list').hidden) { event.preventDefault(); closeSuggestions(); }
      else if (event.key === 'Enter') {
        event.preventDefault();
        if (activeIndex >= 0 && suggestions[activeIndex]) {
          const item = suggestions[activeIndex];
          resolveAndApply(item.label, () => lookupPlace(item));
        } else {
          const text = input.value.trim();
          if (!text) { if (active) clearState({ clearInput: false }); }
          else resolveAndApply(text, () => resolveQuery(text, getMeta().places));
        }
      }
    });
    input.closest('.combo').addEventListener('focusout', (event) => { if (!event.currentTarget.contains(event.relatedTarget)) closeSuggestions(); });
    $('locate-me').addEventListener('click', locateByIp);
  }

  function restore(nearCoords, placeParam) {
    if (!nearCoords) { active = null; $('place-input').value = ''; return null; }
    const sameActive = active
      && formatNearParam(active.lat, active.lon) === formatNearParam(nearCoords.lat, nearCoords.lon)
      && (!placeParam || shareLabel(active) === placeParam);
    if (!sameActive) {
      const label = placeParam || formatNearParam(nearCoords.lat, nearCoords.lon);
      active = { ...nearCoords, label, town: label, type: 'woonplaats', source: 'search' };
    }
    $('place-input').value = active.label;
    return active;
  }

  function maybeHintIp() {
    if (ipHint || active || !isProvinceAll() || !mayAutoLocate()) return;
    requestIp(false).then((result) => { if (result?.ok && result.inside && !isHidden()) syncButton(); }, () => {});
  }

  return {
    bind,
    clear: clearState,
    current: () => active,
    sync: () => { syncButton(); drawNote(); },
    restore,
    maybeHintIp,
  };
}
