/* =========================================================
   Plateau 3D (Three.js) — pour jouer sans le plateau imprimé
   - Les 44 cases + START + FINISH, dans le même ordre que board.json,
     posées en serpentin (6 cases par rangée).
   - Les oies sont les dessins de l'équipe, debout sur les cases
     (« figurines en carton » qui font toujours face à la caméra).
   - Quand une oie change de case, elle saute de case en case
     (une case à la fois), et la caméra la suit.

   Utilisation (voir js/screens/turn.js) :
     const board = await import('./board3d.js');
     const unmount = board.mount(container, app, activeId);

   Les positions « affichées » sont gardées dans app.state.boardShown :
   à l'arrivée sur l'écran du tour, chaque oie qui a bougé depuis
   la dernière fois saute jusqu'à sa nouvelle case.

   Three.js est dans assets/vendor/ (licence MIT) pour marcher hors-ligne.
   ========================================================= */

import * as THREE from '../assets/vendor/three.module.min.js';
import { data, FINISH, SPACE_TYPES, getMode } from './game.js';
import { character } from './goose.js';
import { getLang, t } from './i18n.js';
import { sfx } from './sound.js';

// ---------- Réglages ----------
const COLS = 6;          // cases par rangée
const GAP_X = 1.25;      // écart entre deux cases d'une rangée
const GAP_Z = 1.4;       // écart entre deux rangées
const TILE = 1;          // taille d'une case
const TILE_HEIGHT = 0.22;
const HOP_MS = 280;      // durée d'un saut d'une case à la suivante
const HOP_HEIGHT = 0.7;  // hauteur des sauts
const GOOSE_SIZE = 1.15; // taille des oies

// Plusieurs oies sur la même case : petits décalages pour qu'on les voie toutes
const OFFSETS = [[0, 0], [-0.24, 0.1], [0.24, 0.1], [-0.24, -0.2], [0.24, -0.2]];

// ---------- Objets gardés d'un affichage à l'autre ----------
let renderer = null;
let scene = null;
let camera = null;
let tilesGroup = null;
let tilesKey = '';         // mode + langue des textes dessinés sur les cases
const geese = new Map();   // id du joueur → { sprite, shadow, character }
let ring = null;           // anneau orange sous l'oie dont c'est le tour
let current = null;        // affichage en cours : { app, container, activeId, … }

/** Le téléphone sait-il afficher de la 3D (WebGL) ? */
export function isSupported() {
  try {
    const canvas = document.createElement('canvas');
    return Boolean(window.WebGLRenderingContext && (canvas.getContext('webgl2') || canvas.getContext('webgl')));
  } catch (error) {
    return false;
  }
}

// ---------- Plateau ----------

/** Position (x, z) du centre de la case n° i : serpentin de 6 cases par rangée */
function tilePosition(i) {
  const row = Math.floor(i / COLS);
  let col = i % COLS;
  if (row % 2 === 1) col = COLS - 1 - col; // une rangée sur deux dans l'autre sens
  return new THREE.Vector3((col - (COLS - 1) / 2) * GAP_X, 0, -row * GAP_Z);
}

// Couleurs lues dans css/tokens.css (comme ça, tout reste synchronisé)
function cssColor(name) {
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim() || '#FFFFFF';
}

// Fond, contour et texte de chaque type de case
function tileColors(type) {
  const ink = cssColor('--ink');
  if (type === 'start' || type === 'finish') return { bg: cssColor('--text'), border: cssColor('--accent'), text: cssColor('--accent') };
  if (type === 'chance') return { bg: cssColor('--chance'), border: cssColor('--chance-border'), text: cssColor('--chance-border') };
  if (type === 'special') return { bg: cssColor('--special'), border: cssColor('--special-border'), text: cssColor('--special-text') };
  if (type === 'battle') return { bg: cssColor('--battle'), border: cssColor('--battle-border'), text: cssColor('--battle-border') };
  return { bg: cssColor(`--${type}`), border: ink, text: ink };
}

function tileLabel(type) {
  if (type === 'start') return 'START';
  if (type === 'finish') return 'FINISH';
  return SPACE_TYPES[type] ? SPACE_TYPES[type].label : '';
}

