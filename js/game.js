import * as THREE from '../vendor/three.module.min.js';
import { createPinballTextures } from './textures.js';
import { PinballAudio } from './audio.js';
import { PinballPostFX } from './postfx.js';
import { NoelPinballTable } from './pinball.js';

const IS_MOBILE = /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent) || window.innerWidth <= 520;
const MAX_DPR = IS_MOBILE ? 1.35 : 1.75;
const BASE_DURATION = 50;
const MAX_BONUS_TIME = 15;

// DOM Elements
const stageEl = document.getElementById('portrait-stage');
const canvas = document.getElementById('game-canvas');
const fxCanvas = document.getElementById('fx-canvas');
const fxCtx = fxCanvas.getContext('2d');

const hudScore = document.getElementById('hud-score');
const hudTree = document.getElementById('hud-tree');
const hudMult = document.getElementById('hud-mult');
const hudCombo = document.getElementById('hud-combo');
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
const btnNudge = document.getElementById('btn-nudge');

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
const statJackpots = document.getElementById('stat-jackpots');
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

const camera = new THREE.PerspectiveCamera(49, 9 / 16, 0.2, 60);
camera.position.set(0, 15.35, 7.85);
camera.lookAt(0, 0.30, -0.56);

const textures = createPinballTextures(renderer);
scene.environment = textures.envMap;

const audio = new PinballAudio();

// ---- 2D PROJECTED WORLD-SPACE IMPACT SHOCKWAVES & SCORE POPUPS ----
const shockwaves = [];
const floatingTexts = [];
const projVec = new THREE.Vector3();

function projectToStage(wx, wz) {
  projVec.set(wx, 0.45, wz).project(camera);
  return {
    x: (projVec.x * 0.5 + 0.5) * stageW,
    y: (-projVec.y * 0.5 + 0.5) * stageH,
  };
}

function spawnHitFX(pos, text = '', color = '#ffe58a', big = false) {
  if (!pos) return;
  const pt = projectToStage(pos.x, pos.z);
  shockwaves.push({ x: pt.x, y: pt.y, r: big ? 12 : 7, maxR: big ? 68 : 38, life: 1, color });
  if (text) {
    floatingTexts.push({ x: pt.x, y: pt.y - 6, text, color, life: 1, big });
  }
}

function renderFxCanvas(dt) {
  fxCtx.clearRect(0, 0, stageW, stageH);

  for (let i = shockwaves.length - 1; i >= 0; i--) {
    const sw = shockwaves[i];
    sw.life -= dt * 3.1;
    if (sw.life <= 0) { shockwaves.splice(i, 1); continue; }
    const rad = sw.r + (1 - sw.life) * sw.maxR;
    fxCtx.save();
    fxCtx.globalAlpha = sw.life * 0.85;
    fxCtx.strokeStyle = sw.color;
    fxCtx.lineWidth = 1.5 + sw.life * 3.2;
    fxCtx.beginPath();
    fxCtx.arc(sw.x, sw.y, rad, 0, Math.PI * 2);
    fxCtx.stroke();
    fxCtx.restore();
  }

  for (let i = floatingTexts.length - 1; i >= 0; i--) {
    const ft = floatingTexts[i];
    ft.life -= dt * 1.45;
    ft.y -= dt * 38;
    if (ft.life <= 0) { floatingTexts.splice(i, 1); continue; }
    fxCtx.save();
    fxCtx.globalAlpha = Math.min(1, ft.life * 1.6);
    fxCtx.font = ft.big ? '900 16px -apple-system, sans-serif' : '800 12.5px -apple-system, sans-serif';
    fxCtx.textAlign = 'center';
    fxCtx.lineWidth = 3.5;
    fxCtx.strokeStyle = 'rgba(20, 8, 5, 0.92)';
    fxCtx.strokeText(ft.text, ft.x, ft.y);
    fxCtx.fillStyle = ft.color;
    fxCtx.fillText(ft.text, ft.x, ft.y);
    fxCtx.restore();
  }
}

