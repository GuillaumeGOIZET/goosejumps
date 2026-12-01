/* =========================================================
   Choix du mode de jeu, au début d'une nouvelle partie
   - Culture digitale : Code, Cyber Security, Design, Marketing (en anglais)
   - Culture générale : Français, Histoire-Géo, Maths / Sciences, Loisirs
     (questions en anglais ou en français selon la langue choisie)
   Même plateau et mêmes couleurs : seuls les noms des catégories
   et les questions changent (voir MODES dans game.js).
   ========================================================= */

import { MODES, CATEGORIES, SPACE_TYPES, setMode, getMode } from '../game.js';
import { backButton, bindActions } from '../ui.js';
import { t } from '../i18n.js';

// Une grande carte par mode, avec ses 4 catégories en couleur
function modeCard(id, description) {
  // On affiche les noms des catégories de CE mode, même si un autre mode est actif
  const previous = getMode();
  setMode(id);
  const pills = CATEGORIES.map((c) =>
    `<span class="pill" style="--c: ${SPACE_TYPES[c].color}">${SPACE_TYPES[c].label}</span>`).join('');
  const name = MODES[id].name();
  setMode(previous);

  return `
  <button type="button" class="mode-card${id === previous ? ' is-selected' : ''}" data-action="pick" data-value="${id}"
          aria-pressed="${id === previous}">
    <span class="mode-card__name">${name}</span>
    <span class="mode-card__text">${description}</span>
    <span class="mode-card__pills">${pills}</span>
  </button>`;
}

export function render(root, app) {
  root.innerHTML = `
  <section class="screen mode">
    <div class="topbar">
      ${backButton('back')}
      <h1>${t('Choose your game', 'Choisis ton jeu')}</h1>
    </div>
    <p class="hint">${t('Same board, same rules: only the questions change.', 'Même plateau, mêmes règles : seules les questions changent.')}</p>

    ${modeCard('digital', t(
      'Questions about the digital world. Answers in English: it’s the English Game!',
      'Questions sur le monde du numérique. Réponses en anglais : c’est l’English Game !'
    ))}
    ${modeCard('general', t(
      'Questions for everyone, in English or in French (FR / EN button on the home screen).',
      'Questions pour tout le monde, en anglais ou en français (bouton FR / EN de l’accueil).'
    ))}
  </section>`;

  bindActions(root, {
    back() {
      app.go('home');
    },
    pick({ value }) {
      app.state.mode = value;
      setMode(value);
      app.save();
      app.go('players');
    }
  });
}