// Dessine le dessus d'une case (couleur, numéro, nom) dans une petite image
function tileTexture(index, type) {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d');
  const { bg, border, text } = tileColors(type);

  ctx.fillStyle = border;
  ctx.beginPath();
  ctx.roundRect(0, 0, size, size, 40);
  ctx.fill();
  ctx.fillStyle = bg;
  ctx.beginPath();
  ctx.roundRect(16, 16, size - 32, size - 32, 28);
  ctx.fill();

  ctx.fillStyle = text;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  // Numéro en haut à droite (sauf START et FINISH)
  if (type !== 'start' && type !== 'finish') {
    ctx.font = '900 40px Nunito, sans-serif';
    ctx.textAlign = 'right';
    ctx.fillText(String(index), size - 34, 50);
    ctx.textAlign = 'center';
  }

  // Nom de la case, sur une ou deux lignes
  const words = tileLabel(type).split(' ');
  let fontSize = 54;
  ctx.font = `${fontSize}px "Lilita One", sans-serif`;
  const lines = [];
  let line = '';
  words.forEach((word) => {
    const test = line ? `${line} ${word}` : word;
    if (ctx.measureText(test).width > size - 60 && line) {
      lines.push(line);
      line = word;
    } else {
      line = test;
    }
  });
  lines.push(line);
  // Réduit la taille si une ligne reste trop longue
  while (fontSize > 26 && lines.some((l) => ctx.measureText(l).width > size - 50)) {
    fontSize -= 4;
    ctx.font = `${fontSize}px "Lilita One", sans-serif`;
  }
  const lineHeight = fontSize * 1.05;
  const top = size / 2 + 14 - ((lines.length - 1) * lineHeight) / 2;
  lines.forEach((l, i) => ctx.fillText(l, size / 2, top + i * lineHeight));

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}

// (Re)construit les cases : au premier affichage, ou si le mode / la langue a changé
function buildTiles() {
  const key = `${getMode()}-${getLang()}`;
  if (tilesGroup && tilesKey === key) return;
  if (tilesGroup) {
    tilesGroup.traverse((obj) => {
      if (obj.material) [].concat(obj.material).forEach((m) => { if (m.map) m.map.dispose(); m.dispose(); });
      if (obj.geometry) obj.geometry.dispose();
    });
    scene.remove(tilesGroup);
  }
  tilesKey = key;
  tilesGroup = new THREE.Group();
  const box = new THREE.BoxGeometry(TILE, TILE_HEIGHT, TILE);

  data.board.spaces.forEach((type, i) => {
    const { border } = tileColors(type);
    const side = new THREE.MeshLambertMaterial({ color: new THREE.Color(border).multiplyScalar(0.75) });
    const top = new THREE.MeshLambertMaterial({ map: tileTexture(i, type) });
    // Ordre des faces d'une boîte : +x, -x, +y (dessus), -y, +z, -z
    const tile = new THREE.Mesh(box, [side, side, top, side, side, side]);
    tile.position.copy(tilePosition(i));
    tile.position.y = TILE_HEIGHT / 2;
    tilesGroup.add(tile);

    // Petit chemin entre deux cases qui se suivent
    if (i > 0) {
      const a = tilePosition(i - 1);
      const b = tilePosition(i);
      const length = a.distanceTo(b) - TILE * 0.9;
      if (length > 0) {
        const path = new THREE.Mesh(
          new THREE.BoxGeometry(0.18, 0.06, length),
          new THREE.MeshLambertMaterial({ color: cssColor('--surface') })
        );
        path.position.set((a.x + b.x) / 2, 0.03, (a.z + b.z) / 2);
        path.rotation.y = Math.atan2(b.x - a.x, b.z - a.z);
        tilesGroup.add(path);
      }
    }
  });
  scene.add(tilesGroup);
}

// ---------- Scène ----------

