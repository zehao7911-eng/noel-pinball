import * as THREE from '../vendor/three.module.min.js';

export const BOARD = {
  LEFT: -3.40,
  RIGHT: 3.40,
  MAIN_RIGHT: 2.48,
  DIVIDER_X: 2.56,
  SHOOTER_X: 3.00,
  TOP: -5.70,
  BOTTOM: 5.70,
  CENTER_X: -0.46,
  BALL_R: 0.235,
  SNOWBALL_R: 0.315,
  GRAVITY: 10.8,
  MAX_SPEED: 24.5,
};

function createMiniFireMaterial() {
  return new THREE.ShaderMaterial({
    uniforms: { uTime: { value: 0 }, uBoost: { value: 0 } },
    vertexShader: `
      varying vec2 vUv;
      uniform float uTime;
      void main() {
        vUv = uv;
        vec3 p = position;
        p.x += sin(uTime * 6.8 + p.y * 7.5) * 0.045 * uv.y;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
      }
    `,
    fragmentShader: `
      varying vec2 vUv;
      uniform float uTime;
      uniform float uBoost;
      void main() {
        vec2 uv = vUv;
        float x = (uv.x - 0.5) * 2.0;
        float sway = sin(uv.y * 9.0 - uTime * 7.2) * 0.17 * uv.y;
        float w = mix(0.86, 0.10, pow(uv.y, 0.85));
        float shape = 1.0 - smoothstep(w * 0.35, w, abs(x + sway));
        float fade = smoothstep(1.0, 0.24, uv.y) * smoothstep(0.0, 0.14, uv.y);
        float a = clamp(shape * fade * (1.28 + uBoost * 0.55), 0.0, 1.0);
        if (a < 0.04) discard;
        vec3 col = mix(vec3(0.96, 0.20, 0.04), vec3(1.58, 0.94, 0.34), smoothstep(0.24, 0.86, a));
        gl_FragColor = vec4(col * (1.0 + uBoost * 0.42), a * 0.92);
      }
    `,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
  });
}

function createBowMesh(mat, scale = 1) {
  const g = new THREE.Group();
  const earGeo = new THREE.TorusGeometry(0.11 * scale, 0.038 * scale, 8, 18);
  [-1, 1].forEach((side) => {
    const ear = new THREE.Mesh(earGeo, mat);
    ear.scale.set(1.22, 0.78, 0.55);
    ear.position.set(side * 0.11 * scale, 0.02 * scale, 0);
    ear.rotation.z = side * -0.18;
    g.add(ear);
  });
  const knot = new THREE.Mesh(new THREE.SphereGeometry(0.055 * scale, 10, 8), mat);
  g.add(knot);
  return g;
}

// Sculpted True Tapered Teardrop Pinball Flipper Bat Geometry
function createFlipperBatGeometry(length, rBase, rTip, height) {
  const shape = new THREE.Shape();
  const segs = 12;
  // Base semicircle around (0, 0)
  for (let i = 0; i <= segs; i++) {
    const a = Math.PI * 0.5 + (i / segs) * Math.PI;
    const x = Math.cos(a) * rBase;
    const y = Math.sin(a) * rBase;
    if (i === 0) shape.moveTo(x, y);
    else shape.lineTo(x, y);
  }
  // Tip semicircle around (length, 0)
  for (let i = 0; i <= segs; i++) {
    const a = -Math.PI * 0.5 + (i / segs) * Math.PI;
    shape.lineTo(length + Math.cos(a) * rTip, Math.sin(a) * rTip);
  }
  shape.closePath();
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: height,
    bevelEnabled: true,
    bevelThickness: 0.028,
    bevelSize: 0.022,
    bevelSegments: 2,
  });
  geo.rotateX(-Math.PI / 2);
  geo.translate(0, -height * 0.5, 0);
  return geo;
}

function closestPointOnSegment(px, pz, ax, az, bx, bz) {
  const abx = bx - ax;
  const abz = bz - az;
  const lenSq = abx * abx + abz * abz;
  let t = 0;
  if (lenSq > 1e-6) {
    t = Math.max(0, Math.min(1, ((px - ax) * abx + (pz - az) * abz) / lenSq));
  }
  return { x: ax + abx * t, z: az + abz * t, t };
}

export class NoelPinballTable {
  constructor(scene, textures, callbacks = {}) {
    this.scene = scene;
    this.textures = textures;
    this.cb = callbacks;

    this.root = new THREE.Group();
    this.scene.add(this.root);

    this.time = 0;
    this.fever = 0;
    this.giantSnowballTimer = 0;
    this.candyGuardTimer = 0;
    this.overdriveTimer = 0;
    this.magnetTimer = 0;
    this.treeLightsLit = 0;
    this.treeMaxLights = 10;
    this.nudgeJostle = new THREE.Vector2(0, 0);

    // Physics elements
    this.walls = [];
    this.bumpers = [];
    this.flippers = [];
    this.cookies = [];
    this.joyLanes = [];
    this.balls = [];
    this.particles = [];
    this.flyingDebris = [];

    // Contraptions
    this.plungerState = { pull: 0, charging: false };
    this.plungerGroup = null;
    this.plungerSpring = null;
    this.snowglobeFlakes = null;
    this.snowglobeVortexRing = null;
    this.snowglobeShake = 0;
    this.spinner = { x: -2.58, z: -1.15, halfW: 0.42, angle: 0, vel: 0, mesh: null, accum: 0 };
    this.chimney = { x: 1.40, z: -3.55, r: 0.44, holdBall: null, holdTimer: 0, fireMat: null, fireBoost: 0, light: null };
    this.candyGuard = { x: BOARD.CENTER_X, z: 4.92, r: 0.22, mesh: null, saveLamp: null };
    this.mysteryCrate = null;
    this.crateSpawnTimer = 3.2;
    this.cratePowerupIdx = 0;
    this.jackpotBoss = null;
    this.jackpotCooldown = 0;
    this.treeBulbs = [];
    this.treeStar = null;
    this.treeStarHalo = null;
    this.insertLamps = [];
    this.fairyLights = [];
    this.sleigh = { mesh: null, x: -2.4, dir: 1, boostTimer: 0 };
    this.ambientSnow = null;
    this.trophyGroup = null;

    this._initMaterials();
    this._buildLighting();
    this._buildCabinetAndPlayfield();
    this._buildWallsAndSlingshots();
    this._buildJoyRolloverLanes();
    this._buildFlippersAndPlunger();
    this._buildSnowglobeAndBellBumpers();
    this._buildCandyPinwheelGate();
    this._buildGingerbreadBank();
    this._buildChimneyCottageVault();
    this._buildLightUpChristmasTree();
    this._buildCandyGuardPost();
    this._buildTopBackboxAndSantaSleigh();
    this._buildAmbientPlayfieldSnow();
  }

  _initMaterials() {
    const t = this.textures;
    this.mats = {
      playfield: new THREE.MeshStandardMaterial({ map: t.playfield, roughness: 0.24, metalness: 0.08 }),
      parquet: new THREE.MeshStandardMaterial({ map: t.parquet, roughness: 0.84 }),
      mahogany: new THREE.MeshStandardMaterial({
        map: t.mahogany.map,
        bumpMap: t.mahogany.bumpMap,
        bumpScale: 0.025,
        roughness: 0.35,
        metalness: 0.08,
      }),
      darkWood: new THREE.MeshStandardMaterial({ color: '#220e08', roughness: 0.46, metalness: 0.08 }),
      brass: new THREE.MeshStandardMaterial({ map: t.brass, color: '#f5d47a', roughness: 0.20, metalness: 0.90 }),
      goldBall: new THREE.MeshStandardMaterial({ color: '#ffd872', roughness: 0.12, metalness: 0.95 }),
      silverBall: new THREE.MeshStandardMaterial({ color: '#ebf1f8', roughness: 0.11, metalness: 0.95 }),
      snowBall: new THREE.MeshStandardMaterial({
        color: '#d8f0ff',
        roughness: 0.34,
        metalness: 0.12,
        emissive: '#4284bd',
        emissiveIntensity: 0.36,
      }),
      emberBall: new THREE.MeshStandardMaterial({
        color: '#ffae52',
        roughness: 0.16,
        metalness: 0.78,
        emissive: '#ff5214',
        emissiveIntensity: 0.55,
      }),
      crimson: new THREE.MeshStandardMaterial({ color: '#b81628', roughness: 0.26, metalness: 0.22 }),
      emerald: new THREE.MeshStandardMaterial({ color: '#145a3a', roughness: 0.40, metalness: 0.16 }),
      cream: new THREE.MeshStandardMaterial({ color: '#ead9bc', roughness: 0.42, metalness: 0.04 }),
      icing: new THREE.MeshStandardMaterial({ color: '#f2ece2', roughness: 0.55 }),
      snow: new THREE.MeshStandardMaterial({ color: '#b6c5d8', roughness: 0.96, metalness: 0.02 }),
      pine: new THREE.MeshStandardMaterial({ color: '#14442a', roughness: 0.76 }),
      pineFrost: new THREE.MeshStandardMaterial({ color: '#266040', roughness: 0.72 }),
      berry: new THREE.MeshStandardMaterial({ color: '#cf1828', roughness: 0.22, metalness: 0.14 }),
      candyCane: new THREE.MeshStandardMaterial({ map: t.candyCane, roughness: 0.20, metalness: 0.06 }),
      stone: new THREE.MeshStandardMaterial({ map: t.stone, roughness: 0.86 }),
      giftWrap: new THREE.MeshStandardMaterial({ map: t.giftWrap, roughness: 0.36, metalness: 0.14 }),
      jackpotWrap: new THREE.MeshStandardMaterial({
        map: t.jackpotWrap,
        roughness: 0.28,
        metalness: 0.32,
        emissive: '#8f3a10',
        emissiveIntensity: 0.28,
      }),
      cookie: new THREE.MeshStandardMaterial({ color: '#a55d28', roughness: 0.68 }),
      iron: new THREE.MeshStandardMaterial({ color: '#1b1819', roughness: 0.46, metalness: 0.80 }),
      glass: new THREE.MeshPhysicalMaterial({
        color: '#f2f7ff',
        roughness: 0.04,
        metalness: 0.02,
        transparent: true,
        opacity: 0.23,
        clearcoat: 1.0,
        clearcoatRoughness: 0.04,
        depthWrite: false,
      }),
    };
  }

  _buildLighting() {
    this.hemi = new THREE.HemisphereLight('#ffe9c4', '#24120c', 0.96);
    this.scene.add(this.hemi);

    this.keyLight = new THREE.DirectionalLight('#ffefd0', 1.56);
    this.keyLight.position.set(4.5, 14.0, 5.5);
    this.keyLight.castShadow = true;
    this.keyLight.shadow.mapSize.set(1024, 1024);
    this.keyLight.shadow.camera.near = 2;
    this.keyLight.shadow.camera.far = 28;
    const d = 7.6;
    this.keyLight.shadow.camera.left = -d;
    this.keyLight.shadow.camera.right = d;
    this.keyLight.shadow.camera.top = d;
    this.keyLight.shadow.camera.bottom = -d;
    this.keyLight.shadow.bias = -0.0005;
    this.scene.add(this.keyLight);

    this.rimLight = new THREE.DirectionalLight('#a6c9f2', 0.56);
    this.rimLight.position.set(-6, 7, -4);
    this.scene.add(this.rimLight);

    this.centerWarm = new THREE.PointLight('#ffd688', 0.72, 11.5, 1.6);
    this.centerWarm.position.set(-1.3, 3.6, 0.9);
    this.scene.add(this.centerWarm);
  }

