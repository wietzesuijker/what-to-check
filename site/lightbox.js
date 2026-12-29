import { el, load } from './dom.js';
import { date, num, t } from './i18n.js';
import { matchReference, plate } from './card.js';
import { common, placeName, recordUrl, title } from './names.js';

const $ = (id) => document.getElementById(id);

export function createLightbox({ onStep, onOpenRecord }) {
  const dialog = $('compare-dialog');
  let trigger = null;

  const close = () => {
    if (dialog.open) dialog.close();
  };

  dialog.addEventListener('click', (event) => {
    if (event.target === dialog) close();
  });
  dialog.addEventListener('close', () => {
    if (trigger && trigger.isConnected) trigger.focus({ preventScroll: true });
    trigger = null;
  });
  $('compare-close').addEventListener('click', close);
  $('compare-prev').addEventListener('click', () => onStep(-1));
  $('compare-next').addEventListener('click', () => onStep(1));
  $('compare-record-open').addEventListener('click', () => onOpenRecord());

  function render({ row, data, meta, chosen, total, awayLabel }) {
    const [id, index, square, year, day, , , photo, licence, stage] = row[0];
    const species = data.species[index];
    const name = common(species);
    const stageName = data.stages[stage];
    const stageText = stageName && stageName !== 'unknown' ? `, ${t('stages')[stageName] ?? stageName}` : '';
    const placeLine = `${date(year, day)}, ${placeName(meta.squares[square], meta)}${stageText}.`;

    const held = dialog.contains(document.activeElement);
    $('compare-dialog-title').replaceChildren(...title(species));
    $('compare-record-open').href = recordUrl(id);
    $('compare-prev').disabled = chosen === 0;
    $('compare-next').disabled = chosen === total - 1;
    $('compare-pos').textContent = `${num(chosen + 1)} / ${num(total)}`;
    if (held && document.activeElement?.disabled) $('compare-close').focus({ preventScroll: true });

    const left = el('div', { class: 'compare-col' },
      el('p', { class: 'compare-col-head' }, el('b', {}, t('thisRecordHead')), ': ', placeLine,
        awayLabel ? [' ', el('span', { class: 'dist' }, `${awayLabel}.`)] : ''),
      plate(photo, data.licences[licence], name, id));

    const right = el('div', { class: 'compare-col compare-ref' });
    const body = $('compare-dialog-body');
    body.replaceChildren(left, right);

    load('references').then((refs) => {
      if (!right.isConnected) return;
      const hit = matchReference(refs, index, stage, day);
      if (!hit) return right.remove();
      const [refId, refPhoto, refLic, refYear, refDay, refStage] = hit;
      const refStageName = refStage >= 0 ? data.stages[refStage] : '';
      const refStageText = refStageName && refStageName !== 'unknown' ? `, ${t('stages')[refStageName] ?? refStageName}` : '';
      right.replaceChildren(
        el('p', { class: 'compare-col-head' }, el('b', {}, t('compareRefHead')), `: ${date(refYear, refDay)}${refStageText}.`),
        plate(refPhoto, refs.licences[refLic], name, refId, undefined, t('compareAlt', name)),
      );
    }, () => right.remove());
  }

  return {
    open(state, from) {
      trigger = from ?? document.activeElement;
      render(state);
      if (!dialog.open) dialog.showModal();
      $('compare-close').focus({ preventScroll: true });
    },
    update(state) {
      if (dialog.open) render(state);
    },
    isOpen: () => dialog.open,
    close,
  };
}