// ---- GAME STATE ----
const state = {
  phase: 'ready', // 'ready' | 'playing' | 'reveal'
  score: 0,
  mult: 1,
  maxMult: 1,
  combo: 0,
  comboTimer: 0,
  giftsSmashed: 0,
  jackpotsCracked: 0,
  bonusTimeAdded: 0,
  timeLeft: BASE_DURATION,
  nudgeCooldown: 0,
  hitStop: 0,
  camKick: 0,
  revealAngle: 0,
};

function showToast(text, isFrost = false) {
  const el = document.createElement('div');
  el.className = isFrost ? 'pop-toast frost' : 'pop-toast';
  el.textContent = text;
  toastLayer.appendChild(el);
  setTimeout(() => el.remove(), 1080);
}

function getEffectiveMultiplier() {
  let m = state.mult;
  if (table.giantSnowballTimer > 0) m *= 2;
  if (table.fever > 0.5) m *= 2;
  return Math.min(10, m);
}

function registerComboHit() {
  state.combo++;
  state.comboTimer = 2.4;
}

function addScore(base, bumperBonus = false) {
  const over = bumperBonus && table.overdriveTimer > 0 ? 2 : 1;
  const comboBoost = 1 + Math.min(0.6, state.combo * 0.04);
  const pts = Math.round(base * getEffectiveMultiplier() * over * comboBoost);
  state.score += pts;
  return pts;
}