  _buildCabinetAndPlayfield() {
    // Cozy Toyshop Dark Parquet Floor backdrop surrounding cabinet
    const workbench = new THREE.Mesh(new THREE.PlaneGeometry(28, 32), this.mats.parquet);
    workbench.rotation.x = -Math.PI / 2;
    workbench.position.y = -0.65;
    this.root.add(workbench);

    // Main Lacquered Wooden Playfield Surface (6.80 x 11.40)
    const board = new THREE.Mesh(new THREE.BoxGeometry(6.84, 0.30, 11.44), this.mats.playfield);
    board.position.set(0, -0.15, 0);
    board.receiveShadow = true;
    this.root.add(board);

    // Carved Victorian Mahogany Outer Cabinet Walls + Stepped Brass Moldings
    const wallH = 0.92;
    const wallY = 0.24;
    const leftWall = new THREE.Mesh(new THREE.BoxGeometry(0.42, wallH, 12.24), this.mats.mahogany);
    leftWall.position.set(BOARD.LEFT - 0.21, wallY, 0);
    leftWall.castShadow = true;
    leftWall.receiveShadow = true;

    const rightWall = new THREE.Mesh(new THREE.BoxGeometry(0.42, wallH, 12.24), this.mats.mahogany);
    rightWall.position.set(BOARD.RIGHT + 0.21, wallY, 0);
    rightWall.castShadow = true;
    rightWall.receiveShadow = true;

    const topWall = new THREE.Mesh(new THREE.BoxGeometry(7.66, wallH + 0.28, 0.48), this.mats.mahogany);
    topWall.position.set(0, wallY + 0.14, BOARD.TOP - 0.22);
    topWall.castShadow = true;

    const bottomWall = new THREE.Mesh(new THREE.BoxGeometry(7.66, wallH * 0.72, 0.48), this.mats.mahogany);
    bottomWall.position.set(0, wallY - 0.12, BOARD.BOTTOM + 0.22);
    bottomWall.castShadow = true;

    this.root.add(leftWall, rightWall, topWall, bottomWall);

    // Brushed Brass Top Rail Trim, Rivets & Corner Finials
    [BOARD.LEFT - 0.21, BOARD.RIGHT + 0.21].forEach((rx) => {
      const strip = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.065, 12.28), this.mats.brass);
      strip.position.set(rx, wallY + wallH * 0.5 + 0.02, 0);
      this.root.add(strip);
      for (let rz = -5.0; rz <= 5.0; rz += 2.0) {
        const rivet = new THREE.Mesh(new THREE.SphereGeometry(0.055, 8, 6), this.mats.brass);
        rivet.position.set(rx, wallY + wallH * 0.5 + 0.055, rz);
        this.root.add(rivet);
      }
    });
    [[-3.62, -5.92], [3.62, -5.92], [-3.62, 5.92], [3.62, 5.92]].forEach(([cx, cz]) => {
      const finial = new THREE.Mesh(new THREE.SphereGeometry(0.165, 14, 12), this.mats.brass);
      finial.position.set(cx, wallY + wallH * 0.5 + 0.05, cz);
      this.root.add(finial);
    });

    // Sculpted Brass Divider Wall separating right shooter lane
    const divLen = 8.40;
    const div = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.52, divLen), this.mats.brass);
    div.position.set(BOARD.DIVIDER_X, 0.26, 1.35);
    div.castShadow = true;
    this.root.add(div);
    const divCap = new THREE.Mesh(new THREE.SphereGeometry(0.105, 12, 10), this.mats.brass);
    divCap.position.set(BOARD.DIVIDER_X, 0.52, -2.85);
    this.root.add(divCap);

    // Ornate Bottom Apron Shields flanking center drain with embossed brass holly clusters!
    const buildApronCorner = (pts, hollyX) => {
      const shape = new THREE.Shape();
      shape.moveTo(pts[0][0], -pts[0][1]);
      for (let i = 1; i < pts.length; i++) shape.lineTo(pts[i][0], -pts[i][1]);
      shape.closePath();
      const geo = new THREE.ExtrudeGeometry(shape, { depth: 0.40, bevelEnabled: true, bevelThickness: 0.035, bevelSize: 0.035, bevelSegments: 2 });
      geo.rotateX(-Math.PI / 2);
      const mesh = new THREE.Mesh(geo, this.mats.mahogany);
      mesh.position.y = 0.02;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      this.root.add(mesh);

      // Decorative 3D brass-rimmed crimson holly cluster mounted on apron
      for (let b = 0; b < 3; b++) {
        const a = (b / 3) * Math.PI * 2;
        const berry = new THREE.Mesh(new THREE.SphereGeometry(0.065, 10, 8), this.mats.berry);
        berry.position.set(hollyX + Math.cos(a) * 0.075, 0.46, 4.92 + Math.sin(a) * 0.075);
        this.root.add(berry);
      }
      [-0.24, 0.24].forEach((ox) => {
        const leaf = new THREE.Mesh(new THREE.ConeGeometry(0.10, 0.28, 4), this.mats.emerald);
        leaf.rotation.x = Math.PI / 2;
        leaf.rotation.z = ox > 0 ? -0.9 : 0.9;
        leaf.position.set(hollyX + ox * 0.7, 0.44, 4.92);
        this.root.add(leaf);
      });
    };
    buildApronCorner([[-3.40, 3.12], [-1.94, 4.22], [-1.94, 5.68], [-3.40, 5.68]], -2.72);
    buildApronCorner([[2.48, 3.12], [1.02, 4.22], [1.02, 5.68], [2.48, 5.68]], 1.78);

    // Glowing Recessed Playfield Insert Lamps
    const lampSpots = [
      { x: -0.46, z: 0.56, col: '#ffd966' },
      { x: -1.10, z: -0.02, col: '#4be894' },
      { x:  0.18, z: -0.02, col: '#4be894' },
      { x: -2.58, z: 0.25, col: '#ffd966' },
      { x:  1.56, z: 0.35, col: '#ffae44' },
    ];
    lampSpots.forEach((ls, idx) => {
      const mat = new THREE.MeshBasicMaterial({ color: ls.col, transparent: true, opacity: 0.55 });
      const disc = new THREE.Mesh(new THREE.CircleGeometry(0.16, 18), mat);
      disc.rotation.x = -Math.PI / 2;
      disc.position.set(ls.x, 0.012, ls.z);
      this.root.add(disc);
      this.insertLamps.push({ mat, phase: idx * 1.1 });
    });
  }

  _addWall(ax, az, bx, bz, bounce = 0.68, kind = 'wall', visibleRail = false) {
    this.walls.push({ ax, az, bx, bz, bounce, kind });
    if (visibleRail) {
      const dx = bx - ax;
      const dz = bz - az;
      const len = Math.hypot(dx, dz);
      const rail = new THREE.Mesh(
        new THREE.CylinderGeometry(0.056, 0.056, len, 10),
        kind === 'slingshot' ? this.mats.crimson : this.mats.brass
      );
      rail.rotation.z = Math.PI / 2;
      rail.rotation.y = -Math.atan2(dz, dx);
      rail.position.set((ax + bx) * 0.5, 0.24, (az + bz) * 0.5);
      rail.castShadow = true;
      this.root.add(rail);
    }
  }

  _buildWallsAndSlingshots() {
    // Smooth 18-segment Curved Brass Wireform Top Arch!
    const archCx = 0;
    const archCz = -2.35;
    const archRx = 3.40;
    const archRz = 3.30;
    const segs = 18;
    const archPts = [];
    const curvePts = [];
    for (let i = 0; i <= segs; i++) {
      const ang = Math.PI + (i / segs) * Math.PI;
      const px = archCx + Math.cos(ang) * archRx;
      const pz = archCz + Math.sin(ang) * archRz;
      archPts.push({ x: px, z: pz });
      curvePts.push(new THREE.Vector3(px, 0.28, pz));
    }
    for (let i = 0; i < segs; i++) {
      this._addWall(archPts[i].x, archPts[i].z, archPts[i + 1].x, archPts[i + 1].z, 0.72, 'arch', false);
    }
    // Gleaming Continuous Curved Brass Tube Arch (double-stacked wireform!)
    const archCurve = new THREE.CatmullRomCurve3(curvePts);
    const tubeLow = new THREE.Mesh(new THREE.TubeGeometry(archCurve, 44, 0.055, 10, false), this.mats.brass);
    tubeLow.castShadow = true;
    const tubeHigh = new THREE.Mesh(new THREE.TubeGeometry(archCurve, 44, 0.036, 8, false), this.mats.brass);
    tubeHigh.position.y = 0.22;
    this.root.add(tubeLow, tubeHigh);

    // Outer Left/Right walls & Shooter Lane divider
    this._addWall(BOARD.LEFT, -2.35, BOARD.LEFT, BOARD.BOTTOM, 0.65, 'wall');
    this._addWall(BOARD.RIGHT, -2.35, BOARD.RIGHT, BOARD.BOTTOM, 0.65, 'wall');
    this._addWall(BOARD.DIVIDER_X, -2.85, BOARD.DIVIDER_X, BOARD.BOTTOM, 0.62, 'divider');

    // Lower Inlane Wireform Feeders
    this._addWall(BOARD.LEFT, 3.12, -1.92, 4.20, 0.52, 'inlane', true);
    this._addWall(BOARD.MAIN_RIGHT, 3.12, 1.00, 4.20, 0.52, 'inlane', true);

    // Ornate Twin Festive Slingshot Kickers (crimson velvet + brass diamond + glowing trim!)
    const buildSlingshot = (pts) => {
      this._addWall(pts[0][0], pts[0][1], pts[1][0], pts[1][1], 1.42, 'slingshot', true);
      this._addWall(pts[1][0], pts[1][1], pts[2][0], pts[2][1], 0.65, 'wall', true);
      this._addWall(pts[2][0], pts[2][1], pts[0][0], pts[0][1], 0.65, 'wall', true);

      const shape = new THREE.Shape();
      shape.moveTo(pts[0][0], -pts[0][1]);
      shape.lineTo(pts[1][0], -pts[1][1]);
      shape.lineTo(pts[2][0], -pts[2][1]);
      shape.closePath();
      const capGeo = new THREE.ExtrudeGeometry(shape, { depth: 0.16, bevelEnabled: true, bevelThickness: 0.025, bevelSize: 0.025, bevelSegments: 2 });
      capGeo.rotateX(-Math.PI / 2);
      const cap = new THREE.Mesh(capGeo, this.mats.crimson);
      cap.position.y = 0.24;
      cap.castShadow = true;
      this.root.add(cap);

      const cx = (pts[0][0] + pts[1][0] + pts[2][0]) / 3;
      const cz = (pts[0][1] + pts[1][1] + pts[2][1]) / 3;
      const emblem = new THREE.Mesh(new THREE.OctahedronGeometry(0.16, 0), this.mats.brass);
      emblem.scale.set(1, 0.38, 1);
      emblem.position.set(cx, 0.46, cz);
      this.root.add(emblem);

      pts.forEach(([px, pz]) => {
        const post = new THREE.Mesh(new THREE.CylinderGeometry(0.105, 0.12, 0.50, 14), this.mats.brass);
        post.position.set(px, 0.25, pz);
        post.castShadow = true;
        this.root.add(post);
        const capBall = new THREE.Mesh(new THREE.SphereGeometry(0.095, 10, 8), this.mats.crimson);
        capBall.position.set(px, 0.52, pz);
        this.root.add(capBall);
      });
    };

    buildSlingshot([[-2.62, 1.85], [-1.72, 3.15], [-2.78, 2.86]]);
    buildSlingshot([[1.70, 1.85], [0.80, 3.15], [1.86, 2.86]]);

    // Guide bumper post beside left pinwheel lane
    const guidePost = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.14, 0.54, 14), this.mats.brass);
    guidePost.position.set(-2.06, 0.27, -1.85);
    guidePost.castShadow = true;
    this.root.add(guidePost);
    this.bumpers.push({ x: -2.06, z: -1.85, r: 0.16, kick: 5.5, kind: 'post', mesh: guidePost, halo: null, pulse: 0 });
  }

  // ---- NEW CONTRAPTION #8: UPPER-CENTER "J - O - Y" 3-LANE ROLLOVER STAR GATES! ----
  _buildJoyRolloverLanes() {
    const laneXs = [-1.14, -0.46, 0.22];
    const laneZ = -3.65;
    const finXs = [-1.48, -0.80, -0.12, 0.56];

    // 4 Sleek Brass Divider Fins forming 3 Rollover Lanes!
    finXs.forEach((fx) => {
      const fin = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.36, 0.72), this.mats.brass);
      fin.position.set(fx, 0.18, laneZ);
      fin.castShadow = true;
      this.root.add(fin);
      const capA = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, 0.42, 10), this.mats.crimson);
      capA.position.set(fx, 0.21, laneZ - 0.36);
      const capB = capA.clone();
      capB.position.z = laneZ + 0.36;
      this.root.add(capA, capB);
      this._addWall(fx, laneZ - 0.36, fx, laneZ + 0.36, 0.62, 'wall');
    });

    // 3 Glowing Star Floor Rollover Lamps (J, O, Y)
    laneXs.forEach((lx, idx) => {
      const mat = new THREE.MeshBasicMaterial({ color: '#ffda66', transparent: true, opacity: 0.24 });
      const lamp = new THREE.Mesh(new THREE.CircleGeometry(0.21, 6), mat);
      lamp.rotation.x = -Math.PI / 2;
      lamp.position.set(lx, 0.015, laneZ);
      this.root.add(lamp);

      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.21, 0.02, 8, 18), this.mats.brass);
      ring.rotation.x = Math.PI / 2;
      ring.position.set(lx, 0.018, laneZ);
      this.root.add(ring);

      this.joyLanes.push({
        idx,
        x: lx,
        z: laneZ,
        lit: false,
        cooldown: 0,
        mat,
      });
    });
  }

  // Classic Pinball Flipper Lane-Change: shifts lit J-O-Y lights left/right on flipper press!
  shiftJoyLanes(dir = 1) {
    if (this.joyLanes.length !== 3) return;
    const prev = this.joyLanes.map((l) => l.lit);
    if (prev.every((v) => !v) || prev.every((v) => v)) return;
    if (dir > 0) {
      this.joyLanes[0].lit = prev[2];
      this.joyLanes[1].lit = prev[0];
      this.joyLanes[2].lit = prev[1];
    } else {
      this.joyLanes[0].lit = prev[1];
      this.joyLanes[1].lit = prev[2];
      this.joyLanes[2].lit = prev[0];
    }
    this._syncJoyVisuals();
  }

  _syncJoyVisuals() {
    this.joyLanes.forEach((l) => {
      l.mat.opacity = l.lit ? 0.96 : 0.22;
      l.mat.color.set(l.lit ? '#ffe88a' : '#8a6b3a');
    });
  }

  _buildFlippersAndPlunger() {
    // True Sculpted Teardrop Tapered Pinball Flippers with Crimson Rubber Wrap & Brass Spine!
    const length = 1.12;
    const batGeo = createFlipperBatGeometry(length, 0.165, 0.105, 0.32);
    const inlayGeo = createFlipperBatGeometry(length - 0.08, 0.10, 0.055, 0.05);

    const makeFlipper = (side, px, pz, restAngle, upAngle) => {
      const g = new THREE.Group();
      g.position.set(px, 0.21, pz);

      const bat = new THREE.Mesh(batGeo, this.mats.crimson);
      bat.castShadow = true;
      g.add(bat);

      const inlay = new THREE.Mesh(inlayGeo, this.mats.brass);
      inlay.position.set(0.04, 0.18, 0);
      g.add(inlay);

      const pivotCap = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.145, 0.42, 16), this.mats.brass);
      pivotCap.position.y = 0.02;
      pivotCap.castShadow = true;
      g.add(pivotCap);

      this.root.add(g);

      const f = {
        side,
        px,
        pz,
        length,
        rBase: 0.165,
        rTip: 0.108,
        restAngle,
        upAngle,
        angle: restAngle,
        prevAngle: restAngle,
        angVel: 0,
        pressed: false,
        mesh: g,
      };
      g.rotation.y = -restAngle;
      return f;
    };

    this.flippers.push(makeFlipper('left', -1.92, 4.20, 0.44, -0.56));
    this.flippers.push(makeFlipper('right', 1.00, 4.20, Math.PI - 0.44, Math.PI + 0.56));

    // Coiled Brass Spring Plunger in the Right Shooter Lane
    const pg = new THREE.Group();
    pg.position.set(BOARD.SHOOTER_X, 0.24, 4.72);

    const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 1.55, 12), this.mats.brass);
    rod.rotation.x = Math.PI / 2;
    rod.position.z = 0.72;
    pg.add(rod);

    const tip = new THREE.Mesh(new THREE.CylinderGeometry(0.21, 0.18, 0.16, 16), this.mats.crimson);
    tip.rotation.x = Math.PI / 2;
    tip.castShadow = true;
    pg.add(tip);

    const knob = new THREE.Mesh(new THREE.SphereGeometry(0.20, 14, 12), this.mats.brass);
    knob.position.z = 1.48;
    pg.add(knob);

    const springGroup = new THREE.Group();
    for (let i = 0; i < 6; i++) {
      const coil = new THREE.Mesh(new THREE.TorusGeometry(0.145, 0.028, 8, 16), this.mats.brass);
      coil.position.z = 0.20 + i * 0.15;
      springGroup.add(coil);
    }
    pg.add(springGroup);

    this.root.add(pg);
    this.plungerGroup = pg;
    this.plungerSpring = springGroup;
  }

  _buildSnowglobeAndBellBumpers() {
    // 1. CENTERPIECE ILLUMINATED 3D CRYSTAL SNOWGLOBE BUMPER (-0.46, -1.78)
    const sg = new THREE.Group();
    sg.position.set(BOARD.CENTER_X, 0, -1.78);

    const sgBase = new THREE.Mesh(new THREE.CylinderGeometry(0.56, 0.62, 0.22, 26), this.mats.crimson);
    sgBase.position.y = 0.11;
    sgBase.castShadow = true;
    sg.add(sgBase);

    const sgCollar = new THREE.Mesh(new THREE.TorusGeometry(0.57, 0.055, 10, 28), this.mats.brass);
    sgCollar.rotation.x = Math.PI / 2;
    sgCollar.position.y = 0.22;
    sg.add(sgCollar);

    const sgSnow = new THREE.Mesh(new THREE.CylinderGeometry(0.46, 0.48, 0.08, 22), this.mats.snow);
    sgSnow.position.y = 0.24;
    sg.add(sgSnow);

    const miniTree = new THREE.Group();
    miniTree.position.set(-0.14, 0.0, -0.04);
    [
      { r: 0.22, h: 0.30, y: 0.42, mat: this.mats.pine },
      { r: 0.16, h: 0.26, y: 0.60, mat: this.mats.pineFrost },
      { r: 0.10, h: 0.20, y: 0.76, mat: this.mats.pine },
    ].forEach((tier, tIdx) => {
      const cone = new THREE.Mesh(new THREE.ConeGeometry(tier.r, tier.h, 8), tier.mat);
      cone.position.y = tier.y;
      miniTree.add(cone);
      for (let b = 0; b < 3; b++) {
        const ang = (b / 3) * Math.PI * 2 + tIdx;
        const bauble = new THREE.Mesh(
          new THREE.SphereGeometry(0.032, 8, 8),
          (b + tIdx) % 2 === 0 ? this.mats.berry : this.mats.brass
        );
        bauble.position.set(Math.cos(ang) * tier.r * 0.85, tier.y - 0.06, Math.sin(ang) * tier.r * 0.85);
        miniTree.add(bauble);
      }
    });
    const sgStar = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.062, 0),
      new THREE.MeshBasicMaterial({ color: new THREE.Color('#ffe890').multiplyScalar(1.65) })
    );
    sgStar.position.y = 0.90;
    miniTree.add(sgStar);
    sg.add(miniTree);

    // Tiny glowing crimson alpine cottage inside snowglobe
    const cabin = new THREE.Mesh(new THREE.BoxGeometry(0.20, 0.18, 0.18), this.mats.crimson);
    cabin.position.set(0.18, 0.37, 0.08);
    sg.add(cabin);
    const roof = new THREE.Mesh(new THREE.ConeGeometry(0.17, 0.14, 4), this.mats.snow);
    roof.rotation.y = Math.PI / 4;
    roof.position.set(0.18, 0.52, 0.08);
    sg.add(roof);

    const fCount = 30;
    const fPos = new Float32Array(fCount * 3);
    const fData = [];
    for (let i = 0; i < fCount; i++) {
      const rad = 0.10 + Math.random() * 0.34;
      const ang = Math.random() * Math.PI * 2;
      const y = 0.34 + Math.random() * 0.64;
      fPos[i * 3 + 0] = Math.cos(ang) * rad;
      fPos[i * 3 + 1] = y;
      fPos[i * 3 + 2] = Math.sin(ang) * rad;
      fData.push({ rad, ang, y, spd: 0.9 + Math.random() * 1.2 });
    }
    const fGeo = new THREE.BufferGeometry();
    fGeo.setAttribute('position', new THREE.BufferAttribute(fPos, 3));
    const flakes = new THREE.Points(fGeo, new THREE.PointsMaterial({ color: '#ffffff', size: 0.055, transparent: true, opacity: 0.92 }));
    flakes.userData.data = fData;
    sg.add(flakes);
    this.snowglobeFlakes = flakes;

    const dome = new THREE.Mesh(new THREE.SphereGeometry(0.56, 26, 20), this.mats.glass);
    dome.position.y = 0.64;
    sg.add(dome);

    const sgHaloMat = new THREE.MeshBasicMaterial({ color: '#ffd966', transparent: true, opacity: 0.52, blending: THREE.AdditiveBlending, depthWrite: false });
    const sgHalo = new THREE.Mesh(new THREE.RingGeometry(0.60, 0.78, 32), sgHaloMat);
    sgHalo.rotation.x = -Math.PI / 2;
    sgHalo.position.y = 0.018;
    sg.add(sgHalo);

    // Magnetic Vortex Energy Ring (only visible during Snowglobe Vortex powerup!)
    const vMat = new THREE.MeshBasicMaterial({ color: '#86e8ff', transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false });
    const vRing = new THREE.Mesh(new THREE.RingGeometry(0.95, 1.15, 36), vMat);
    vRing.rotation.x = -Math.PI / 2;
    vRing.position.y = 0.03;
    sg.add(vRing);
    this.snowglobeVortexRing = vRing;

    this.root.add(sg);
    this.bumpers.push({ x: BOARD.CENTER_X, z: -1.78, r: 0.62, kick: 11.4, kind: 'snowglobe', mesh: sg, halo: sgHaloMat, pulse: 0 });

    // 2. MUSEUM-GRADE TWIN SLEIGH-BELL POP BUMPERS (Multi-tier brass crown + glowing jewel skirt!)
    const bellSpots = [
      { x: -1.66, z: -0.52, col: '#55ee9c' },
      { x:  0.76, z: -0.52, col: '#ff6e72' },
    ];
    bellSpots.forEach((bs) => {
      const bg = new THREE.Group();
      bg.position.set(bs.x, 0, bs.z);

      // Glowing translucent jewel bumper skirt
      const skirtMat = new THREE.MeshStandardMaterial({
        color: bs.col,
        emissive: bs.col,
        emissiveIntensity: 0.55,
        roughness: 0.22,
      });
      const skirt = new THREE.Mesh(new THREE.CylinderGeometry(0.41, 0.45, 0.14, 22), skirtMat);
      skirt.position.y = 0.07;
      bg.add(skirt);

      const pedestal = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.40, 0.18, 22), this.mats.crimson);
      pedestal.position.y = 0.20;
      pedestal.castShadow = true;
      bg.add(pedestal);

      // Polished antique brass sleigh bell dome + embossed horizontal ribs
      const bell = new THREE.Mesh(new THREE.SphereGeometry(0.34, 22, 18), this.mats.brass);
      bell.position.y = 0.48;
      bell.castShadow = true;
      bg.add(bell);

      const band = new THREE.Mesh(new THREE.TorusGeometry(0.355, 0.036, 8, 24), this.mats.brass);
      band.rotation.x = Math.PI / 2;
      band.position.y = 0.48;
      bg.add(band);

      const crown = new THREE.Mesh(new THREE.OctahedronGeometry(0.10, 0), this.mats.brass);
      crown.position.y = 0.88;
      bg.add(crown);

      const bow = createBowMesh(this.mats.crimson, 1.4);
      bow.position.set(0, 0.80, 0.06);
      bg.add(bow);

      const haloMat = new THREE.MeshBasicMaterial({ color: bs.col, transparent: true, opacity: 0.48, blending: THREE.AdditiveBlending, depthWrite: false });
      const halo = new THREE.Mesh(new THREE.RingGeometry(0.44, 0.58, 28), haloMat);
      halo.rotation.x = -Math.PI / 2;
      halo.position.y = 0.018;
      bg.add(halo);

      this.root.add(bg);
      this.bumpers.push({ x: bs.x, z: bs.z, r: 0.45, kick: 10.8, kind: 'bell', mesh: bg, halo: haloMat, skirtMat, pulse: 0 });
    });
  }

  // ---- UPGRADED CANDY-CANE ARCH GATE & 4-BLADE PEPPERMINT PINWHEEL SPINNER! ----
  _buildCandyPinwheelGate() {
    const sg = new THREE.Group();
    sg.position.set(this.spinner.x, 0, this.spinner.z);

    // Curved Peppermint Candy-Cane Arch Gate (TubeGeometry!)
    const archCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-0.46, 0, 0),
      new THREE.Vector3(-0.46, 0.72, 0),
      new THREE.Vector3(-0.28, 1.02, 0),
      new THREE.Vector3(0.0, 1.10, 0),
      new THREE.Vector3(0.28, 1.02, 0),
      new THREE.Vector3(0.46, 0.72, 0),
      new THREE.Vector3(0.46, 0, 0),
    ]);
    const archMesh = new THREE.Mesh(new THREE.TubeGeometry(archCurve, 28, 0.062, 10, false), this.mats.candyCane);
    archMesh.castShadow = true;
    sg.add(archMesh);

    const bowTop = createBowMesh(this.mats.emerald, 1.25);
    bowTop.position.set(0, 1.19, 0.05);
    sg.add(bowTop);

    // 4-Blade Victorian Peppermint Pinwheel Turbine spinning on brass axle!
    const pivot = new THREE.Group();
    pivot.position.y = 0.58;
    const axle = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.036, 0.90, 10), this.mats.brass);
    axle.rotation.z = Math.PI / 2;
    pivot.add(axle);

    for (let i = 0; i < 4; i++) {
      const blade = new THREE.Mesh(new THREE.BoxGeometry(0.72, 0.28, 0.045), i % 2 === 0 ? this.mats.candyCane : this.mats.crimson);
      const a = (i / 4) * Math.PI * 2;
      blade.rotation.x = a;
      blade.position.set(0, Math.cos(a) * 0.14, Math.sin(a) * 0.14);
      blade.castShadow = true;
      pivot.add(blade);
    }
    sg.add(pivot);

    this.root.add(sg);
    this.spinner.mesh = pivot;
  }

  // ---- UPGRADED SCULPTED GINGERBREAD COOKIE BANK WITH ICING TRIM & TARGET LAMPS! ----
  _buildGingerbreadBank() {
    const zPositions = [-0.45, 0.35, 1.15];
    zPositions.forEach((cz, idx) => {
      const cg = new THREE.Group();
      cg.position.set(2.04, 0.04, cz);
      cg.rotation.y = -Math.PI / 2;

      const slot = new THREE.Mesh(new THREE.BoxGeometry(0.58, 0.055, 0.18), this.mats.brass);
      cg.add(slot);

      const hinge = new THREE.Group();
      hinge.position.y = 0.02;

      // Sculpted Gingerbread torso, rounded legs, arms, head & royal icing cuffs!
      const body = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.32, 0.085), this.mats.cookie);
      body.position.y = 0.25;
      body.castShadow = true;
      hinge.add(body);

      const head = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.15, 0.09, 16), this.mats.cookie);
      head.rotation.x = Math.PI / 2;
      head.position.y = 0.50;
      hinge.add(head);

      const arms = new THREE.Mesh(new THREE.BoxGeometry(0.54, 0.105, 0.08), this.mats.cookie);
      arms.position.y = 0.33;
      hinge.add(arms);

      // Royal white icing wrist bands & happy icing eyes!
      [-0.22, 0.22].forEach((ix) => {
        const cuff = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.115, 0.092), this.mats.icing);
        cuff.position.set(ix, 0.33, 0);
        hinge.add(cuff);
      });
      [-0.052, 0.052].forEach((ex) => {
        const eye = new THREE.Mesh(new THREE.SphereGeometry(0.022, 8, 6), this.mats.icing);
        eye.position.set(ex, 0.52, 0.048);
        hinge.add(eye);
      });

      [0.20, 0.29].forEach((by, bIdx) => {
        const btn = new THREE.Mesh(
          new THREE.SphereGeometry(0.036, 8, 8),
          bIdx === 0 ? this.mats.berry : this.mats.emerald
        );
        btn.position.set(0, by, 0.050);
        hinge.add(btn);
      });
      const bow = createBowMesh(this.mats.crimson, 0.58);
      bow.position.set(0, 0.39, 0.058);
      hinge.add(bow);

      cg.add(hinge);
      this.root.add(cg);

      // Glowing target lamp on wood right in front of each standing gingerbread cookie!
      const lampMat = new THREE.MeshBasicMaterial({ color: '#ffae44', transparent: true, opacity: 0.90 });
      const lamp = new THREE.Mesh(new THREE.CircleGeometry(0.12, 3), lampMat);
      lamp.rotation.x = -Math.PI / 2;
      lamp.position.set(1.64, 0.015, cz);
      this.root.add(lamp);

      this.cookies.push({ idx, x: 2.04, z: cz, r: 0.30, down: false, rotX: 0, hinge, lampMat });
    });
  }

  // ---- UPGRADED STONE HEARTH CHIMNEY WITH HANGING STOCKINGS & BIRCH LOGS! ----
  _buildChimneyCottageVault() {
    const cg = new THREE.Group();
    cg.position.set(this.chimney.x, 0, this.chimney.z);
    cg.rotation.y = -0.58;

    const hole = new THREE.Mesh(
      new THREE.CylinderGeometry(0.38, 0.38, 0.04, 22),
      new THREE.MeshBasicMaterial({ color: '#ff6e1e' })
    );
    hole.position.y = 0.01;
    cg.add(hole);

    const rim = new THREE.Mesh(new THREE.TorusGeometry(0.41, 0.048, 8, 24), this.mats.brass);
    rim.rotation.x = Math.PI / 2;
    rim.position.y = 0.04;
    cg.add(rim);

    // Stone Hearth Arch, Carved Mantle & Snowy Chimney Stack
    const leftPier = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.96, 0.34), this.mats.stone);
    leftPier.position.set(-0.46, 0.48, -0.26);
    leftPier.castShadow = true;
    const rightPier = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.96, 0.34), this.mats.stone);
    rightPier.position.set(0.46, 0.48, -0.26);
    rightPier.castShadow = true;
    const mantle = new THREE.Mesh(new THREE.BoxGeometry(1.30, 0.18, 0.46), this.mats.mahogany);
    mantle.position.set(0, 1.00, -0.24);
    mantle.castShadow = true;
    const stack = new THREE.Mesh(new THREE.BoxGeometry(0.76, 0.56, 0.32), this.mats.stone);
    stack.position.set(0, 1.34, -0.28);
    const snowCap = new THREE.Mesh(new THREE.BoxGeometry(0.84, 0.10, 0.38), this.mats.snow);
    snowCap.position.set(0, 1.64, -0.28);
    cg.add(leftPier, rightPier, mantle, stack, snowCap);

    // Two Miniature Velvet Christmas Stockings hanging from the tiny mantle!
    [-0.36, 0.36].forEach((sx) => {
      const sock = new THREE.Group();
      sock.position.set(sx, 0.88, -0.02);
      const cuff = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.07, 0.09), this.mats.icing);
      const leg = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.18, 0.08), this.mats.crimson);
      leg.position.y = -0.11;
      const toe = new THREE.Mesh(new THREE.SphereGeometry(0.06, 8, 8), this.mats.crimson);
      toe.scale.set(1.3, 0.85, 0.9);
      toe.position.set(0.04, -0.20, 0);
      sock.add(cuff, leg, toe);
      cg.add(sock);
    });

    // Tiny Wrought-Iron Grate & Charred Birch Logs inside Firebox
    const log = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.065, 0.56, 8), this.mats.darkWood);
    log.rotation.z = Math.PI / 2;
    log.position.set(0, 0.14, -0.22);
    cg.add(log);

    const fireMat = createMiniFireMaterial();
    const flame = new THREE.Mesh(new THREE.PlaneGeometry(0.72, 0.72, 6, 8), fireMat);
    flame.position.set(0, 0.46, -0.18);
    cg.add(flame);
    this.chimney.fireMat = fireMat;

    const fLight = new THREE.PointLight('#ff8c30', 2.4, 5.0, 1.6);
    fLight.position.set(0, 0.55, 0.05);
    cg.add(fLight);
    this.chimney.light = fLight;

    this.root.add(cg);
  }

  // ---- UPGRADED 3D CHRISTMAS TREE WITH SPIRAL GOLD TINSEL, GIFT PILE & 6-POINT STAR! ----
  _buildLightUpChristmasTree() {
    const tg = new THREE.Group();
    tg.position.set(-2.38, 0, -3.55);

    const pot = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.26, 0.28, 16), this.mats.crimson);
    pot.position.y = 0.14;
    pot.castShadow = true;
    tg.add(pot);

    const potTrim = new THREE.Mesh(new THREE.TorusGeometry(0.32, 0.032, 8, 20), this.mats.brass);
    potTrim.rotation.x = Math.PI / 2;
    potTrim.position.y = 0.27;
    tg.add(potTrim);

    // 3 Miniature Wrapped Gifts tucked around the tree base!
    [
      { x: 0.36, z: 0.22, s: 0.20, mat: this.mats.giftWrap },
      { x: -0.34, z: 0.26, s: 0.18, mat: this.mats.emerald },
      { x: 0.08, z: 0.40, s: 0.16, mat: this.mats.crimson },
    ].forEach((mg) => {
      const box = new THREE.Mesh(new THREE.BoxGeometry(mg.s, mg.s * 0.85, mg.s), mg.mat);
      box.position.set(mg.x, mg.s * 0.42, mg.z);
      box.rotation.y = mg.x * 2;
      const rib = new THREE.Mesh(new THREE.BoxGeometry(mg.s + 0.015, mg.s * 0.9, mg.s * 0.22), this.mats.brass);
      box.add(rib);
      tg.add(box);
    });

    const tiers = [
      { r: 0.66, h: 0.58, y: 0.56, mat: this.mats.pine },
      { r: 0.52, h: 0.52, y: 0.94, mat: this.mats.pineFrost },
      { r: 0.37, h: 0.46, y: 1.28, mat: this.mats.pine },
      { r: 0.23, h: 0.38, y: 1.56, mat: this.mats.pineFrost },
    ];
    const bulbColors = ['#ff5a5a', '#ffe072', '#52e896', '#ffae42'];
    let bulbIdx = 0;

    tiers.forEach((tier, tIdx) => {
      const cone = new THREE.Mesh(new THREE.ConeGeometry(tier.r, tier.h, 10), tier.mat);
      cone.position.y = tier.y;
      cone.castShadow = true;
      tg.add(cone);

      const count = 5 - Math.floor(tIdx * 0.7);
      for (let b = 0; b < count; b++) {
        const ang = (b / count) * Math.PI * 2 + tIdx * 0.65;
        const col = bulbColors[bulbIdx % bulbColors.length];
        const bMat = new THREE.MeshStandardMaterial({
          color: col,
          emissive: col,
          emissiveIntensity: 0.08,
          roughness: 0.25,
        });
        const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.068, 10, 8), bMat);
        bulb.position.set(Math.cos(ang) * tier.r * 0.86, tier.y - 0.12, Math.sin(ang) * tier.r * 0.86);
        tg.add(bulb);
        this.treeBulbs.push({ mat: bMat, tierIndex: bulbIdx, lit: false });
        bulbIdx++;
      }
    });

    // Coiled Golden Tinsel Garland Helix spiraling up the Christmas Tree!
    const spiralPts = [];
    for (let i = 0; i <= 32; i++) {
      const u = i / 32;
      const ang = u * Math.PI * 6.5;
      const rad = THREE.MathUtils.lerp(0.62, 0.14, u);
      const y = THREE.MathUtils.lerp(0.36, 1.62, u);
      spiralPts.push(new THREE.Vector3(Math.cos(ang) * rad, y, Math.sin(ang) * rad));
    }
    const tinsel = new THREE.Mesh(
      new THREE.TubeGeometry(new THREE.CatmullRomCurve3(spiralPts), 48, 0.022, 6, false),
      this.mats.brass
    );
    tg.add(tinsel);

    // 6-Point Sculpted Brass Star Topper!
    const starGroup = new THREE.Group();
    starGroup.position.y = 1.88;
    const starMat = new THREE.MeshStandardMaterial({
      color: '#ffd968',
      emissive: '#ffcf54',
      emissiveIntensity: 0.18,
      roughness: 0.2,
      metalness: 0.82,
    });
    const spikeGeo = new THREE.ConeGeometry(0.065, 0.22, 4);
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      const sp = new THREE.Mesh(spikeGeo, starMat);
      sp.position.set(Math.cos(a) * 0.09, Math.sin(a) * 0.09, 0);
      sp.rotation.z = a - Math.PI / 2;
      starGroup.add(sp);
    }
    starGroup.userData.starMat = starMat;
    tg.add(starGroup);
    this.treeStar = starGroup;

    const halo = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: this.textures.starSpark,
        color: '#ffe484',
        transparent: true,
        opacity: 0.0,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    );
    halo.position.y = 1.88;
    halo.scale.set(1.15, 1.15, 1);
    tg.add(halo);
    this.treeStarHalo = halo;

    this.root.add(tg);
    this.bumpers.push({ x: -2.38, z: -3.55, r: 0.58, kick: 8.6, kind: 'tree', mesh: tg, halo: null, pulse: 0 });
  }

  _buildCandyGuardPost() {
    const g = new THREE.Group();
    g.position.set(this.candyGuard.x, -0.75, this.candyGuard.z);

    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.19, 0.21, 0.48, 18), this.mats.candyCane);
    post.position.y = 0.24;
    post.castShadow = true;
    g.add(post);

    const cap = new THREE.Mesh(new THREE.SphereGeometry(0.19, 16, 12), this.mats.brass);
    cap.position.y = 0.48;
    g.add(cap);

    this.root.add(g);
    this.candyGuard.mesh = g;

    // Subtle Brass-rimmed Drain Save Medallion Insert on floor between flippers
    const saveMat = new THREE.MeshBasicMaterial({ color: '#ff7078', transparent: true, opacity: 0.16 });
    const saveDisc = new THREE.Mesh(new THREE.CircleGeometry(0.24, 20), saveMat);
    saveDisc.rotation.x = -Math.PI / 2;
    saveDisc.position.set(this.candyGuard.x, 0.012, this.candyGuard.z);
    this.root.add(saveDisc);
    this.candyGuard.saveLamp = saveMat;
  }

  // ---- ILLUMINATED BACKBOX MARQUEE + NEW 3D MECHANICAL SANTA'S SLEIGH ON BRASS RAIL! ----
  _buildTopBackboxAndSantaSleigh() {
    const bb = new THREE.Group();
    bb.position.set(0, 0.92, BOARD.TOP - 0.36);

    const housing = new THREE.Mesh(new THREE.BoxGeometry(7.68, 2.75, 0.56), this.mats.mahogany);
    housing.position.set(0, 1.38, -0.18);
    housing.castShadow = true;
    bb.add(housing);

    const crown = new THREE.Mesh(new THREE.BoxGeometry(7.92, 0.22, 0.72), this.mats.brass);
    crown.position.set(0, 2.82, -0.14);
    bb.add(crown);

    const bezel = new THREE.Mesh(new THREE.BoxGeometry(7.05, 2.28, 0.14), this.mats.brass);
    bezel.position.set(0, 1.46, 0.08);
    bb.add(bezel);

    const marqueeMat = new THREE.MeshStandardMaterial({
      map: this.textures.marquee,
      emissiveMap: this.textures.marquee,
      emissive: new THREE.Color('#ffe0a2'),
      emissiveIntensity: 0.78,
      roughness: 0.18,
    });
    const translite = new THREE.Mesh(new THREE.PlaneGeometry(6.74, 2.02), marqueeMat);
    translite.position.set(0, 1.46, 0.165);
    bb.add(translite);

    // Horizontal Brass Clockwork Track Rail across top of Backbox Crown for Santa's Sleigh!
    const rail = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 7.2, 10), this.mats.brass);
    rail.rotation.z = Math.PI / 2;
    rail.position.set(0, 0.28, 0.36);
    bb.add(rail);

    // Sculpted 3D Miniature Red & Gold Santa's Sleigh with Toy Sack gliding on the rail!
    const sleigh = new THREE.Group();
    sleigh.position.set(-2.2, 0.34, 0.42);
    // Twin curved golden brass runners
    [-0.14, 0.14].forEach((rz) => {
      const runCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(-0.36, 0, rz),
        new THREE.Vector3(0.0, 0, rz),
        new THREE.Vector3(0.32, 0.02, rz),
        new THREE.Vector3(0.42, 0.16, rz),
      ]);
      const runner = new THREE.Mesh(new THREE.TubeGeometry(runCurve, 14, 0.024, 6, false), this.mats.brass);
      sleigh.add(runner);
    });
    const body = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.24, 0.30), this.mats.crimson);
    body.position.set(-0.02, 0.16, 0);
    sleigh.add(body);
    const goldLip = new THREE.Mesh(new THREE.BoxGeometry(0.66, 0.045, 0.33), this.mats.brass);
    goldLip.position.set(-0.02, 0.28, 0);
    sleigh.add(goldLip);
    const sack = new THREE.Mesh(new THREE.SphereGeometry(0.16, 12, 10), this.mats.emerald);
    sack.scale.set(1.1, 0.95, 0.9);
    sack.position.set(-0.16, 0.34, 0);
    sleigh.add(sack);
    const miniGift = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.16, 0.16), this.mats.giftWrap);
    miniGift.position.set(0.10, 0.34, 0);
    miniGift.rotation.y = 0.4;
    sleigh.add(miniGift);

    bb.add(sleigh);
    this.sleigh.mesh = sleigh;

    this.root.add(bb);

    // Draped Pine Garland & Twinkling Fairy Lights along Backbox Apron
    const gg = new THREE.Group();
    gg.position.set(0, 0.98, BOARD.TOP - 0.16);

    const tuftGeo = new THREE.ConeGeometry(0.16, 0.42, 6);
    for (let i = 0; i <= 20; i++) {
      const u = i / 20;
      const x = (u - 0.5) * 7.1;
      const sag = -Math.sin(u * Math.PI) * 0.18;
      const tuft = new THREE.Mesh(tuftGeo, i % 2 === 0 ? this.mats.pine : this.mats.pineFrost);
      tuft.position.set(x, sag, 0.18);
      tuft.rotation.set(0.75, 0, (i % 2 === 0 ? 1 : -1) * 0.65);
      gg.add(tuft);
    }

    for (let i = 0; i < 9; i++) {
      const u = (i + 0.5) / 9;
      const x = (u - 0.5) * 6.4;
      const y = -Math.sin(u * Math.PI) * 0.16 + 0.06;
      const col = i % 2 === 0 ? '#ffe08a' : '#ffae5c';
      const bulb = new THREE.Mesh(
        new THREE.SphereGeometry(0.065, 10, 8),
        new THREE.MeshBasicMaterial({ color: new THREE.Color(col).multiplyScalar(1.75) })
      );
      bulb.position.set(x, y, 0.34);
      gg.add(bulb);

      const halo = new THREE.Sprite(
        new THREE.SpriteMaterial({
          map: this.textures.starSpark,
          color: col,
          transparent: true,
          opacity: 0.68,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        })
      );
      halo.position.copy(bulb.position);
      halo.scale.set(0.52, 0.52, 1);
      gg.add(halo);
      this.fairyLights.push({ halo, phase: i * 0.85, baseScale: 0.52 });
    }

    [-3.15, 3.15].forEach((bx) => {
      const bow = createBowMesh(this.mats.crimson, 2.2);
      bow.position.set(bx, 0.04, 0.34);
      gg.add(bow);
    });

    this.root.add(gg);
  }

  _buildAmbientPlayfieldSnow() {
    const count = 42;
    const pos = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      pos[i * 3 + 0] = (Math.random() - 0.5) * 7.6;
      pos[i * 3 + 1] = 0.6 + Math.random() * 4.5;
      pos[i * 3 + 2] = (Math.random() - 0.5) * 11.4;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    const mat = new THREE.PointsMaterial({
      map: this.textures.starSpark,
      color: '#fff4d4',
      size: 0.16,
      transparent: true,
      opacity: 0.0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.ambientSnow = new THREE.Points(geo, mat);
    this.root.add(this.ambientSnow);
  }

  // ---- INTERACTIVE 3D MYSTERY GIFT CRATE (5 RICH POWERUPS!) ----
  spawnMysteryCrate() {
    if (this.mysteryCrate || this.jackpotBoss) return;
    const spots = [
      { x: -0.46, z: 0.90 },
      { x: -1.30, z: 1.00 },
      { x:  0.40, z: 1.00 },
      { x: -0.46, z: 0.05 },
    ];
    const spot = spots[Math.floor(Math.random() * spots.length)];

    const g = new THREE.Group();
    g.position.set(spot.x, 0.04, spot.z);
    g.scale.setScalar(0.05);

    const box = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.50, 0.62), this.mats.giftWrap);
    box.position.y = 0.25;
    box.castShadow = true;
    g.add(box);

    const ribA = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.53, 0.65), this.mats.brass);
    ribA.position.y = 0.25;
    const ribB = new THREE.Mesh(new THREE.BoxGeometry(0.65, 0.53, 0.12), this.mats.brass);
    ribB.position.y = 0.25;
    g.add(ribA, ribB);

    const bow = createBowMesh(this.mats.brass, 1.45);
    bow.position.y = 0.54;
    g.add(bow);

    const ringMat = new THREE.MeshBasicMaterial({ color: '#ffe27c', transparent: true, opacity: 0.72, blending: THREE.AdditiveBlending, depthWrite: false });
    const ring = new THREE.Mesh(new THREE.RingGeometry(0.46, 0.58, 28), ringMat);
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.02;
    g.add(ring);

    this.root.add(g);
    const powerups = ['snowball', 'multiball', 'guard', 'overdrive', 'magnet'];
    const powerup = powerups[this.cratePowerupIdx++ % powerups.length];
    this.mysteryCrate = { x: spot.x, z: spot.z, r: 0.42, mesh: g, powerup, spawnT: 0 };
  }

  _smashMysteryCrate(ball) {
    const mc = this.mysteryCrate;
    if (!mc) return;

    this._spawnSparkBurst(new THREE.Vector3(mc.x, 0.45, mc.z), 26, '#ffe280');
    this.flyingDebris.push({
      mesh: mc.mesh,
      vel: new THREE.Vector3((ball.vx || 2) * 0.25, 5.4, -2.6),
      angVel: new THREE.Vector3(5.5, 6.2, -4.5),
      t: 0,
      ttl: 0.72,
    });
    this.mysteryCrate = null;
    this.crateSpawnTimer = this.treeLightsLit >= 5 ? 7.2 : 9.5;
    this.sleigh.boostTimer = 2.0;

    let label = '';
    if (mc.powerup === 'multiball') {
      this.spawnBonusBall(-0.9, -3.1);
      this.spawnBonusBall(0.2, -3.1);
      label = '★ SLEIGH MULTIBALL! ★';
    } else if (mc.powerup === 'snowball') {
      this.giantSnowballTimer = 9.0;
      label = '❄ GIANT SNOWBALL 2X!';
    } else if (mc.powerup === 'guard') {
      this.candyGuardTimer = 12.0;
      label = '✦ CANDY-CANE GUARD!';
    } else if (mc.powerup === 'overdrive') {
      this.overdriveTimer = 10.0;
      label = '🔥 CHIMNEY OVERDRIVE!';
    } else {
      this.magnetTimer = 10.0;
      label = '✦ SNOWGLOBE VORTEX!';
    }
    this.advanceTreeLight(2);
    if (this.cb.onGiftSmash) this.cb.onGiftSmash(mc.powerup, label, { x: mc.x, z: mc.z });
  }

  // ---- GIANT GOLDEN "JACKPOT PRESENT" BOSS TARGET DURING TREE FEVER! ----
  spawnJackpotBoss() {
    if (this.jackpotBoss) return;
    if (this.mysteryCrate) {
      this.root.remove(this.mysteryCrate.mesh);
      this.mysteryCrate = null;
    }

    const g = new THREE.Group();
    g.position.set(BOARD.CENTER_X, 0.04, 0.90);
    g.scale.setScalar(0.05);

    const box = new THREE.Mesh(new THREE.BoxGeometry(0.92, 0.72, 0.92), this.mats.jackpotWrap);
    box.position.y = 0.36;
    box.castShadow = true;
    g.add(box);

    const ribA = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.76, 0.96), this.mats.brass);
    ribA.position.y = 0.36;
    const ribB = new THREE.Mesh(new THREE.BoxGeometry(0.96, 0.76, 0.18), this.mats.brass);
    ribB.position.y = 0.36;
    g.add(ribA, ribB);

    const bow = createBowMesh(this.mats.brass, 2.0);
    bow.position.y = 0.78;
    g.add(bow);

    const ringMat = new THREE.MeshBasicMaterial({ color: '#ffdf6b', transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false });
    const ring = new THREE.Mesh(new THREE.RingGeometry(0.66, 0.82, 32), ringMat);
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.025;
    g.add(ring);

    this.root.add(g);
    this.jackpotBoss = { x: BOARD.CENTER_X, z: 0.90, r: 0.62, hp: 3, maxHp: 3, mesh: g, spawnT: 0, hitPulse: 0, cooldown: 0 };
  }

  // ---- BALL SPAWNING, LUMINOUS COMET TRAILS & NUDGE ----
  _createBallTrail(isBonus) {
    const trail = [];
    const col = isBonus ? '#cde6ff' : '#ffd872';
    for (let i = 0; i < 6; i++) {
      const m = new THREE.Mesh(
        new THREE.SphereGeometry(BOARD.BALL_R * (0.78 - i * 0.11), 10, 8),
        new THREE.MeshBasicMaterial({
          color: col,
          transparent: true,
          opacity: 0.42 - i * 0.065,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        })
      );
      m.visible = false;
      this.root.add(m);
      trail.push(m);
    }
    return trail;
  }

  spawnBallInPlunger() {
    if (this.balls.some((b) => b.inShooter)) return;
    const mesh = new THREE.Mesh(new THREE.SphereGeometry(BOARD.BALL_R, 22, 18), this.mats.goldBall);
    mesh.castShadow = true;
    mesh.position.set(BOARD.SHOOTER_X, BOARD.BALL_R, 4.38);
    this.root.add(mesh);
    this.balls.push({
      x: BOARD.SHOOTER_X,
      z: 4.38,
      vx: 0,
      vz: 0,
      r: BOARD.BALL_R,
      inShooter: true,
      captured: false,
      isBonus: false,
      mesh,
      trail: this._createBallTrail(false),
      history: [],
    });
  }

  spawnBonusBall(x = 1.25, z = -3.10) {
    if (this.balls.length >= 4) return;
    const mesh = new THREE.Mesh(new THREE.SphereGeometry(BOARD.BALL_R, 20, 16), this.mats.silverBall);
    mesh.castShadow = true;
    mesh.position.set(x, BOARD.BALL_R, z);
    this.root.add(mesh);
    this.balls.push({
      x,
      z,
      vx: (Math.random() > 0.5 ? -1 : 1) * (4.0 + Math.random() * 2.5),
      vz: 3.4 + Math.random() * 2.2,
      r: BOARD.BALL_R,
      inShooter: false,
      captured: false,
      isBonus: true,
      mesh,
      trail: this._createBallTrail(true),
      history: [],
    });
    this._spawnSparkBurst(new THREE.Vector3(x, 0.35, z), 16, '#fff2b2');
  }

  hasBallInShooter() {
    return this.balls.some((b) => b.inShooter);
  }

  setPlungerCharge(charging) {
    this.plungerState.charging = charging;
  }

  launchPlunger(powerOverride = null) {
    const shooterBall = this.balls.find((b) => b.inShooter);
    if (!shooterBall) return false;
    const power = powerOverride !== null ? powerOverride : Math.max(0.75, this.plungerState.pull);
    shooterBall.vz = -(17.8 + power * 4.4 + (Math.random() - 0.5) * 1.1);
    shooterBall.vx = -0.15;
    this.plungerState.pull = 0;
    this.plungerState.charging = false;
    this._spawnSparkBurst(new THREE.Vector3(BOARD.SHOOTER_X, 0.28, 4.35), 10, '#ffe28c');
    if (this.cb.onPlungerLaunch) this.cb.onPlungerLaunch(power);
    return true;
  }

  setFlipper(side, pressed) {
    const f = this.flippers.find((fl) => fl.side === side);
    if (!f) return;
    const was = f.pressed;
    f.pressed = pressed;
    if (pressed && !was) {
      this.shiftJoyLanes(side === 'right' ? 1 : -1);
      if (this.cb.onFlipper) this.cb.onFlipper(side);
    }
  }

  // Physical Table Nudge!
  triggerNudge(dirX = 0) {
    const pushX = dirX !== 0 ? dirX * 3.4 : (Math.random() - 0.5) * 3.8;
    for (const b of this.balls) {
      if (b.captured || b.inShooter) continue;
      b.vx += pushX;
      b.vz -= 4.4;
    }
    this.nudgeJostle.set(pushX * 0.045, -0.18);
  }

  advanceTreeLight(steps = 1) {
    const prev = this.treeLightsLit;
    this.treeLightsLit = Math.min(this.treeMaxLights, this.treeLightsLit + steps);
    this.treeBulbs.forEach((b, i) => {
      const lit = (i / this.treeBulbs.length) < (this.treeLightsLit / this.treeMaxLights);
      if (lit && !b.lit) {
        b.lit = true;
        b.mat.emissiveIntensity = 1.65;
      }
    });
    if (prev < this.treeMaxLights && this.treeLightsLit >= this.treeMaxLights) {
      this.treeStar.userData.starMat.emissiveIntensity = 2.2;
      this.treeStarHalo.material.opacity = 0.95;
      this.fever = 1.0;
      this.sleigh.boostTimer = 4.0;
      this._spawnSparkBurst(new THREE.Vector3(-2.38, 1.88, -3.55), 34, '#ffe888');
      this.spawnBonusBall(-1.6, -2.5);
      this.spawnJackpotBoss();
      if (this.cb.onTreeLit) this.cb.onTreeLit({ x: -2.38, z: -3.55 });
    }
  }

  // ---- SHOWSTOPPER 3D ENDING TROPHY (GOLDEN SLEIGH + JINGLE BELL CROWN FOR S/S+!) ----
  showEndingTrophy(rank = 'S') {
    if (this.mysteryCrate) {
      this.root.remove(this.mysteryCrate.mesh);
      this.mysteryCrate = null;
    }
    if (this.jackpotBoss) {
      this.root.remove(this.jackpotBoss.mesh);
      this.jackpotBoss = null;
    }
    if (this.trophyGroup) {
      this.root.remove(this.trophyGroup);
      this.trophyGroup = null;
    }

    const g = new THREE.Group();
    g.position.set(BOARD.CENTER_X, 0.05, 0.85);
    g.scale.setScalar(0.05);

    const ped = new THREE.Mesh(new THREE.CylinderGeometry(0.76, 0.88, 0.24, 28), this.mats.darkWood);
    ped.position.y = 0.12;
    ped.castShadow = true;
    g.add(ped);

    const trim = new THREE.Mesh(new THREE.TorusGeometry(0.78, 0.042, 10, 32), this.mats.brass);
    trim.rotation.x = Math.PI / 2;
    trim.position.y = 0.24;
    g.add(trim);

    if (rank === 'S+' || rank === 'S' || rank === 'A') {
      const bell = new THREE.Mesh(new THREE.SphereGeometry(0.62, 26, 20), this.mats.brass);
      bell.position.y = 0.86;
      bell.castShadow = true;
      g.add(bell);
      const band = new THREE.Mesh(new THREE.TorusGeometry(0.635, 0.045, 10, 28), this.mats.brass);
      band.rotation.x = Math.PI / 2;
      band.position.y = 0.86;
      g.add(band);
      const bow = createBowMesh(this.mats.crimson, 2.5);
      bow.position.y = 1.50;
      g.add(bow);

      // Orbiting 6-point golden crown star above trophy
      const star = new THREE.Mesh(
        new THREE.OctahedronGeometry(0.20, 0),
        new THREE.MeshBasicMaterial({ color: new THREE.Color('#ffea8a').multiplyScalar(1.9) })
      );
      star.position.y = 1.82;
      g.add(star);

      if (rank === 'S+') {
        const auraRing = new THREE.Mesh(
          new THREE.TorusGeometry(0.95, 0.032, 10, 32),
          new THREE.MeshBasicMaterial({ color: '#ffe588' })
        );
        auraRing.rotation.x = Math.PI / 2;
        auraRing.position.y = 0.86;
        g.add(auraRing);
      }
    } else {
      const bell = new THREE.Mesh(new THREE.SphereGeometry(0.52, 22, 18), this.mats.silverBall);
      bell.position.y = 0.76;
      bell.castShadow = true;
      g.add(bell);
      const bow = createBowMesh(this.mats.emerald, 2.2);
      bow.position.y = 1.32;
      g.add(bow);
    }

    this.root.add(g);
    this.trophyGroup = g;
    this._spawnSparkBurst(new THREE.Vector3(BOARD.CENTER_X, 1.25, 0.85), 38, '#ffe688');
  }

  _removeBall(index) {
    const b = this.balls[index];
    this.root.remove(b.mesh);
    b.trail.forEach((tm) => this.root.remove(tm));
    this.balls.splice(index, 1);
  }

  resetForNewRun() {
    while (this.balls.length > 0) this._removeBall(0);
    this.chimney.holdBall = null;
    this.chimney.holdTimer = 0;

    if (this.mysteryCrate) {
      this.root.remove(this.mysteryCrate.mesh);
      this.mysteryCrate = null;
    }
    if (this.jackpotBoss) {
      this.root.remove(this.jackpotBoss.mesh);
      this.jackpotBoss = null;
    }
    if (this.trophyGroup) {
      this.root.remove(this.trophyGroup);
      this.trophyGroup = null;
    }

    this.cookies.forEach((c) => {
      c.down = false;
      c.rotX = 0;
      c.hinge.rotation.x = 0;
      c.lampMat.opacity = 0.90;
    });
    this.joyLanes.forEach((l) => {
      l.lit = false;
      l.cooldown = 0;
    });
    this._syncJoyVisuals();

    this.treeLightsLit = 0;
    this.treeBulbs.forEach((b) => {
      b.lit = false;
      b.mat.emissiveIntensity = 0.08;
    });
    this.treeStar.userData.starMat.emissiveIntensity = 0.18;
    this.treeStarHalo.material.opacity = 0;

    this.fever = 0;
    this.giantSnowballTimer = 0;
    this.candyGuardTimer = 0;
    this.overdriveTimer = 0;
    this.magnetTimer = 0;
    this.crateSpawnTimer = 2.6;
    this.jackpotCooldown = 0;
    this.plungerState.pull = 0;
    this.plungerState.charging = false;

    this.spawnBallInPlunger();
  }

  _spawnSparkBurst(origin, count, colorHex) {
    for (let i = 0; i < count; i++) {
      const sp = new THREE.Sprite(
        new THREE.SpriteMaterial({
          map: this.textures.starSpark,
          color: colorHex,
          transparent: true,
          opacity: 1,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        })
      );
      sp.position.copy(origin);
      const sz = 0.22 + Math.random() * 0.26;
      sp.scale.set(sz, sz, 1);
      this.root.add(sp);
      const ang = Math.random() * Math.PI * 2;
      const spd = 1.6 + Math.random() * 3.8;
      this.particles.push({
        sprite: sp,
        vel: new THREE.Vector3(Math.cos(ang) * spd, 2.0 + Math.random() * 3.4, Math.sin(ang) * spd),
        t: 0,
        ttl: 0.45 + Math.random() * 0.30,
      });
    }
  }

  update(dt, playing = true) {
    this.time += dt;
    this.chimney.fireBoost = Math.max(0, this.chimney.fireBoost - dt * 1.4);
    this.snowglobeShake = Math.max(0, this.snowglobeShake - dt * 1.6);
    this.sleigh.boostTimer = Math.max(0, this.sleigh.boostTimer - dt);

    if (playing) {
      if (this.giantSnowballTimer > 0) this.giantSnowballTimer = Math.max(0, this.giantSnowballTimer - dt);
      if (this.candyGuardTimer > 0) this.candyGuardTimer = Math.max(0, this.candyGuardTimer - dt);
      if (this.overdriveTimer > 0) this.overdriveTimer = Math.max(0, this.overdriveTimer - dt);
      if (this.magnetTimer > 0) this.magnetTimer = Math.max(0, this.magnetTimer - dt);

      this.joyLanes.forEach((l) => { l.cooldown = Math.max(0, l.cooldown - dt); });
      if (this.jackpotBoss) this.jackpotBoss.cooldown = Math.max(0, this.jackpotBoss.cooldown - dt);

      if (this.plungerState.charging && this.hasBallInShooter()) {
        this.plungerState.pull = Math.min(1, this.plungerState.pull + dt * 1.35);
      } else if (!this.plungerState.charging) {
        this.plungerState.pull = Math.max(0, this.plungerState.pull - dt * 6.5);
      }

      // Respawn Giant Jackpot Boss during Tree Fever!
      if (this.fever > 0.5 && !this.jackpotBoss) {
        this.jackpotCooldown -= dt;
        if (this.jackpotCooldown <= 0) {
          this.spawnJackpotBoss();
        }
      }

      // Mystery Gift Crate spawner
      if (!this.mysteryCrate && !this.jackpotBoss && !this.hasBallInShooter()) {
        this.crateSpawnTimer -= dt;
        if (this.crateSpawnTimer <= 0) {
          this.spawnMysteryCrate();
        }
      }

      // Chimney captured ball kickout
      if (this.chimney.holdBall) {
        this.chimney.holdTimer -= dt;
        this.chimney.fireBoost = 1.0;
        if (this.chimney.holdTimer <= 0) {
          const b = this.chimney.holdBall;
          this.chimney.holdBall = null;
          b.captured = false;
          b.mesh.visible = true;
          b.x = this.chimney.x - 0.52;
          b.z = this.chimney.z + 0.58;
          b.vx = -6.8 - Math.random() * 2.4;
          b.vz = 7.6 + Math.random() * 2.4;
          this._spawnSparkBurst(new THREE.Vector3(this.chimney.x, 0.55, this.chimney.z), 26, '#ffcf68');
          if (this.cb.onChimneyKickout) this.cb.onChimneyKickout({ x: this.chimney.x, z: this.chimney.z });
        }
      }

      const SUBSTEPS = 8;
      const subDt = dt / SUBSTEPS;
      for (let s = 0; s < SUBSTEPS; s++) {
        this._stepPhysics(subDt);
      }
    }

    this._updateVisuals(dt);
  }

  _stepPhysics(dt) {
    for (const f of this.flippers) {
      f.prevAngle = f.angle;
      const target = f.pressed ? f.upAngle : f.restAngle;
      const speed = f.pressed ? 21.5 : 14.5;
      const diff = target - f.angle;
      const step = Math.sign(diff) * Math.min(Math.abs(diff), speed * dt);
      f.angle += step;
      f.angVel = (f.angle - f.prevAngle) / dt;
    }

    const targetR = this.giantSnowballTimer > 0 ? BOARD.SNOWBALL_R : BOARD.BALL_R;
    const overdriveKick = this.overdriveTimer > 0 ? 1.24 : 1.0;

    for (let bi = this.balls.length - 1; bi >= 0; bi--) {
      const b = this.balls[bi];
      if (b.captured) continue;
      b.r = targetR;

      if (!b.inShooter || b.vz < -0.2 || b.z < 4.30) {
        b.vz += BOARD.GRAVITY * dt;
      }

      // Magnetic Snowglobe Vortex orbital slingshot!
      if (this.magnetTimer > 0 && !b.inShooter) {
        const dx = BOARD.CENTER_X - b.x;
        const dz = -1.78 - b.z;
        const d = Math.hypot(dx, dz);
        if (d > 0.72 && d < 2.25) {
          const pull = (1 - d / 2.25) * 14.0;
          b.vx += (dx / d) * pull * dt - (dz / d) * pull * 0.48 * dt;
          b.vz += (dz / d) * pull * dt + (dx / d) * pull * 0.48 * dt;
        }
      }

      b.vx *= Math.pow(0.996, dt * 60);
      b.vz *= Math.pow(0.996, dt * 60);

      const spd = Math.hypot(b.vx, b.vz);
      if (spd > BOARD.MAX_SPEED) {
        const s = BOARD.MAX_SPEED / spd;
        b.vx *= s;
        b.vz *= s;
      }

      b.x += b.vx * dt;
      b.z += b.vz * dt;

      if (b.inShooter) {
        const restZ = 4.38 + this.plungerState.pull * 0.55;
        if (b.z > restZ) {
          b.z = restZ;
          if (b.vz > 0) b.vz = 0;
        }
        if (b.z > -2.55) {
          if (b.x < BOARD.DIVIDER_X + 0.08 + b.r) {
            b.x = BOARD.DIVIDER_X + 0.08 + b.r;
            if (b.vx < 0) b.vx = -b.vx * 0.4;
          }
          if (b.x > BOARD.RIGHT - b.r) {
            b.x = BOARD.RIGHT - b.r;
            if (b.vx > 0) b.vx = -b.vx * 0.4;
          }
        }
        if (b.x < BOARD.DIVIDER_X - 0.15) {
          b.inShooter = false;
        }
      } else {
        if (b.x > BOARD.DIVIDER_X - b.r - 0.04 && b.z > -2.95) {
          b.x = BOARD.DIVIDER_X - b.r - 0.04;
          if (b.vx > 0) b.vx = -b.vx * 0.65;
        }
      }

      // Walls & Slingshots
      for (const w of this.walls) {
        if (w.kind === 'divider' && b.z < -2.85) continue;
        const cp = closestPointOnSegment(b.x, b.z, w.ax, w.az, w.bx, w.bz);
        const dx = b.x - cp.x;
        const dz = b.z - cp.z;
        const dist = Math.hypot(dx, dz);
        if (dist < b.r && dist > 1e-5) {
          const nx = dx / dist;
          const nz = dz / dist;
          b.x += nx * (b.r - dist);
          b.z += nz * (b.r - dist);
          const vn = b.vx * nx + b.vz * nz;
          if (vn < 0) {
            if (w.kind === 'slingshot') {
              const kick = Math.max(10.8, -vn * w.bounce) * overdriveKick;
              b.vx += nx * (kick - vn);
              b.vz += nz * (kick - vn);
              this._spawnSparkBurst(new THREE.Vector3(cp.x, 0.3, cp.z), 8, '#ff9a68');
              if (this.cb.onSlingshot) this.cb.onSlingshot({ x: cp.x, z: cp.z });
            } else {
              b.vx -= (1 + w.bounce) * vn * nx;
              b.vz -= (1 + w.bounce) * vn * nz;
              if (-vn > 3.2 && this.cb.onRubberBounce) this.cb.onRubberBounce(-vn);
            }
          }
        }
      }

      // Flippers
      for (const f of this.flippers) {
        const tx = f.px + Math.cos(f.angle) * f.length;
        const tz = f.pz + Math.sin(f.angle) * f.length;
        const cp = closestPointOnSegment(b.x, b.z, f.px, f.pz, tx, tz);
        const fRad = f.rBase + (f.rTip - f.rBase) * cp.t;
        const minDist = b.r + fRad;
        const dx = b.x - cp.x;
        const dz = b.z - cp.z;
        const dist = Math.hypot(dx, dz);
        if (dist < minDist && dist > 1e-5) {
          const nx = dx / dist;
          const nz = dz / dist;
          b.x += nx * (minDist - dist + 0.002);
          b.z += nz * (minDist - dist + 0.002);

          const rx = cp.x - f.px;
          const rz = cp.z - f.pz;
          const vfx = -f.angVel * rz;
          const vfz =  f.angVel * rx;
          const relVn = (b.vx - vfx) * nx + (b.vz - vfz) * nz;
          if (relVn < 0) {
            const rest = Math.abs(f.angVel) > 2 ? 0.88 : 0.45;
            b.vx -= (1 + rest) * relVn * nx;
            b.vz -= (1 + rest) * relVn * nz;
            const swingingUp = (f.side === 'left' && f.angVel < -2) || (f.side === 'right' && f.angVel > 2);
            if (swingingUp) {
              const lever = 0.55 + cp.t * 0.65;
              b.vx += nx * 2.9 * lever;
              b.vz += nz * 3.5 * lever - 2.5 * lever;
            }
          }
        }
      }

      // Top "J - O - Y" Rollover Lanes!
      for (const l of this.joyLanes) {
        if (l.cooldown > 0) continue;
        if (Math.abs(b.x - l.x) < 0.28 && Math.abs(b.z - l.z) < 0.28) {
          l.cooldown = 0.55;
          const wasLit = l.lit;
          l.lit = true;
          const allLit = this.joyLanes.every((j) => j.lit);
          this._syncJoyVisuals();
          this._spawnSparkBurst(new THREE.Vector3(l.x, 0.25, l.z), allLit ? 22 : 8, '#ffe682');
          if (!wasLit || allLit) {
            if (this.cb.onJoyRollover) this.cb.onJoyRollover(l.idx, allLit, { x: l.x, z: l.z });
          }
          if (allLit) {
            this.sleigh.boostTimer = 2.6;
            this.advanceTreeLight(2);
            setTimeout(() => {
              this.joyLanes.forEach((j) => { j.lit = false; });
              this._syncJoyVisuals();
            }, 650);
          }
        }
      }

      // Pop Bumpers (Snowglobe + Twin Sleigh Bells + Tree Base + Post)
      for (const bmp of this.bumpers) {
        const dx = b.x - bmp.x;
        const dz = b.z - bmp.z;
        const dist = Math.hypot(dx, dz);
        const minDist = b.r + bmp.r;
        if (dist < minDist && dist > 1e-5) {
          const nx = dx / dist;
          const nz = dz / dist;
          b.x = bmp.x + nx * (minDist + 0.005);
          b.z = bmp.z + nz * (minDist + 0.005);
          const outSpeed = Math.max(bmp.kick * overdriveKick, Math.hypot(b.vx, b.vz) * 0.90);
          b.vx = nx * outSpeed;
          b.vz = nz * outSpeed;
          bmp.pulse = 1.0;

          const hitPos = { x: bmp.x + nx * bmp.r, z: bmp.z + nz * bmp.r };
          if (bmp.kind === 'snowglobe') {
            this.snowglobeShake = 1.0;
            this._spawnSparkBurst(new THREE.Vector3(hitPos.x, 0.5, hitPos.z), 16, this.overdriveTimer > 0 ? '#ff9d3b' : '#fff2b0');
            this.advanceTreeLight(1);
            if (this.cb.onSnowglobeHit) this.cb.onSnowglobeHit(hitPos);
          } else if (bmp.kind === 'bell') {
            this._spawnSparkBurst(new THREE.Vector3(hitPos.x, 0.44, hitPos.z), 14, this.overdriveTimer > 0 ? '#ff9436' : '#ffd968');
            this.advanceTreeLight(1);
            if (this.cb.onBellHit) this.cb.onBellHit(hitPos);
          } else if (bmp.kind === 'tree') {
            this._spawnSparkBurst(new THREE.Vector3(hitPos.x, 0.42, hitPos.z), 12, '#6cf2a8');
            this.advanceTreeLight(1);
            if (this.cb.onBellHit) this.cb.onBellHit(hitPos);
          }
        }
      }

      // Retractable Candy-Cane Center Drain Guard Post!
      if (this.candyGuardTimer > 0) {
        const cg = this.candyGuard;
        const dx = b.x - cg.x;
        const dz = b.z - cg.z;
        const dist = Math.hypot(dx, dz);
        const minDist = b.r + cg.r;
        if (dist < minDist && dist > 1e-5) {
          const nx = dx / dist;
          const nz = dz / dist;
          b.x = cg.x + nx * (minDist + 0.01);
          b.z = cg.z + nz * (minDist + 0.01);
          b.vx = nx * 9.5 + (Math.random() - 0.5) * 2.5;
          b.vz = -Math.abs(nz * 11.4) - 4.5;
          this._spawnSparkBurst(new THREE.Vector3(cg.x, 0.45, cg.z), 14, '#ff7882');
          if (this.cb.onGuardSave) this.cb.onGuardSave({ x: cg.x, z: cg.z });
        }
      }

      // Gingerbread Cookie Drop Targets
      for (const c of this.cookies) {
        if (c.down) continue;
        const dx = b.x - c.x;
        const dz = b.z - c.z;
        const dist = Math.hypot(dx, dz);
        const minDist = b.r + c.r;
        if (dist < minDist && dist > 1e-5) {
          const nx = dx / dist;
          const nz = dz / dist;
          b.x = c.x + nx * (minDist + 0.01);
          b.z = c.z + nz * (minDist + 0.01);
          b.vx = -Math.abs(b.vx) * 0.7 - 5.2;
          c.down = true;
          c.lampMat.opacity = 0.14;
          this._spawnSparkBurst(new THREE.Vector3(c.x, 0.42, c.z), 14, '#ffba5a');
          this.advanceTreeLight(1);

          const droppedCount = this.cookies.filter((k) => k.down).length;
          const allDown = droppedCount === this.cookies.length;
          if (this.cb.onCookieDrop) this.cb.onCookieDrop(droppedCount, allDown, { x: c.x, z: c.z });

          if (allDown) {
            this.spawnBonusBall(1.4, -2.9);
            this.sleigh.boostTimer = 2.4;
            setTimeout(() => {
              this.cookies.forEach((k) => {
                k.down = false;
                k.lampMat.opacity = 0.90;
              });
            }, 950);
          }
        }
      }

      // Left Lane Peppermint Pinwheel Spinner
      if (Math.abs(b.x - this.spinner.x) < this.spinner.halfW && Math.abs(b.z - this.spinner.z) < 0.24) {
        if (Math.abs(b.vz) > 1.8) {
          this.spinner.vel = Math.min(52, this.spinner.vel + Math.abs(b.vz) * 1.25);
        }
      }

      // Upper-Right Stone Chimney Kickout
      if (!this.chimney.holdBall && !b.inShooter) {
        const dist = Math.hypot(b.x - this.chimney.x, b.z - this.chimney.z);
        if (dist < this.chimney.r) {
          this.chimney.holdBall = b;
          this.chimney.holdTimer = 0.58;
          b.captured = true;
          b.vx = 0;
          b.vz = 0;
          b.mesh.visible = false;
          b.trail.forEach((tm) => { tm.visible = false; });
          this.advanceTreeLight(2);
          this._spawnSparkBurst(new THREE.Vector3(this.chimney.x, 0.35, this.chimney.z), 18, '#ff9d3b');
        }
      }

      // Mystery Gift Crate Smash
      if (this.mysteryCrate && !b.inShooter) {
        const mc = this.mysteryCrate;
        if (Math.hypot(b.x - mc.x, b.z - mc.z) < b.r + mc.r) {
          this._smashMysteryCrate(b);
        }
      }

      // Giant Golden Jackpot Present Boss Target (3 hits to crack!)
      if (this.jackpotBoss && !b.inShooter && this.jackpotBoss.cooldown <= 0) {
        const jb = this.jackpotBoss;
        const dx = b.x - jb.x;
        const dz = b.z - jb.z;
        const dist = Math.hypot(dx, dz);
        const minDist = b.r + jb.r;
        if (dist < minDist && dist > 1e-5) {
          const nx = dx / dist;
          const nz = dz / dist;
          b.x = jb.x + nx * (minDist + 0.01);
          b.z = jb.z + nz * (minDist + 0.01);
          b.vx = nx * 12.2;
          b.vz = nz * 12.2;
          jb.hp--;
          jb.hitPulse = 1.0;
          jb.cooldown = 0.14;
          const cracked = jb.hp <= 0;
          this._spawnSparkBurst(new THREE.Vector3(jb.x, 0.55, jb.z), cracked ? 42 : 18, '#ffe678');

          if (cracked) {
            this.flyingDebris.push({
              mesh: jb.mesh,
              vel: new THREE.Vector3(0, 6.2, -3.0),
              angVel: new THREE.Vector3(5, 8, -4),
              t: 0,
              ttl: 0.80,
            });
            this.jackpotBoss = null;
            this.jackpotCooldown = 7.5;
            this.spawnBonusBall(0, -3.2);
          }
          if (this.cb.onJackpotHit) this.cb.onJackpotHit(jb.maxHp - jb.hp, cracked, { x: jb.x, z: jb.z });
        }
      }

      // Ball-to-Ball Multiball Collisions
      for (let bj = bi - 1; bj >= 0; bj--) {
        const o = this.balls[bj];
        if (o.captured) continue;
        const dx = b.x - o.x;
        const dz = b.z - o.z;
        const dist = Math.hypot(dx, dz);
        const minDist = b.r + o.r;
        if (dist < minDist && dist > 1e-5) {
          const nx = dx / dist;
          const nz = dz / dist;
          const push = (minDist - dist) * 0.5;
          b.x += nx * push;
          b.z += nz * push;
          o.x -= nx * push;
          o.z -= nz * push;
          const vn = (b.vx - o.vx) * nx + (b.vz - o.vz) * nz;
          if (vn < 0) {
            const imp = -0.92 * vn;
            b.vx += imp * nx;
            b.vz += imp * nz;
            o.vx -= imp * nx;
            o.vz -= imp * nz;
          }
        }
      }

      // Bottom Center Drain Check
      if (b.z > BOARD.BOTTOM + 0.55) {
        this._removeBall(bi);
        if (this.balls.length === 0) {
          this.spawnBallInPlunger();
          if (this.cb.onDrain) this.cb.onDrain();
        }
      }
    }
  }

  _updateVisuals(dt) {
    // Subtle physical cabinet nudge jostle decay
    this.nudgeJostle.multiplyScalar(Math.pow(0.08, dt));
    this.root.position.set(this.nudgeJostle.x, 0, this.nudgeJostle.y);

    // 1. Balls, Powerup Skins & Luminous Comet Trails!
    const isSnow = this.giantSnowballTimer > 0;
    const isOver = this.overdriveTimer > 0;
    for (const b of this.balls) {
      if (b.captured) continue;
      b.mesh.position.set(b.x, b.r, b.z);
      b.mesh.scale.setScalar(b.r / BOARD.BALL_R);

      const wantMat = isSnow ? this.mats.snowBall : (isOver ? this.mats.emberBall : (b.isBonus ? this.mats.silverBall : this.mats.goldBall));
      if (b.mesh.material !== wantMat) b.mesh.material = wantMat;

      const speed = Math.hypot(b.vx, b.vz);
      if (speed > 0.05) {
        const axis = new THREE.Vector3(b.vz / speed, 0, -b.vx / speed);
        b.mesh.rotateOnWorldAxis(axis, (speed * dt) / b.r);
      }

      // Update comet trail history
      b.history.unshift({ x: b.x, y: b.r, z: b.z });
      if (b.history.length > b.trail.length + 1) b.history.pop();
      const trailCol = isSnow ? '#9ce6ff' : (isOver ? '#ff8e38' : (b.isBonus ? '#cde6ff' : '#ffd972'));
      for (let i = 0; i < b.trail.length; i++) {
        const h = b.history[i + 1];
        const tm = b.trail[i];
        if (h && speed > 2.2) {
          tm.visible = true;
          tm.position.set(h.x, h.y, h.z);
          tm.material.color.set(trailCol);
        } else {
          tm.visible = false;
        }
      }
    }

    // 2. Flippers & Plunger
    for (const f of this.flippers) f.mesh.rotation.y = -f.angle;
    this.plungerGroup.position.z = 4.72 + this.plungerState.pull * 0.58;
    this.plungerSpring.scale.z = 1 - this.plungerState.pull * 0.55;

    // 3. Pop Bumpers & Jewel Skirts
    for (const bmp of this.bumpers) {
      bmp.pulse = Math.max(0, bmp.pulse - dt * 5.2);
      const sc = 1 + Math.sin(bmp.pulse * Math.PI) * 0.15;
      bmp.mesh.scale.set(sc, 1 + bmp.pulse * 0.09, sc);
      if (bmp.halo) bmp.halo.opacity = 0.42 + bmp.pulse * 0.56 + this.fever * 0.18;
      if (bmp.skirtMat) bmp.skirtMat.emissiveIntensity = 0.55 + bmp.pulse * 1.45 + (isOver ? 0.55 : 0);
    }

    // 4. Snowglobe swirling snow & Magnetic Vortex Ring!
    if (this.snowglobeFlakes) {
      const pos = this.snowglobeFlakes.geometry.attributes.position;
      const data = this.snowglobeFlakes.userData.data;
      const mult = 1 + this.snowglobeShake * 4.5 + this.fever * 1.2 + (this.magnetTimer > 0 ? 3.2 : 0);
      for (let i = 0; i < data.length; i++) {
        const f = data[i];
        f.ang += dt * f.spd * mult;
        f.y += (this.snowglobeShake > 0.25 ? dt * 0.85 : -dt * 0.18);
        if (f.y < 0.30) f.y = 0.96;
        if (f.y > 0.98) f.y = 0.34;
        pos.setXYZ(i, Math.cos(f.ang) * f.rad, f.y, Math.sin(f.ang) * f.rad);
      }
      pos.needsUpdate = true;
    }
    if (this.snowglobeVortexRing) {
      this.snowglobeVortexRing.material.opacity = this.magnetTimer > 0 ? (0.45 + 0.35 * Math.sin(this.time * 9)) : 0;
      this.snowglobeVortexRing.scale.setScalar(1 + Math.sin(this.time * 6) * 0.12);
    }

    // 5. Candy-Cane Pinwheel Spinner
    if (this.spinner.vel > 0.05) {
      const dAng = this.spinner.vel * dt;
      this.spinner.angle += dAng;
      this.spinner.accum += dAng;
      this.spinner.vel *= Math.pow(0.955, dt * 60);
      if (this.spinner.accum >= Math.PI * 0.75) {
        this.spinner.accum -= Math.PI * 0.75;
        if (this.cb.onSpinnerClick) this.cb.onSpinnerClick({ x: this.spinner.x, z: this.spinner.z });
      }
      this.spinner.mesh.rotation.x = this.spinner.angle;
    }

    // 6. Gingerbread Drop Targets
    for (const c of this.cookies) {
      const targetRot = c.down ? -Math.PI * 0.47 : 0;
      c.rotX = THREE.MathUtils.lerp(c.rotX, targetRot, Math.min(1, dt * 16));
      c.hinge.rotation.x = c.rotX;
    }

    // 7. Candy-Cane Center Guard Post & Save Lamp
    const targetGuardY = this.candyGuardTimer > 0 ? 0.02 : -0.75;
    this.candyGuard.mesh.position.y = THREE.MathUtils.lerp(this.candyGuard.mesh.position.y, targetGuardY, Math.min(1, dt * 10));
    if (this.candyGuard.saveLamp) {
      this.candyGuard.saveLamp.opacity = this.candyGuardTimer > 0 ? (0.65 + 0.30 * Math.sin(this.time * 10)) : 0.16;
    }

    // 8. Chimney GLSL Flames
    if (this.chimney.fireMat) {
      this.chimney.fireMat.uniforms.uTime.value += dt;
      this.chimney.fireMat.uniforms.uBoost.value = this.chimney.fireBoost + this.fever * 0.35 + (isOver ? 0.65 : 0);
      this.chimney.light.intensity = 2.4 + Math.sin(this.time * 15) * 0.35 + this.chimney.fireBoost * 2.2 + (isOver ? 1.4 : 0);
    }

    // 9. Santa's Sleigh gliding joyfully along the brass Backbox Track Rail!
    if (this.sleigh.mesh) {
      const sleighSpd = (this.treeLightsLit >= 5 ? 1.55 : 0.72) + (this.sleigh.boostTimer > 0 ? 3.2 : 0) + this.fever * 1.4;
      this.sleigh.x += this.sleigh.dir * sleighSpd * dt;
      if (this.sleigh.x > 2.75) { this.sleigh.x = 2.75; this.sleigh.dir = -1; }
      if (this.sleigh.x < -2.75) { this.sleigh.x = -2.75; this.sleigh.dir = 1; }
      this.sleigh.mesh.position.x = this.sleigh.x;
      this.sleigh.mesh.position.y = 0.34 + Math.sin(this.time * 5.2) * 0.04;
      this.sleigh.mesh.scale.x = this.sleigh.dir;
    }

    // 10. Mystery Gift Crate & Giant Jackpot Boss Present
    if (this.mysteryCrate) {
      const mc = this.mysteryCrate;
      mc.spawnT = Math.min(1, mc.spawnT + dt * 4.2);
      mc.mesh.scale.setScalar(1 - Math.pow(1 - mc.spawnT, 3));
      mc.mesh.rotation.y += dt * 1.5;
      mc.mesh.position.y = 0.05 + Math.sin(this.time * 4.5) * 0.05;
    }
    if (this.jackpotBoss) {
      const jb = this.jackpotBoss;
      jb.spawnT = Math.min(1, jb.spawnT + dt * 3.8);
      jb.hitPulse = Math.max(0, jb.hitPulse - dt * 5.0);
      const baseSc = 1 - Math.pow(1 - jb.spawnT, 3);
      jb.mesh.scale.setScalar(baseSc * (1 + Math.sin(jb.hitPulse * Math.PI) * 0.18));
      jb.mesh.rotation.y += dt * 1.9;
      jb.mesh.position.y = 0.06 + Math.sin(this.time * 6.0) * 0.06;
    }

    // 11. Playfield Lamps, Fairy Lights, Tree Star & Ambient Snow Flurry during Fever/Snowball!
    const chaseSpeed = 3.2 + (this.treeLightsLit >= 5 ? 3.0 : 0) + this.fever * 5.5;
    this.insertLamps.forEach((l) => {
      l.mat.opacity = Math.min(0.95, 0.36 + 0.44 * Math.sin(this.time * chaseSpeed + l.phase) + this.fever * 0.25);
    });
    this.fairyLights.forEach((fl) => {
      const p = 0.8 + 0.28 * Math.sin(this.time * chaseSpeed + fl.phase);
      fl.halo.scale.setScalar(fl.baseScale * p);
    });
    if (this.treeStar) this.treeStar.rotation.y += dt * (1.2 + this.fever * 2.8);

    if (this.ambientSnow) {
      const wantOp = this.fever > 0.5 || isSnow ? 0.72 : (this.treeLightsLit >= 5 ? 0.34 : 0.0);
      this.ambientSnow.material.opacity = THREE.MathUtils.lerp(this.ambientSnow.material.opacity, wantOp, dt * 3);
      if (this.ambientSnow.material.opacity > 0.02) {
        const pos = this.ambientSnow.geometry.attributes.position;
        for (let i = 0; i < pos.count; i++) {
          let y = pos.getY(i) - dt * 0.9;
          let z = pos.getZ(i) + dt * 0.45;
          if (y < 0.25) { y = 4.6; z = (Math.random() - 0.5) * 11.4; }
          pos.setY(i, y);
          pos.setZ(i, z);
        }
        pos.needsUpdate = true;
      }
    }

    // 12. Ending Trophy Spin
    if (this.trophyGroup) {
      const s = THREE.MathUtils.lerp(this.trophyGroup.scale.x, 1.0, Math.min(1, dt * 5));
      this.trophyGroup.scale.setScalar(s);
      this.trophyGroup.rotation.y += dt * 0.85;
    }

    // 13. Debris & Sparkle Particles
    for (let i = this.flyingDebris.length - 1; i >= 0; i--) {
      const d = this.flyingDebris[i];
      d.t += dt;
      d.vel.y -= 11.0 * dt;
      d.mesh.position.addScaledVector(d.vel, dt);
      d.mesh.rotation.x += d.angVel.x * dt;
      d.mesh.rotation.y += d.angVel.y * dt;
      d.mesh.rotation.z += d.angVel.z * dt;
      if (d.t >= d.ttl) {
        this.root.remove(d.mesh);
        this.flyingDebris.splice(i, 1);
      }
    }
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.t += dt;
      p.vel.y -= 7.5 * dt;
      p.sprite.position.addScaledVector(p.vel, dt);
      p.sprite.material.opacity = Math.max(0, 1 - p.t / p.ttl);
      if (p.t >= p.ttl) {
        this.root.remove(p.sprite);
        p.sprite.material.dispose();
        this.particles.splice(i, 1);
      }
    }
  }
}
