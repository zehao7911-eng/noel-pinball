import * as THREE from '../vendor/three.module.min.js';
import { createPinballTextures } from './textures.js';
import { PinballAudio } from './audio.js';
import { PinballPostFX } from './postfx.js';
import { NoelPinballTable } from './pinball.js';

const IS_MOBILE = /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent) || window.innerWidth <= 520;
const MAX_DPR = IS_MOBILE ? 1.35 : 1.75;
const RUN_DURATION = 45;

// DOM Elements
const stageEl = document.getElementById('portrait-stage');
const canvas = document.getElementById('game-canvas');

const hudScore = document.getElementById('hud-score');
const hudTree = document.getElementById('hud-tree');
const hudMult = document.getElementById('hud-mult');
const hudTimer = document.getElementById('hud-timer');
const timerVal = document.getElementById('timer-val');
const timerBar = document.getElementById('timer-bar');
const btnSound = document.getElementById('btn-sound');
const iconSoundOn = document.getElementById('icon-sound-on');
const iconSoundOff = document.getElementById('icon-sound-off');

const powerupStrip = document.getElementById('powerup-strip');
const toastLayer = document.getElementById('toast-layer');
const btnLaunch = document.getElementById('btn-launch');
const flipperHints = document.getElementById('flipper-hints');
const hintLeft = document.getElementById('hint-left');
const hintRight = document.getElementById('hint-right');

const readyPanel = document.getElementById('ready-panel');
const btnStart = document.getElementById('btn-start');

const revealPanel = document.getElementById('reveal-panel');
const revealKicker = document.getElementById('reveal-kicker');
const revealHeadline = document.getElementById('reveal-headline');
const revealRank = document.getElementById('reveal-rank');
const revealQuip = document.getElementById('reveal-quip');
const statScore = document.getElementById('stat-score');
const statTree = document.getElementById('stat-tree');
const statGifts = document.getElementById('stat-gifts');
const statMult = document.getElementById('stat-mult');
const btnReplay = document.getElementById('btn-replay');

// ---- THREE.JS RENDERER & SCENE ----
const renderer = new THREE.WebGLRenderer({
  canvas,
  antialias: !IS_MOBILE,
  powerPreference: 'high-performance',
  alpha: false,
});
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.shadowMap.autoUpdate = false;
renderer.toneMapping = THREE.NoToneMapping;

const scene = new THREE.Scene();
scene.background = new THREE.Color('#140c0a');

const camera = new THREE.PerspectiveCamera(48, 9 / 16, 0.2, 60);
camera.position.set(0, 17.8, 6.6);
camera.lookAt(0, 0, 0.15);

const textures = createPinballTextures(renderer);
scene.environment = textures.envMap;

const audio = new PinballAudio();

// ---- GAME STATE ----
const state = {
  phase: 'ready', // 'ready' | 'playing' | 'reveal'
  score: 0,
  mult: 1,
  maxMult: 1,
  comboHits: 0,
  giftsSmashed: 0,
  timeLeft: RUN_DURATION,
  camKick: 0,
  revealAngle: 0,
};

function showToast(text, isFrost = false) {
  const el = document.createElement('div');
  el.className = isFrost ? 'pop-toast frost' : 'pop-toast';
  el.textContent = text;
  toastLayer.appendChild(el);
  setTimeout(() => el.remove(), 980);
}

function addScore(base) {
  const snowBonus = table.giantSnowballTimer > 0 ? 2 : 1;
  const feverBonus = table.fever > 0.5 ? 2 : 1;
  const pts = Math.round(base * state.mult * snowBonus * feverBonus);
  state.score += pts;
  return pts;
}