function createScene() {
  renderer = new THREE.WebGLRenderer({ antialias: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.domElement.className = 'board3d__canvas';

  scene = new THREE.Scene();
  const bg = new THREE.Color(cssColor('--bg'));
  scene.background = bg;
  scene.fog = new THREE.Fog(bg, 12, 30); // le fond du plateau se perd doucement dans la brume

  camera = new THREE.PerspectiveCamera(45, 1, 0.1, 100);

  scene.add(new THREE.AmbientLight(0xffffff, 1.6));
  const sun = new THREE.DirectionalLight(0xffffff, 1.4);
  sun.position.set(3, 8, 5);
  scene.add(sun);

  // Sol
  const ground = new THREE.Mesh(
    new THREE.PlaneGeometry(40, 40),
    new THREE.MeshLambertMaterial({ color: cssColor('--circle') })
  );
  ground.rotation.x = -Math.PI / 2;
  ground.position.set(0, 0, -5);
  scene.add(ground);

  // Anneau orange sous l'oie dont c'est le tour
  ring = new THREE.Mesh(
    new THREE.RingGeometry(0.3, 0.42, 40),
    new THREE.MeshBasicMaterial({ color: cssColor('--accent') })
  );
  ring.rotation.x = -Math.PI / 2;
  scene.add(ring);
}

// Une oie : image debout (Sprite) + ombre ronde au sol
function createGoose(player) {
  const c = character(player);
  const texture = new THREE.TextureLoader().load(`assets/gooses/${c.id}-solo.webp`, () => wake());
  texture.colorSpace = THREE.SRGBColorSpace;
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: texture, transparent: true }));
  sprite.center.set(0.5, 0.02); // l'image est posée par les pattes
  sprite.scale.set(GOOSE_SIZE, GOOSE_SIZE, 1);

  const shadow = new THREE.Mesh(
    new THREE.CircleGeometry(0.3, 24),
    new THREE.MeshBasicMaterial({ color: cssColor('--ink'), transparent: true, opacity: 0.45, depthWrite: false })
  );
  shadow.rotation.x = -Math.PI / 2;
  scene.add(sprite, shadow);
  return { sprite, shadow, character: c.id };
}

// Ajoute les oies manquantes, retire celles des joueurs partis, met à jour les dessins
function syncGeese(players) {
  const ids = new Set(players.map((p) => p.id));
  geese.forEach((g, id) => {
    if (!ids.has(id) || g.character !== players.find((p) => p.id === id).character) {
      scene.remove(g.sprite, g.shadow);
      g.sprite.material.map.dispose();
      g.sprite.material.dispose();
      geese.delete(id);
    }
  });
  players.forEach((p) => {
    if (!geese.has(p.id)) geese.set(p.id, createGoose(p));
  });
}

// ---------- Animation ----------

// Point où se tient une oie posée sur sa case (avec un décalage s'il y a du monde)
function restingSpot(id) {
  const { app } = current;
  const pos = current.shown[id];
  const here = app.state.turnOrder.filter((pid) => current.shown[pid] === pos && pid !== current.hop?.id);
  const index = Math.max(0, here.indexOf(id));
  const [dx, dz] = OFFSETS[index % OFFSETS.length];
  return tilePosition(pos).add(new THREE.Vector3(dx, TILE_HEIGHT, dz));
}

// Prépare la liste des sauts : chaque oie qui a bougé, l'une après l'autre
function queueMoves() {
  const { app } = current;
  current.queue = [];
  app.state.turnOrder.forEach((id) => {
    const player = app.state.players.find((p) => p.id === id);
    if (!player) return;
    const target = Math.max(0, Math.min(FINISH, player.position));
    if (current.shown[id] === undefined) current.shown[id] = 0;
    if (current.shown[id] !== target) current.queue.push({ id, to: target });
  });
  // L'oie dont c'est le tour bouge en dernier (la caméra finit sur elle)
  current.queue.sort((a, b) => (a.id === current.activeId) - (b.id === current.activeId));
}

function startNextHop(now) {
  const move = current.queue[0];
  if (!move) {
    current.hop = null;
    saveShown();
    return;
  }
  const from = current.shown[move.id];
  const step = move.to > from ? 1 : -1;
  current.hop = { id: move.id, from, to: from + step, start: now };
}

// Garde les positions affichées dans la partie (pour reprendre après un rechargement)
function saveShown() {
  current.app.state.boardShown = { ...current.shown };
  current.app.save();
}

