/* =========================================================
   Écran du tour (maquette Turn)
   « It's [name]'s turn! », barre de progression, choix du type de case.
   Le type de la case est pré-sélectionné grâce à board.json.
   ========================================================= */

import { avatar, gooseImg } from '../goose.js';
import { FINISH, SPACE_TYPES, CATEGORIES, EFFECTS, activeEffects, currentPlayer, nextTurn, spaceTypeAt } from '../game.js';
import { esc, bindActions, ICONS, spaceMark } from '../ui.js';
import { sfx, soundButton } from '../sound.js';
import { t } from '../i18n.js';

// Pour ne jouer le « ding-dong » qu'au début d'un nouveau tour
// (et pas en revenant du classement ou des règles)
let lastTurnKey = '';

// Ordre des boutons de type de case (Battle prend toute la largeur)
const TYPE_BUTTONS = ['web', 'cyber', 'design', 'marketing', 'chance', 'special', 'battle'];

/** Barre de progression avec les oies (réutilisée sur d'autres écrans) */
export function raceTrack(state, activeId) {
  const racers = state.turnOrder.map((id, i) => {
    const p = state.players.find((pl) => pl.id === id);
    const percent = (Math.min(p.position, FINISH) / FINISH).toFixed(4);
    const active = id === activeId;
    return `
    <div class="racer${active ? ' racer--active' : ''}"
         style="left: calc((100% - 40px) * ${percent}); top: ${i % 2 === 0 ? 0 : 18}px">
      ${avatar(p, 40, { active })}
      <span class="racer__space">${p.position}</span>
    </div>`;
  }).join('');

  return `
  <div class="race panel" role="img" aria-label="${t('Race to the finish', 'Course vers l’arrivée')} : ${state.turnOrder
    .map((id) => {
      const p = state.players.find((pl) => pl.id === id);
      return t(`${esc(p.name)} on space ${p.position}`, `${esc(p.name)} sur la case ${p.position}`);
    }).join(', ')}">
    <div class="race__labels" aria-hidden="true">
      <span>START</span><span>${t('RACE TO THE FINISH', 'COURSE À L’ARRIVÉE')}</span><span>FINISH</span>
    </div>
    <div class="race__track" aria-hidden="true">
      <div class="race__line"></div>
      <div class="race__flag"></div>
      ${racers}
    </div>
  </div>`;
}