const table = new NoelPinballTable(scene, textures, {
  onFlipper() {
    audio.playFlipper();
  },
  onPlungerLaunch(power) {
    audio.playPlungerLaunch(power);
    state.camKick = 0.14;
    updateLaunchButton();
  },
  onSnowglobeHit() {
    state.comboHits++;
    const pts = addScore(250);
    audio.playSnowglobeHit();
    state.camKick = 0.18;
    showToast(`❄ SNOWGLOBE +${pts}!`, true);
  },
  onBellHit() {
    state.comboHits++;
    addScore(150);
    audio.playBellBumper(state.comboHits);
    state.camKick = 0.10;
  },
  onSlingshot() {
    addScore(60);
    audio.playRubberBounce(11);
  },
  onRubberBounce(spd) {
    audio.playRubberBounce(spd);
  },
  onSpinnerClick() {
    addScore(45);
    audio.playSpinnerTick();
  },
  onCookieDrop(count, allDown) {
    audio.playCookieDrop(count, allDown);
    if (allDown) {
      state.mult = Math.min(6, state.mult + 1);
      state.maxMult = Math.max(state.maxMult, state.mult);
      const pts = addScore(600);
      state.camKick = 0.28;
      showToast(`★ COOKIE MULTIBALL! ${state.mult}X (+${pts})`);
    } else {
      const pts = addScore(200);
      showToast(`COOKIE ${count}/3 · +${pts}`);
    }
  },
  onChimneyKickout() {
    audio.playChimneyKickout();
    const pts = addScore(650);
    state.camKick = 0.26;
    showToast(`🔥 CHIMNEY BONUS +${pts}!`);
  },
  onGiftSmash(powerup, label) {
    state.giftsSmashed++;
    audio.playGiftSmash();
    addScore(500);
    state.camKick = 0.25;
    showToast(label, powerup === 'snowball');
  },
  onTreeLit() {
    state.mult = Math.min(6, state.mult + 1);
    state.maxMult = Math.max(state.maxMult, state.mult);
    addScore(1200);
    audio.playFinale(true);
    state.camKick = 0.34;
    showToast('★ TREE LIT! 2X FEVER & MULTIBALL! ★');
  },
  onDrain() {
    audio.playDrainSave();
    state.mult = Math.max(1, state.mult - 1);
    state.comboHits = 0;
    showToast('BALL RELOADED — LAUNCH AGAIN!');
    updateLaunchButton();
  },
});

// IMPORTANT: Declare adaptiveReduced BEFORE handleResize()!
let adaptiveReduced = false;
let postFX = null;
let stageW = 390;
let stageH = 844;

function handleResize() {
  const rect = stageEl.getBoundingClientRect();
  stageW = Math.max(240, Math.round(rect.width));
  stageH = Math.max(320, Math.round(rect.height));
  const dpr = Math.min(window.devicePixelRatio || 1, adaptiveReduced ? 1.1 : MAX_DPR);

  renderer.setPixelRatio(dpr);
  renderer.setSize(stageW, stageH, false);

  const aspect = stageW / stageH;
  camera.aspect = aspect;
  camera.fov = aspect < 0.50 ? 57 : (aspect < 0.58 ? 49 : 45);
  camera.updateProjectionMatrix();

  const rtW = Math.max(2, Math.floor(stageW * dpr));
  const rtH = Math.max(2, Math.floor(stageH * dpr));
  if (!postFX) {
    postFX = new PinballPostFX(renderer, rtW, rtH);
  } else {
    postFX.resize(rtW, rtH);
  }
}

handleResize();
window.addEventListener('resize', handleResize);

function updateLaunchButton() {
  const show = state.phase === 'playing' && table.hasBallInShooter();
  btnLaunch.classList.toggle('hidden', !show);
}

function updateHud() {
  hudScore.textContent = state.score.toLocaleString();
  hudTree.textContent = `TREE ${table.treeLightsLit}/${table.treeMaxLights}`;
  const effMult = state.mult * (table.giantSnowballTimer > 0 ? 2 : 1) * (table.fever > 0.5 ? 2 : 1);
  hudMult.textContent = `${effMult}X`;

  const secs = Math.max(0, Math.ceil(state.timeLeft));
  timerVal.textContent = `${secs}s`;
  const pct = Math.max(0, Math.min(100, (state.timeLeft / RUN_DURATION) * 100));
  timerBar.style.width = `${pct}%`;
  hudTimer.classList.toggle('urgent', secs <= 8 && state.phase === 'playing');

  // Active festive powerup pills
  const badges = [];
  if (table.fever > 0.5) badges.push({ text: '★ TREE FEVER 2X', cls: '' });
  if (table.balls.length > 1) badges.push({ text: `★ ${table.balls.length}-BALL MULTIBALL`, cls: '' });
  if (table.giantSnowballTimer > 0) badges.push({ text: `❄ SNOWBALL ${Math.ceil(table.giantSnowballTimer)}s`, cls: 'frost' });
  if (table.candyGuardTimer > 0) badges.push({ text: `✦ GUARD ${Math.ceil(table.candyGuardTimer)}s`, cls: '' });

  if (badges.length > 0 && state.phase === 'playing') {
    powerupStrip.classList.remove('hidden');
    powerupStrip.innerHTML = badges.map((b) => `<span class="pw-badge ${b.cls}">${b.text}</span>`).join('');
  } else {
    powerupStrip.classList.add('hidden');
  }
}