function update(now) {
  // Saut en cours
  if (current.hop) {
    const hop = current.hop;
    const progress = Math.min(1, (now - hop.start) / HOP_MS);
    if (progress >= 1) {
      current.shown[hop.id] = hop.to;
      sfx.hop();
      const move = current.queue[0];
      if (hop.to === move.to) current.queue.shift();
      startNextHop(now);
    }
  } else if (current.queue.length) {
    startNextHop(now);
  }

  // Place chaque oie
  geese.forEach((g, id) => {
    let spot;
    let lift = 0;
    let squash = 1;
    if (current.hop && current.hop.id === id) {
      const hop = current.hop;
      const p = Math.min(1, (now - hop.start) / HOP_MS);
      const a = tilePosition(hop.from);
      const b = tilePosition(hop.to);
      spot = a.lerp(b, p).add(new THREE.Vector3(0, TILE_HEIGHT, 0));
      lift = Math.sin(Math.PI * p) * HOP_HEIGHT;
      squash = p > 0.85 ? 0.9 : 1; // petit écrasement à l'atterrissage
    } else {
      spot = restingSpot(id);
    }
    g.sprite.position.set(spot.x, spot.y + lift, spot.z);
    g.sprite.scale.set(GOOSE_SIZE / squash, GOOSE_SIZE * squash, 1);
    g.shadow.position.set(spot.x, TILE_HEIGHT + 0.012, spot.z + 0.05);
    const shrink = 1 - lift * 0.5;
    g.shadow.scale.set(shrink, shrink, 1);
  });

  // Anneau sous l'oie dont c'est le tour (quand plus rien ne bouge)
  const active = geese.get(current.activeId);
  ring.visible = Boolean(active) && !current.hop && !current.queue.length;
  if (ring.visible) {
    ring.position.set(active.sprite.position.x, TILE_HEIGHT + 0.01, active.sprite.position.z + 0.05);
  }

  // Caméra : suit l'oie qui saute, sinon l'oie dont c'est le tour (ou vue d'ensemble)
  const followId = current.hop ? current.hop.id : current.activeId;
  const follow = geese.get(followId);
  const desiredTarget = new THREE.Vector3();
  const desiredCam = new THREE.Vector3();
  if (current.overview && !current.hop) {
    desiredTarget.set(0, 0, -4.9);
    desiredCam.set(0, 12.5, 4.2);
  } else if (follow) {
    const f = follow.sprite.position;
    // L'oie au centre de l'image, vue un peu de dessus
    desiredTarget.set(f.x, 0.3, f.z - 0.6);
    desiredCam.set(f.x * 0.9, 4.4, f.z + 4.2);
  }
  current.camTarget.lerp(desiredTarget, 0.08);
  camera.position.lerp(desiredCam, 0.08);
  camera.lookAt(current.camTarget);

  return camera.position.distanceTo(desiredCam) > 0.01;
}

let rafId = null;

function loop(now) {
  rafId = null;
  if (!current) return;
  const cameraMoving = update(now);
  renderer.render(scene, camera);
  // On ne redessine que tant que quelque chose bouge (économise la batterie)
  if (cameraMoving || current.hop || current.queue.length) rafId = requestAnimationFrame(loop);
}

function wake() {
  if (current && !rafId) rafId = requestAnimationFrame(loop);
}

function resize() {
  if (!current) return;
  const { clientWidth: w, clientHeight: h } = current.container;
  if (!w || !h) return;
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
}

// ---------- Affichage dans un écran ----------

/**
 * Affiche le plateau dans `container` et lance les sauts des oies qui ont bougé.
 * Renvoie une fonction à appeler quand on quitte l'écran.
 */
export async function mount(container, app, activeId) {
  // Police des cases chargée avant de dessiner leurs noms
  await document.fonts.load('40px "Lilita One"').catch(() => {});
  if (!container.isConnected) return () => {}; // écran déjà quitté entre-temps
  if (!renderer) createScene();
  buildTiles();
  syncGeese(app.state.players);

  const shown = { ...(app.state.boardShown || {}) };
  current = {
    app, container, activeId, shown,
    queue: [], hop: null, overview: false,
    camTarget: new THREE.Vector3(0, 0, -2)
  };
  queueMoves();

  // Caméra directement au-dessus de la première oie à regarder
  const firstId = current.queue.length ? current.queue[0].id : activeId;
  const spot = tilePosition(current.shown[firstId] || 0);
  camera.position.set(spot.x * 0.9, 4.4, spot.z + 4.2);
  current.camTarget.set(spot.x, 0.3, spot.z - 0.6);

  container.appendChild(renderer.domElement);
  resize();
  window.addEventListener('resize', resize);
  wake();

  return () => {
    window.removeEventListener('resize', resize);
    if (rafId) cancelAnimationFrame(rafId);
    rafId = null;
    if (current) {
      // Écran quitté en plein saut : on garde l'endroit atteint
      if (current.hop) current.shown[current.hop.id] = current.hop.from;
      saveShown();
    }
    renderer.domElement.remove();
    current = null;
  };
}

/** Bascule entre « suivre l'oie » et « vue d'ensemble » ; renvoie true si vue d'ensemble */
export function toggleOverview() {
  if (!current) return false;
  current.overview = !current.overview;
  wake();
  return current.overview;
}

/** Texte du bouton de vue, dans la langue choisie */
export function viewLabel(overview) {
  return overview ? t('FOLLOW', 'SUIVRE') : t('WHOLE BOARD', 'TOUT LE PLATEAU');
}