function awardBonusSeconds(sec = 5) {
  const avail = Math.max(0, MAX_BONUS_TIME - state.bonusTimeAdded);
  const add = Math.min(sec, avail);
  if (add > 0) {
    state.timeLeft += add;
    state.bonusTimeAdded += add;
    return add;
  }
  return 0;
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
  onJoyRollover(idx, allLit, pos) {
    registerComboHit();
    audio.playRollover(idx, allLit);
    if (allLit) {
      state.mult = Math.min(5, state.mult + 1);
      state.maxMult = Math.max(state.maxMult, state.mult);
      const pts = addScore(550);
      const added = awardBonusSeconds(5);
      state.camKick = 0.24;
      state.hitStop = 0.022;
      spawnHitFX(pos, added > 0 ? `J-O-Y! +${added}s` : `J-O-Y ${state.mult}X!`, '#ffe988', true);
      showToast(`★ J-O-Y COMPLETE! ${state.mult}X${added > 0 ? ` +${added}s` : ''} (+${pts}) ★`);
      audio.playSleighFlyby();
    } else {
      const pts = addScore(120);
      const letters = ['J', 'O', 'Y'];
      spawnHitFX(pos, `${letters[idx]} +${pts}`, '#ffe588', false);
    }
  },
  onSnowglobeHit(pos) {
    registerComboHit();
    const pts = addScore(240, true);
    audio.playSnowglobeHit(state.combo);
    state.camKick = 0.18;
    spawnHitFX(pos, `+${pts}`, table.overdriveTimer > 0 ? '#ff9d42' : '#d8f4ff', true);
  },
  onBellHit(pos) {
    registerComboHit();
    const pts = addScore(140, true);
    audio.playBellBumper(state.combo);
    state.camKick = 0.10;
    spawnHitFX(pos, `+${pts}`, table.overdriveTimer > 0 ? '#ff9a40' : '#ffe282', false);
  },
  onSlingshot(pos) {
    registerComboHit();
    const pts = addScore(65);
    audio.playRubberBounce(11);
    spawnHitFX(pos, `+${pts}`, '#ff9472', false);
  },
  onGuardSave(pos) {
    const pts = addScore(150);
    audio.playBellBumper(state.combo + 2);
    spawnHitFX(pos, `GUARD SAVE +${pts}!`, '#ff8892', true);
  },
  onRubberBounce(spd) {
    audio.playRubberBounce(spd);
  },
  onSpinnerClick(pos) {
    const pts = addScore(45);
    audio.playSpinnerTick();
    if (Math.random() < 0.45) spawnHitFX(pos, `+${pts}`, '#ffd6a8', false);
  },
  onCookieDrop(count, allDown, pos) {
    registerComboHit();
    audio.playCookieDrop(count, allDown);
    if (allDown) {
      state.mult = Math.min(5, state.mult + 1);
      state.maxMult = Math.max(state.maxMult, state.mult);
      const pts = addScore(600);
      state.camKick = 0.28;
      state.hitStop = 0.025;
      spawnHitFX(pos, `MULTIBALL! +${pts}`, '#ffe88a', true);
      showToast(`★ COOKIE MULTIBALL! ${state.mult}X (+${pts}) ★`);
      audio.playSleighFlyby();
    } else {
      const pts = addScore(180);
      spawnHitFX(pos, `COOKIE ${count}/3`, '#ffca7a', false);
    }
  },
  onChimneyKickout(pos) {
    registerComboHit();
    audio.playChimneyKickout();
    const pts = addScore(650);
    state.camKick = 0.26;
    state.hitStop = 0.022;
    spawnHitFX(pos, `CHIMNEY +${pts}!`, '#ffae52', true);
    showToast(`🔥 CHIMNEY BLAST +${pts}!`);
  },
  onGiftSmash(powerup, label, pos) {
    registerComboHit();
    state.giftsSmashed++;
    audio.playGiftSmash();
    const pts = addScore(450);
    state.camKick = 0.26;
    state.hitStop = 0.026;
    spawnHitFX(pos, `+${pts}`, powerup === 'snowball' ? '#9be8ff' : '#ffe888', true);
    showToast(label, powerup === 'snowball');
    if (powerup === 'multiball') audio.playSleighFlyby();
  },
  onJackpotHit(hitsDone, cracked, pos) {
    registerComboHit();
    audio.playJackpotHit(hitsDone, cracked);
    if (cracked) {
      state.jackpotsCracked++;
      const pts = addScore(1400);
      const added = awardBonusSeconds(5);
      state.camKick = 0.36;
      state.hitStop = 0.035;
      spawnHitFX(pos, `SUPER JACKPOT +${pts}!`, '#fff098', true);
      showToast(`★ SUPER JACKPOT +${pts}${added > 0 ? ` · +${added}s` : ''}! ★`);
      audio.playSleighFlyby();
    } else {
      const pts = addScore(350);
      state.camKick = 0.18;
      spawnHitFX(pos, `JACKPOT ${hitsDone}/3 · +${pts}`, '#ffe27c', true);
    }
  },
  onTreeLit(pos) {
    state.mult = Math.min(5, state.mult + 1);
    state.maxMult = Math.max(state.maxMult, state.mult);
    const pts = addScore(1000);
    audio.playFinale(true);
    state.camKick = 0.34;
    state.hitStop = 0.030;
    spawnHitFX(pos, `TREE FEVER 2X!`, '#fff09a', true);
    showToast(`★ TREE LIT! JACKPOT BOSS & MULTIBALL! (+${pts}) ★`);
  },
  onDrain() {
    audio.playDrainSave();
    state.mult = Math.max(1, state.mult - 1);
    state.combo = 0;
    state.comboTimer = 0;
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

  fxCanvas.width = Math.round(stageW * dpr);
  fxCanvas.height = Math.round(stageH * dpr);
  fxCtx.setTransform(dpr, 0, 0, dpr, 0, 0);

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
  hudMult.textContent = `${getEffectiveMultiplier()}X`;

  if (state.combo >= 3) {
    hudCombo.classList.remove('hidden');
    hudCombo.textContent = `${state.combo} HIT`;
  } else {
    hudCombo.classList.add('hidden');
  }

  const secs = Math.max(0, Math.ceil(state.timeLeft));
  timerVal.textContent = `${secs}s`;
  const pct = Math.max(0, Math.min(100, (state.timeLeft / BASE_DURATION) * 100));
  timerBar.style.width = `${pct}%`;
  hudTimer.classList.toggle('urgent', secs <= 8 && state.phase === 'playing');
  btnNudge.classList.toggle('cooling', state.nudgeCooldown > 0);

  const badges = [];
  if (table.fever > 0.5) badges.push({ text: '★ FEVER 2X', cls: '' });
  if (table.balls.length > 1) badges.push({ text: `★ ${table.balls.length}-BALL`, cls: '' });
  if (table.giantSnowballTimer > 0) badges.push({ text: `❄ SNOWBALL ${Math.ceil(table.giantSnowballTimer)}s`, cls: 'frost' });
  if (table.overdriveTimer > 0) badges.push({ text: `🔥 OVERDRIVE ${Math.ceil(table.overdriveTimer)}s`, cls: 'ember' });
  if (table.magnetTimer > 0) badges.push({ text: `✦ VORTEX ${Math.ceil(table.magnetTimer)}s`, cls: 'frost' });
  if (table.candyGuardTimer > 0) badges.push({ text: `✦ GUARD ${Math.ceil(table.candyGuardTimer)}s`, cls: '' });

  if (badges.length > 0 && state.phase === 'playing') {
    powerupStrip.classList.remove('hidden');
    powerupStrip.innerHTML = badges.map((b) => `<span class="pw-badge ${b.cls}">${b.text}</span>`).join('');
  } else {
    powerupStrip.classList.add('hidden');
  }
}

function performNudge(dirX = 0) {
  if (state.phase !== 'playing' || state.nudgeCooldown > 0) return;
  audio.ensureContext();
  audio.playNudge();
  table.triggerNudge(dirX);
  state.nudgeCooldown = 1.6;
  state.camKick = 0.22;
  spawnHitFX({ x: -0.46, z: 2.2 }, 'NUDGE!', '#ffe294', false);
}

function startRun() {
  audio.ensureContext();
  audio.setAmbience(true);

  state.phase = 'playing';
  state.score = 0;
  state.mult = 1;
  state.maxMult = 1;
  state.combo = 0;
  state.comboTimer = 0;
  state.giftsSmashed = 0;
  state.jackpotsCracked = 0;
  state.bonusTimeAdded = 0;
  state.timeLeft = BASE_DURATION;
  state.nudgeCooldown = 0;
  state.hitStop = 0;
  state.camKick = 0;

  shockwaves.length = 0;
  floatingTexts.length = 0;
  table.resetForNewRun();

  document.body.classList.remove('state-ready', 'state-reveal');
  document.body.classList.add('state-playing');
  readyPanel.classList.add('hidden');
  revealPanel.classList.add('hidden');
  flipperHints.classList.remove('hidden');

  updateHud();
  updateLaunchButton();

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
  let quip = 'Nice holiday flipper skills — smash mystery crates & J-O-Y lanes for huge combos!';
  if ((state.jackpotsCracked >= 1 && state.score >= 38000) || state.score >= 58000) {
    rank = 'S+';
    headline = 'NOEL PINBALL LEGEND!';
    quip = 'Unbelievable! Santa’s sleigh, snowglobe, and every bell sang in harmony!';
  } else if (state.score >= 16000 || (table.treeLightsLit >= 10 && state.score >= 9500)) {
    rank = 'S';
    headline = 'NOEL GRAND CHAMPION!';
    quip = 'Every bell, gingerbread cookie, and star topper is shining bright!';
  } else if (state.score >= 6500) {
    rank = 'A';
    headline = 'SLEIGH-BELL STAR!';
    quip = 'Sparkling shots across the snowglobe, cookies, and chimney vault!';
  } else if (state.score < 1600) {
    rank = 'C';
    headline = 'WARM-UP ROUND!';
    quip = 'Aim for the glowing Snowglobe, J-O-Y lanes, and right-side cookies!';
  }

  table.showEndingTrophy(rank);
  audio.playFinale(rank === 'S+' || rank === 'S' || rank === 'A');

  revealKicker.textContent = 'CHRISTMAS DAY ARCADE RESULT';
  revealHeadline.textContent = headline;
  revealRank.textContent = rank;
  revealQuip.textContent = quip;

  statScore.textContent = state.score.toLocaleString();
  statTree.textContent = `${table.treeLightsLit}/${table.treeMaxLights}`;
  statGifts.textContent = `${state.giftsSmashed}`;
  statJackpots.textContent = `${state.jackpotsCracked}`;
  state.revealAngle = 0;
}

// ---- DIRECT MULTI-TOUCH LEFT / RIGHT FLIPPER CONTROLS ----
const activePointers = new Map();
const keyState = { left: false, right: false };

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
  if (role === 'plunger') table.launchPlunger();
  else syncFlipperStates();
}
canvas.addEventListener('pointerup', releasePointer);
canvas.addEventListener('pointercancel', releasePointer);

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