function startRun() {
  audio.ensureContext();
  audio.setAmbience(true);

  state.phase = 'playing';
  state.score = 0;
  state.mult = 1;
  state.maxMult = 1;
  state.comboHits = 0;
  state.giftsSmashed = 0;
  state.timeLeft = RUN_DURATION;
  state.camKick = 0;

  table.resetForNewRun();

  document.body.classList.remove('state-ready', 'state-reveal');
  document.body.classList.add('state-playing');
  readyPanel.classList.add('hidden');
  revealPanel.classList.add('hidden');
  flipperHints.classList.remove('hidden');

  updateHud();
  updateLaunchButton();

  // Launch the opening golden jingle ball right away for instant open-and-play excitement!
  setTimeout(() => {
    if (state.phase === 'playing' && table.hasBallInShooter()) {
      table.launchPlunger(0.92);
    }
  }, 180);
}

function finishRun() {
  if (state.phase === 'reveal') return;
  state.phase = 'reveal';
  audio.setAmbience(false);
  table.setFlipper('left', false);
  table.setFlipper('right', false);
  hintLeft.classList.remove('active');
  hintRight.classList.remove('active');

  document.body.classList.remove('state-ready', 'state-playing');
  document.body.classList.add('state-reveal');
  btnLaunch.classList.add('hidden');
  flipperHints.classList.add('hidden');
  powerupStrip.classList.add('hidden');
  revealPanel.classList.remove('hidden');

  let rank = 'B';
  let headline = 'FESTIVE RALLY!';
  let quip = 'Nice holiday flipper skills — smash more mystery crates for Multiball!';
  if (state.score >= 8500 || (table.treeLightsLit >= 10 && state.score >= 5500)) {
    rank = 'S';
    headline = 'NOEL GRAND CHAMPION!';
    quip = 'Every bell, gingerbread cookie, and star topper is shining bright!';
  } else if (state.score >= 4200) {
    rank = 'A';
    headline = 'SLEIGH-BELL STAR!';
    quip = 'Sparkling shots across the snowglobe and chimney vault!';
  } else if (state.score < 1200) {
    rank = 'C';
    headline = 'WARM-UP ROUND!';
    quip = 'Aim for the glowing Snowglobe and right-side Gingerbread cookies!';
  }

  table.showEndingTrophy(rank);
  audio.playFinale(rank === 'S' || rank === 'A');

  revealKicker.textContent = 'CHRISTMAS DAY ARCADE RESULT';
  revealHeadline.textContent = headline;
  revealRank.textContent = rank;
  revealQuip.textContent = quip;

  statScore.textContent = state.score.toLocaleString();
  statTree.textContent = `${table.treeLightsLit}/${table.treeMaxLights}`;
  statGifts.textContent = `${state.giftsSmashed}`;
  statMult.textContent = `${state.maxMult}X`;
  state.revealAngle = 0;
}

// ---- DIRECT MULTI-TOUCH LEFT / RIGHT FLIPPER CONTROLS ----
const activePointers = new Map(); // pointerId -> 'left' | 'right' | 'plunger'

function syncFlipperStates() {
  let leftDown = false;
  let rightDown = false;
  for (const role of activePointers.values()) {
    if (role === 'left') leftDown = true;
    if (role === 'right') rightDown = true;
  }
  table.setFlipper('left', leftDown || keyState.left);
  table.setFlipper('right', rightDown || keyState.right);
  hintLeft.classList.toggle('active', leftDown || keyState.left);
  hintRight.classList.toggle('active', rightDown || keyState.right);
}

const keyState = { left: false, right: false };

canvas.addEventListener('pointerdown', (e) => {
  if (state.phase === 'ready') {
    startRun();
    return;
  }
  if (state.phase !== 'playing') return;
  audio.ensureContext();
  canvas.setPointerCapture(e.pointerId);

  const rect = stageEl.getBoundingClientRect();
  const relX = (e.clientX - rect.left) / rect.width;
  const relY = (e.clientY - rect.top) / rect.height;

  // Tapping right shooter lane when ball is waiting charges & launches plunger!
  if (table.hasBallInShooter() && relX > 0.78 && relY > 0.55) {
    activePointers.set(e.pointerId, 'plunger');
    table.setPlungerCharge(true);
    return;
  }

  const side = relX < 0.5 ? 'left' : 'right';
  activePointers.set(e.pointerId, side);
  syncFlipperStates();
});

