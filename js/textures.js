import * as THREE from '../vendor/three.module.min.js';

function makeCanvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

function createRng(seed = 1225) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

// 1. Bespoke 1920s Heirloom Painted Wooden Christmas Pinball Playfield (1024 x 1600)!
function createPlayfieldTexture() {
  const w = 1024;
  const h = 1600;
  const c = makeCanvas(w, h);
  const ctx = c.getContext('2d');
  const rng = createRng(2512);

  // Deep varnished emerald-evergreen & warm mahogany lacquered playfield base
  const bg = ctx.createRadialGradient(w * 0.46, h * 0.42, 60, w * 0.48, h * 0.48, h * 0.65);
  bg.addColorStop(0, '#184b36');
  bg.addColorStop(0.52, '#103526');
  bg.addColorStop(0.88, '#0c231a');
  bg.addColorStop(1, '#1a0e0a');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);

  // Subtle vertical lacquered wood grain underneath paint
  for (let i = 0; i < 360; i++) {
    const x = rng() * w;
    ctx.fillStyle = rng() > 0.5 ? 'rgba(255, 224, 166, 0.025)' : 'rgba(0, 0, 0, 0.06)';
    ctx.fillRect(x, 0, 1 + rng() * 3, h);
  }

  // Right Shooter Lane warm walnut channel strip (x from ~880 to 1024)
  const laneGrad = ctx.createLinearGradient(882, 0, 1024, 0);
  laneGrad.addColorStop(0, '#2a140c');
  laneGrad.addColorStop(0.5, '#422013');
  laneGrad.addColorStop(1, '#22100a');
  ctx.fillStyle = laneGrad;
  ctx.fillRect(884, 340, 140, h - 340);

  // Gold filigree outer double pinstripe framing main playfield
  ctx.strokeStyle = '#d9b058';
  ctx.lineWidth = 6;
  ctx.strokeRect(28, 28, 840, h - 56);
  ctx.strokeStyle = 'rgba(243, 211, 134, 0.45)';
  ctx.lineWidth = 2.5;
  ctx.strokeRect(42, 42, 812, h - 84);

  // Vintage Crimson & Gold Snowglobe Halo Ring around Upper-Center Bumper
  const cx = 446;
  const cy = 480;
  const haloG = ctx.createRadialGradient(cx, cy, 40, cx, cy, 220);
  haloG.addColorStop(0, 'rgba(232, 184, 84, 0.28)');
  haloG.addColorStop(0.65, 'rgba(154, 24, 38, 0.24)');
  haloG.addColorStop(1, 'rgba(154, 24, 38, 0)');
  ctx.fillStyle = haloG;
  ctx.beginPath();
  ctx.arc(cx, cy, 220, 0, Math.PI * 2);
  ctx.fill();

  // Ornate Vintage Snowflake Compass Medallion in Center Playfield
  const medY = 890;
  ctx.save();
  ctx.translate(cx, medY);

  // Deep crimson medallion disc with gold notched rim
  ctx.fillStyle = '#6f1421';
  ctx.beginPath();
  ctx.arc(0, 0, 152, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = '#e5bc62';
  ctx.lineWidth = 7;
  ctx.stroke();

  ctx.strokeStyle = 'rgba(248, 224, 158, 0.55)';
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.arc(0, 0, 136, 0, Math.PI * 2);
  ctx.stroke();

  // 8-point gilded snowflake star inside medallion
  ctx.strokeStyle = 'rgba(246, 214, 136, 0.72)';
  ctx.lineWidth = 4;
  for (let i = 0; i < 8; i++) {
    ctx.rotate(Math.PI / 4);
    ctx.beginPath();
    ctx.moveTo(0, -112);
    ctx.lineTo(0, 112);
    ctx.moveTo(-14, -76);
    ctx.lineTo(0, -94);
    ctx.lineTo(14, -76);
    ctx.stroke();
  }

  // Vintage deep-burgundy & antique-gold ribbon banner across medallion (crisp, zero white blow-out!)
  ctx.fillStyle = '#4a0d17';
  ctx.strokeStyle = '#e5bc62';
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.roundRect(-164, -34, 328, 68, 12);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = '#f5d47a';
  ctx.font = 'bold 36px Georgia, serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('NOEL PINBALL', 0, 2);
  ctx.restore();

  // Decorative directional golden guide chevrons pointing to features!
  const drawChevronPath = (x1, y1, x2, y2, color, count = 3) => {
    const dx = x2 - x1;
    const dy = y2 - y1;
    const ang = Math.atan2(dy, dx);
    for (let i = 0; i < count; i++) {
      const u = (i + 0.5) / count;
      const px = x1 + dx * u;
      const py = y1 + dy * u;
      ctx.save();
      ctx.translate(px, py);
      ctx.rotate(ang);
      ctx.fillStyle = color;
      ctx.strokeStyle = '#f5d98a';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.moveTo(20, 0);
      ctx.lineTo(-14, -18);
      ctx.lineTo(-6, 0);
      ctx.lineTo(-14, 18);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }
  };

  // Left Spinner lane guide chevrons
  drawChevronPath(188, 920, 146, 615, '#c82032', 3);
  // Right Gingerbread & Chimney guide chevrons
  drawChevronPath(695, 920, 742, 600, '#e39a28', 3);
  // Top Chimney target chevron
  drawChevronPath(575, 420, 730, 225, '#e85a24', 2);

  // Vintage Ribbon Labels painted cleanly on the wooden board
  const drawLabel = (text, x, y, rot = 0, col = '#f4d996') => {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(rot);
    ctx.fillStyle = 'rgba(20, 9, 7, 0.72)';
    ctx.strokeStyle = '#d8ae56';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.roundRect(-94, -18, 188, 36, 8);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = col;
    ctx.font = 'bold 18px Georgia, serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, 0, 1);
    ctx.restore();
  };

  drawLabel('CANDY SPINNER', 162, 855, -0.10);
  drawLabel('COOKIE BANK', 722, 855, 0.10);
  drawLabel('CHIMNEY VAULT', 648, 405, 0.20, '#ffd27a');
  drawLabel('SNOWGLOBE 2X', cx, 696, 0, '#ffe8a8');

  // Bottom Flipper Apron Zone & Vintage "MERRY BONUS" Crest
  const apronG = ctx.createLinearGradient(0, 1340, 0, h);
  apronG.addColorStop(0, 'rgba(64, 12, 20, 0.0)');
  apronG.addColorStop(0.28, 'rgba(64, 12, 20, 0.85)');
  apronG.addColorStop(1, '#2a0b10');
  ctx.fillStyle = apronG;
  ctx.fillRect(0, 1340, 880, 260);

  // Holly leaf flourishes around bottom corners
  const drawHolly = (hx, hy) => {
    ctx.save();
    ctx.translate(hx, hy);
    ctx.fillStyle = '#1b6e44';
    for (let a = -0.7; a <= 0.7; a += 0.7) {
      ctx.save();
      ctx.rotate(a);
      ctx.beginPath();
      ctx.ellipse(0, -28, 14, 30, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
    ctx.fillStyle = '#d41b2c';
    [[-10, 4], [10, 4], [0, -8]].forEach(([bx, by]) => {
      ctx.beginPath();
      ctx.arc(bx, by, 9, 0, Math.PI * 2);
      ctx.fill();
    });
    ctx.restore();
  };
  drawHolly(116, 1365);
  drawHolly(772, 1365);

  // Subtle gold shooting guide arrows inside plunger lane
  drawChevronPath(954, 1240, 954, 620, '#d8a846', 4);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

// 2. Varnished Victorian Mahogany Wood (Diffuse + Bump)
function createMahoganyTextures() {
  const size = 512;
  const diff = makeCanvas(size, size);
  const ctx = diff.getContext('2d');
  const bump = makeCanvas(size, size);
  const bctx = bump.getContext('2d');
  const rng = createRng(4125);

  const g = ctx.createLinearGradient(0, 0, size, 0);
  g.addColorStop(0, '#36160d');
  g.addColorStop(0.45, '#532415');
  g.addColorStop(0.8, '#411b10');
  g.addColorStop(1, '#2b110a');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);

  bctx.fillStyle = '#808080';
  bctx.fillRect(0, 0, size, size);

  for (let i = 0; i < 380; i++) {
    const y = rng() * size;
    const lw = 1 + rng() * 3.2;
    const light = rng() > 0.45;
    ctx.strokeStyle = light ? 'rgba(136, 72, 38, 0.25)' : 'rgba(18, 6, 3, 0.34)';
    ctx.lineWidth = lw;
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.bezierCurveTo(size * 0.35, y + (rng() - 0.5) * 14, size * 0.7, y + (rng() - 0.5) * 14, size, y);
    ctx.stroke();

    bctx.strokeStyle = light ? 'rgba(155,155,155,0.22)' : 'rgba(95,95,95,0.26)';
    bctx.lineWidth = lw;
    bctx.beginPath();
    bctx.moveTo(0, y);
    bctx.lineTo(size, y);
    bctx.stroke();
  }

  const map = new THREE.CanvasTexture(diff);
  const bumpMap = new THREE.CanvasTexture(bump);
  [map, bumpMap].forEach((t) => {
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(2, 2);
    t.anisotropy = 4;
  });
  map.colorSpace = THREE.SRGBColorSpace;
  return { map, bumpMap };
}

function createBrushedBrassTexture() {
  const c = makeCanvas(256, 256);
  const ctx = c.getContext('2d');
  const rng = createRng(6212);
  const g = ctx.createLinearGradient(0, 0, 256, 256);
  g.addColorStop(0, '#f3d37e');
  g.addColorStop(0.5, '#c69338');
  g.addColorStop(1, '#f6db90');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 256, 256);
  for (let y = 0; y < 256; y += 2) {
    ctx.fillStyle = rng() > 0.5 ? 'rgba(255,250,224,0.11)' : 'rgba(68,42,10,0.11)';
    ctx.fillRect(0, y, 256, 1.4);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createCandyCaneTexture() {
  const c = makeCanvas(128, 128);
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#f4ead8';
  ctx.fillRect(0, 0, 128, 128);
  ctx.strokeStyle = '#c4182a';
  ctx.lineWidth = 20;
  for (let i = -128; i < 256; i += 44) {
    ctx.beginPath();
    ctx.moveTo(i, 0);
    ctx.lineTo(i + 128, 128);
    ctx.stroke();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(2, 2);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createStoneBrickTexture() {
  const c = makeCanvas(256, 256);
  const ctx = c.getContext('2d');
  const rng = createRng(8825);
  ctx.fillStyle = '#201815';
  ctx.fillRect(0, 0, 256, 256);
  for (let r = 0; r < 6; r++) {
    const off = (r % 2) * 32;
    for (let col = -1; col <= 4; col++) {
      const sh = 64 + Math.floor(rng() * 34);
      ctx.fillStyle = `rgb(${sh + 32}, ${sh + 6}, ${sh - 4})`;
      ctx.fillRect(col * 64 + off + 3, r * 42 + 3, 58, 36);
    }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createGiftWrapTexture() {
  const c = makeCanvas(256, 256);
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#a41626';
  ctx.fillRect(0, 0, 256, 256);
  ctx.fillStyle = 'rgba(18, 80, 52, 0.74)';
  for (let i = 0; i < 256; i += 64) {
    ctx.fillRect(i, 0, 24, 256);
    ctx.fillRect(0, i, 256, 24);
  }
  ctx.fillStyle = '#f2cc70';
  for (let i = 10; i < 256; i += 64) {
    ctx.fillRect(i, 0, 4, 256);
    ctx.fillRect(0, i, 256, 4);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createStarSparkTexture() {
  const c = makeCanvas(128, 128);
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(64, 64, 1, 64, 64, 54);
  g.addColorStop(0, 'rgba(255,253,242,1)');
  g.addColorStop(0.26, 'rgba(255,222,138,0.82)');
  g.addColorStop(1, 'rgba(255,190,80,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  ctx.save();
  ctx.translate(64, 64);
  for (let i = 0; i < 2; i++) {
    ctx.rotate(Math.PI / 2);
    const rg = ctx.createLinearGradient(-56, 0, 56, 0);
    rg.addColorStop(0, 'rgba(255,238,180,0)');
    rg.addColorStop(0.5, 'rgba(255,252,235,0.95)');
    rg.addColorStop(1, 'rgba(255,238,180,0)');
    ctx.fillStyle = rg;
    ctx.fillRect(-56, -2.6, 112, 5.2);
  }
  ctx.restore();
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

// Warm Victorian Toyshop Chandelier + Hearth PMREM Environment
function createToyshopEnvMap(renderer) {
  const pmrem = new THREE.PMREMGenerator(renderer);
  const s = new THREE.Scene();
  s.background = new THREE.Color('#140d0b');

  const warmOverhead = new THREE.Mesh(
    new THREE.PlaneGeometry(14, 14),
    new THREE.MeshBasicMaterial({ color: new THREE.Color('#ffe4ad').multiplyScalar(2.2), side: THREE.DoubleSide })
  );
  warmOverhead.rotation.x = Math.PI / 2;
  warmOverhead.position.set(0, 7, 0);
  s.add(warmOverhead);

  const fireSide = new THREE.Mesh(
    new THREE.PlaneGeometry(7, 6),
    new THREE.MeshBasicMaterial({ color: new THREE.Color('#ff9d42').multiplyScalar(2.4), side: THREE.DoubleSide })
  );
  fireSide.position.set(6.5, 2.8, -5);
  fireSide.lookAt(0, 0, 0);
  s.add(fireSide);

  const snowyWin = new THREE.Mesh(
    new THREE.PlaneGeometry(6, 6),
    new THREE.MeshBasicMaterial({ color: new THREE.Color('#96bee8').multiplyScalar(1.5), side: THREE.DoubleSide })
  );
  snowyWin.position.set(-7, 3.4, -2);
  snowyWin.lookAt(0, 0, 0);
  s.add(snowyWin);

  const rt = pmrem.fromScene(s, 0.04);
  pmrem.dispose();
  return rt.texture;
}

// 7. Illuminated Vintage Christmas Backbox Marquee Translite Artwork!
function createMarqueeTexture() {
  const w = 1024;
  const h = 384;
  const c = makeCanvas(w, h);
  const ctx = c.getContext('2d');
  const rng = createRng(1226);

  // Midnight winter sky gradient glowing warm gold near horizon
  const sky = ctx.createLinearGradient(0, 0, 0, h);
  sky.addColorStop(0, '#131d36');
  sky.addColorStop(0.55, '#2b2438');
  sky.addColorStop(1, '#5c241b');
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, w, h);

  // Twinkling winter stars in upper night sky
  for (let i = 0; i < 65; i++) {
    const sx = rng() * w;
    const sy = rng() * h * 0.62;
    const sr = 1.2 + rng() * 2.6;
    ctx.fillStyle = `rgba(255, 240, 195, ${0.45 + rng() * 0.55})`;
    ctx.beginPath();
    ctx.arc(sx, sy, sr, 0, Math.PI * 2);
    ctx.fill();
  }

  // Rolling snowy alpine hills & cozy pine silhouettes along bottom edge
  ctx.fillStyle = '#1b3d2b';
  for (let i = 0; i < 24; i++) {
    const tx = i * 46 + (rng() - 0.5) * 18;
    const th = 58 + rng() * 52;
    ctx.beginPath();
    ctx.moveTo(tx, h - 22 - th);
    ctx.lineTo(tx - 24, h - 22);
    ctx.lineTo(tx + 24, h - 22);
    ctx.closePath();
    ctx.fill();
  }
  ctx.fillStyle = '#cfd8e4';
  ctx.beginPath();
  ctx.moveTo(0, h);
  ctx.quadraticCurveTo(w * 0.25, h - 54, w * 0.52, h - 30);
  ctx.quadraticCurveTo(w * 0.78, h - 6, w, h - 46);
  ctx.lineTo(w, h);
  ctx.closePath();
  ctx.fill();

  // Ornate gilded double border
  ctx.strokeStyle = '#e8c064';
  ctx.lineWidth = 10;
  ctx.strokeRect(16, 16, w - 32, h - 32);
  ctx.strokeStyle = '#9e1928';
  ctx.lineWidth = 4;
  ctx.strokeRect(28, 28, w - 56, h - 56);

  // Glowing golden halo behind marquee title
  const mg = ctx.createRadialGradient(w * 0.5, h * 0.46, 20, w * 0.5, h * 0.46, 360);
  mg.addColorStop(0, 'rgba(255, 212, 112, 0.36)');
  mg.addColorStop(1, 'rgba(255, 180, 70, 0)');
  ctx.fillStyle = mg;
  ctx.fillRect(0, 0, w, h);

  // Classic Vintage Serif Marquee Title
  ctx.fillStyle = '#fff0be';
  ctx.strokeStyle = '#6e111b';
  ctx.lineWidth = 12;
  ctx.font = 'bold 94px Georgia, serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.strokeText('NOEL PINBALL', w * 0.5, h * 0.44);
  ctx.fillText('NOEL PINBALL', w * 0.5, h * 0.44);

  ctx.fillStyle = '#f5d27b';
  ctx.font = 'bold 26px Georgia, serif';
  ctx.fillText('★  CHRISTMAS DAY TOYBOX ARCADE  ★', w * 0.5, h * 0.72);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

export function createPinballTextures(renderer) {
  return {
    playfield: createPlayfieldTexture(),
    marquee: createMarqueeTexture(),
    mahogany: createMahoganyTextures(),
    brass: createBrushedBrassTexture(),
    candyCane: createCandyCaneTexture(),
    stone: createStoneBrickTexture(),
    giftWrap: createGiftWrapTexture(),
    starSpark: createStarSparkTexture(),
    envMap: createToyshopEnvMap(renderer),
  };
}