btnNudge.addEventListener('pointerdown', (e) => {
  e.preventDefault();
  e.stopPropagation();
  performNudge(0);
});

btnStart.addEventListener('click', startRun);
btnReplay.addEventListener('click', startRun);

btnSound.addEventListener('click', () => {
  audio.ensureContext();
  const muted = audio.toggleMute();
  iconSoundOn.classList.toggle('hidden', muted);
  iconSoundOff.classList.toggle('hidden', !muted);
});

window.addEventListener('keydown', (e) => {
  if (e.repeat) return;
  if (e.code === 'ArrowLeft' || e.code === 'KeyA' || e.code === 'ShiftLeft') {
    keyState.left = true;
    syncFlipperStates();
  } else if (e.code === 'ArrowRight' || e.code === 'KeyD' || e.code === 'ShiftRight') {
    keyState.right = true;
    syncFlipperStates();
  } else if (e.code === 'ArrowUp' || e.code === 'KeyW') {
    performNudge(0);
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

// Initialize table
table.resetForNewRun();

// ---- MAIN LOOP ----
let lastTs = performance.now();
let frameCount = 0;
let slowFrames = 0;

function animate(now) {
  requestAnimationFrame(animate);
  const rawDt = Math.min(0.05, Math.max(0.001, (now - lastTs) / 1000));
  lastTs = now;
  frameCount++;

  if (rawDt > 0.036) {
    slowFrames++;
    if (slowFrames > 45 && !adaptiveReduced) {
      adaptiveReduced = true;
      handleResize();
    }
  } else {
    slowFrames = Math.max(0, slowFrames - 1);
  }

  // Punchy micro hit-stop freeze on massive jackpots / crate smashes!
  let simDt = rawDt;
  if (state.hitStop > 0) {
    state.hitStop = Math.max(0, state.hitStop - rawDt);
    simDt = rawDt * 0.14;
  }

  if (state.phase === 'playing') {
    audio.updateAmbience(rawDt);
    state.nudgeCooldown = Math.max(0, state.nudgeCooldown - rawDt);

    if (state.comboTimer > 0) {
      state.comboTimer -= rawDt;
      if (state.comboTimer <= 0) state.combo = 0;
    }

    state.timeLeft -= rawDt;
    if (state.timeLeft <= 0) {
      state.timeLeft = 0;
      updateHud();
      finishRun();
    } else {
      updateHud();
      updateLaunchButton();
    }
  }

  state.camKick = Math.max(0, state.camKick - rawDt * 1.9);

  if (state.phase === 'reveal') {
    state.revealAngle += rawDt * 0.34;
    const ox = Math.sin(state.revealAngle) * 2.1;
    const oz = 6.4 + Math.cos(state.revealAngle) * 0.7;
    camera.position.lerp(new THREE.Vector3(ox, 10.6, oz), Math.min(1, rawDt * 2.6));
    camera.lookAt(-0.46, 0.55, 0.25);
  } else {
    const kickZ = state.camKick * 0.45;
    const kickY = -state.camKick * 0.22;
    camera.position.lerp(new THREE.Vector3(0, 15.35 + kickY, 7.85 + kickZ), Math.min(1, rawDt * 8));
    camera.lookAt(0, 0.30, -0.56);
  }

  table.update(simDt, state.phase === 'playing');
  renderFxCanvas(rawDt);

  if (frameCount % 2 === 0) {
    renderer.shadowMap.needsUpdate = true;
  }

  const frost = table.giantSnowballTimer > 0 || table.magnetTimer > 0 ? 0.85 : 0;
  const feverGlow = Math.max(table.fever, table.overdriveTimer > 0 ? 0.85 : 0);
  postFX.render(scene, camera, feverGlow, frost, adaptiveReduced);
}

requestAnimationFrame(animate);