function releasePointer(e) {
  const role = activePointers.get(e.pointerId);
  if (!role) return;
  activePointers.delete(e.pointerId);
  if (role === 'plunger') {
    table.launchPlunger();
  } else {
    syncFlipperStates();
  }
}
canvas.addEventListener('pointerup', releasePointer);
canvas.addEventListener('pointercancel', releasePointer);

// Tactile Launch Button (Press & hold to charge or simple 1-tap instant fire!)
btnLaunch.addEventListener('pointerdown', (e) => {
  e.preventDefault();
  audio.ensureContext();
  table.setPlungerCharge(true);
});
btnLaunch.addEventListener('pointerup', (e) => {
  e.preventDefault();
  table.launchPlunger();
});
btnLaunch.addEventListener('pointerleave', () => {
  if (table.plungerState.charging) table.launchPlunger();
});

btnStart.addEventListener('click', startRun);
btnReplay.addEventListener('click', startRun);

btnSound.addEventListener('click', () => {
  audio.ensureContext();
  const muted = audio.toggleMute();
  iconSoundOn.classList.toggle('hidden', muted);
  iconSoundOff.classList.toggle('hidden', !muted);
});

// Desktop Keyboard Controls
window.addEventListener('keydown', (e) => {
  if (e.repeat) return;
  if (e.code === 'ArrowLeft' || e.code === 'KeyA' || e.code === 'ShiftLeft') {
    keyState.left = true;
    syncFlipperStates();
  } else if (e.code === 'ArrowRight' || e.code === 'KeyD' || e.code === 'ShiftRight') {
    keyState.right = true;
    syncFlipperStates();
  } else if (e.code === 'Space' || e.code === 'ArrowDown' || e.code === 'Enter') {
    e.preventDefault();
    if (state.phase === 'ready' || state.phase === 'reveal') {
      startRun();
    } else if (table.hasBallInShooter()) {
      table.setPlungerCharge(true);
    }
  }
});

window.addEventListener('keyup', (e) => {
  if (e.code === 'ArrowLeft' || e.code === 'KeyA' || e.code === 'ShiftLeft') {
    keyState.left = false;
    syncFlipperStates();
  } else if (e.code === 'ArrowRight' || e.code === 'KeyD' || e.code === 'ShiftRight') {
    keyState.right = false;
    syncFlipperStates();
  } else if (e.code === 'Space' || e.code === 'ArrowDown') {
    if (state.phase === 'playing' && table.hasBallInShooter()) {
      table.launchPlunger();
    }
  }
});

// Initialize table in ready state
table.resetForNewRun();

// ---- MAIN LOOP ----
let lastTs = performance.now();
let frameCount = 0;
let slowFrames = 0;

function animate(now) {
  requestAnimationFrame(animate);
  const dt = Math.min(0.05, Math.max(0.001, (now - lastTs) / 1000));
  lastTs = now;
  frameCount++;

  if (dt > 0.036) {
    slowFrames++;
    if (slowFrames > 45 && !adaptiveReduced) {
      adaptiveReduced = true;
      handleResize();
    }
  } else {
    slowFrames = Math.max(0, slowFrames - 1);
  }

  if (state.phase === 'playing') {
    audio.updateAmbience(dt);
    state.timeLeft -= dt;
    if (state.timeLeft <= 0) {
      state.timeLeft = 0;
      updateHud();
      finishRun();
    } else {
      updateHud();
      updateLaunchButton();
    }
  }

  state.camKick = Math.max(0, state.camKick - dt * 1.8);

  // Camera framing (dramatic close 3D perspective showing Illuminated Backbox + Full Cabinet!)
  if (state.phase === 'reveal') {
    state.revealAngle += dt * 0.34;
    const ox = Math.sin(state.revealAngle) * 2.1;
    const oz = 6.4 + Math.cos(state.revealAngle) * 0.7;
    camera.position.lerp(new THREE.Vector3(ox, 10.6, oz), Math.min(1, dt * 2.6));
    camera.lookAt(-0.46, 0.55, 0.25);
  } else {
    const kickZ = state.camKick * 0.45;
    const kickY = -state.camKick * 0.22;
    camera.position.lerp(new THREE.Vector3(0, 15.35 + kickY, 7.85 + kickZ), Math.min(1, dt * 8));
    camera.lookAt(0, 0.30, -0.56);
  }

  table.update(dt, state.phase === 'playing');

  if (frameCount % 2 === 0) {
    renderer.shadowMap.needsUpdate = true;
  }

  const frost = table.giantSnowballTimer > 0 ? Math.min(1, table.giantSnowballTimer / 2) : 0;
  postFX.render(scene, camera, table.fever, frost, adaptiveReduced);
}

requestAnimationFrame(animate);