export function render(root, app) {
  const state = app.state;
  const player = currentPlayer(state);
  const suggested = spaceTypeAt(player.position);
  const napping = player.skipTurns > 0;
  // Retour sur START : seules les 4 catégories sont possibles,
  // et ce sont les autres joueurs qui en choisissent une
  const onStart = player.position <= 0;
  const name = esc(player.name);
  // Plateau 3D dans l'app : l'app sait sur quelle case est l'oie, plus besoin de choisir
  const virtual = state.board === 'virtual';

  // Variables CSS d'un type de case (fond, contour, texte)
  const tileStyle = (info) => `--c: ${info.color}${info.border ? `; --bd: ${info.border}` : ''}${info.text ? `; --fg: ${info.text}` : ''}`;

  const typeButtons = TYPE_BUTTONS.map((type) => {
    const info = SPACE_TYPES[type];
    const selected = type === suggested;
    const disabled = onStart && !CATEGORIES.includes(type);
    const mark = spaceMark(type);
    const text = type === 'battle' ? 'VS · Battle' : (mark ? `${mark} ${info.label}` : info.label);
    return `
    <button type="button" class="type-btn${type === 'battle' ? ' type-btn--battle' : ''}${selected ? ' is-selected' : ''}"
            style="${tileStyle(info)}" data-action="pick" data-type="${type}"
            ${disabled ? 'disabled' : ''} ${selected ? 'aria-describedby="suggestion"' : ''}>${text}</button>`;
  }).join('');

  // Plateau 3D : un seul bouton pour jouer la case (ou, sur START, les 4 catégories)
  function virtualHTML() {
    if (onStart) {
      return `
      <div class="types">
        ${landingHTML()}
        <span class="label">${t('Category for ', 'Catégorie pour ') + name}</span>
        <div class="types__grid">${typeButtons.split('</button>').filter((b) => CATEGORIES.some((c) => b.includes(`data-type="${c}"`))).map((b) => b + '</button>').join('')}</div>
      </div>`;
    }
    const info = SPACE_TYPES[suggested];
    return `
    <div class="types">
      <p class="hint hint--center">${t(`${name}'s goose is on space ${player.position}: <strong>${info.label}</strong>`, `L’oie de ${name} est sur la case ${player.position} : <strong>${info.label}</strong>`)}</p>
      <button type="button" class="type-btn type-btn--play${suggested === 'battle' ? ' type-btn--battle' : ''}" style="${tileStyle(info)}"
              data-action="pick" data-type="${suggested}">${t('PLAY THIS SPACE', 'JOUER LA CASE')} · ${suggested === 'battle' ? 'VS · Battle' : info.label}</button>
    </div>`;
  }

  // Encadré « Ana landed on space 5, a Code space. Tap Code below. »
  function landingHTML() {
    if (onStart) {
      return `
      <div class="landing" id="suggestion">
        <div class="landing__tile"><small>START</small></div>
        <p class="landing__text">
          ${t(`<span class="landing__main">${name} is back on START!</span>
          <strong>Other players: choose a category</strong> for ${name}.
          Chance, Special and Battle are not available on START.`, `<span class="landing__main">${name} retourne sur START !</span>
          <strong>Les autres joueurs choisissent une catégorie</strong> pour ${name}.
          Chance, Special et Battle ne sont pas possibles sur START.`)}
        </p>
      </div>`;
    }
    const info = SPACE_TYPES[suggested];
    return `
    <div class="landing" id="suggestion">
      <div class="landing__tile" style="${tileStyle(info)}"><small>${t('SPACE', 'CASE')}</small>${player.position}</div>
      <p class="landing__text">
        ${t(`<span class="landing__main">${name} is on space ${player.position}: <strong>${info.label}</strong></span>
        Tap <strong>${info.label}</strong> below (it's outlined in white).`, `<span class="landing__main">${name} est sur la case ${player.position} : <strong>${info.label}</strong></span>
        Touche <strong>${info.label}</strong> en dessous (entourée en blanc).`)}
      </p>
    </div>`;
  }

  root.innerHTML = `
  <section class="screen turn">
    <div class="topbar topbar--between">
      <button type="button" class="mini-logo" data-action="home" aria-label="${t('Home', 'Accueil')}">GOOSE JUMPS</button>
      <div class="topbar__actions">
        <button type="button" class="icon-btn icon-btn--yellow" data-action="ranking" aria-label="${t('Leaderboard', 'Classement')}">${ICONS.leaderboard}</button>
        <button type="button" class="icon-btn" data-action="rules" aria-label="${t('Rules', 'Règles')}">?</button>
        ${soundButton()}
      </div>
    </div>

    ${virtual
      ? `<div class="board3d" role="img" aria-label="${t('3D board', 'Plateau 3D')}">
           <button type="button" class="chip board3d__view" data-board-view>${t('WHOLE BOARD', 'TOUT LE PLATEAU')}</button>
         </div>`
      : raceTrack(state, player.id)}

    <div class="turn-banner">
      <div class="turn-banner__avatar">
        ${gooseImg(player.character, 68, { head: true })}
      </div>
      <div class="turn-banner__text">
        <span class="turn-banner__meta">${t('ROUND', 'TOUR')} ${state.round} · ${t('SPACE', 'CASE')} ${player.position}</span>
        <h1 class="${player.name.length > 10 ? 'is-very-long' : player.name.length > 7 ? 'is-long' : ''}">${t(`It's ${esc(player.name)}'s turn!`, `À ${esc(player.name)} de jouer !`)}</h1>
        ${activeEffects(player).length ? `
          <ul class="effect-pills" aria-label="${t('Active cards', 'Cartes gardées')}">
            ${activeEffects(player).map((e) => `<li class="effect-pill" title="${t(EFFECTS[e].text, EFFECTS[e].textFr)}">${EFFECTS[e].label}</li>`).join('')}
          </ul>` : ''}
      </div>
    </div>

    ${napping ? `
      <div class="panel nap">
        <h2>${t('Frozen!', 'Gel !')}</h2>
        <p>${t(`${esc(player.name)} is frozen and skips this turn.`, `${esc(player.name)} passe ce tour à cause du gel.`)}</p>
      </div>
      <div class="spacer"></div>
      <button type="button" class="btn" data-action="skip">${t('NEXT PLAYER', 'JOUEUR SUIVANT')}</button>
    ` : virtual ? virtualHTML() : `
      <div class="types">
        ${landingHTML()}
        <span class="label">${onStart ? t('Category for ', 'Catégorie pour ') + name : t('What colour is your space?', 'Quelle est la couleur de ta case ?')}</span>
        <div class="types__grid">${typeButtons}</div>
        ${onStart ? '' : `<p class="hint types__hint">${t('Goose on another space? Tap the colour of that space instead.', 'Ton oie est sur une autre case ? Touche plutôt la couleur de cette case.')}</p>`}
      </div>
    `}
  </section>`;

  // Nouveau tour : ding-dong (ou ronflement si l'oie fait la sieste)
  const turnKey = JSON.stringify([state.round, state.current, state.players.map((p) => p.position)]);
  if (turnKey !== lastTurnKey) {
    lastTurnKey = turnKey;
    if (napping) sfx.freeze();
    else sfx.turn();
  }

  bindActions(root, {
    home() {
      app.go('home');
    },
    ranking() {
      app.go('ranking', { from: 'turn' });
    },
    rules() {
      app.go('rules', { from: 'turn' });
    },
    pick({ type }) {
      if (type === 'battle') app.go('battle');
      else if (type === 'chance' || type === 'special') app.go('event', { type });
      else app.go('question', { type, start: onStart });
    },
    skip() {
      player.skipTurns -= 1;
      nextTurn(state);
      app.save();
      app.go('turn');
    }
  });

  // ---------- Plateau 3D (chargé seulement si on en a besoin) ----------
  if (!virtual) return undefined;
  const container = root.querySelector('.board3d');
  let unmount = null;
  let left = false;
  import('../board3d.js').then(async (board) => {
    if (left) return;
    if (!board.isSupported()) {
      container.innerHTML = `<p class="hint hint--center board3d__error">${t('3D is not available on this device.', 'La 3D n’est pas disponible sur cet appareil.')}</p>`;
      return;
    }
    unmount = await board.mount(container, app, player.id);
    if (left) unmount();
    // Bouton « tout le plateau » / « suivre »
    const viewButton = container.querySelector('[data-board-view]');
    viewButton.addEventListener('click', () => {
      viewButton.textContent = board.viewLabel(board.toggleOverview());
    });
  }).catch((error) => console.error('3D board:', error));

  // Nettoyage quand on quitte l'écran
  return () => {
    left = true;
    if (unmount) unmount();
  };
}
