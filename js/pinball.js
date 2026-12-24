import * as THREE from '../vendor/three.module.min.js';

// Playfield world dimensions (XZ plane, y = 0 is wood board surface)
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
  SNOWBALL_R: 0.32,
  GRAVITY: 10.8,
  MAX_SPEED: 23.5,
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
        p.x += sin(uTime * 6.5 + p.y * 7.0) * 0.04 * uv.y;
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
        float sway = sin(uv.y * 9.0 - uTime * 7.0) * 0.16 * uv.y;
        float w = mix(0.85, 0.10, pow(uv.y, 0.85));
        float shape = 1.0 - smoothstep(w * 0.35, w, abs(x + sway));
        float fade = smoothstep(1.0, 0.25, uv.y) * smoothstep(0.0, 0.14, uv.y);
        float a = clamp(shape * fade * (1.25 + uBoost * 0.5), 0.0, 1.0);
        if (a < 0.04) discard;
        vec3 col = mix(vec3(0.95, 0.22, 0.04), vec3(1.55, 0.92, 0.32), smoothstep(0.25, 0.85, a));
        gl_FragColor = vec4(col * (1.0 + uBoost * 0.4), a * 0.92);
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
    ear.scale.set(1.2, 0.78, 0.55);
    ear.position.set(side * 0.11 * scale, 0.02 * scale, 0);
    ear.rotation.z = side * -0.18;
    g.add(ear);
  });
  const knot = new THREE.Mesh(new THREE.SphereGeometry(0.055 * scale, 10, 8), mat);
  g.add(knot);
  return g;
}

// Closest point on 2D segment AB to point P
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
    this.treeLightsLit = 0;
    this.treeMaxLights = 10;

    // Physics elements
    this.walls = [];        // { ax, az, bx, bz, bounce, kind }
    this.bumpers = [];      // { x, z, r, kick, kind, mesh, halo, pulse }
    this.flippers = [];     // left & right mechanical flippers
    this.cookies = [];      // 3 knock-down gingerbread targets
    this.balls = [];        // active balls in play!
    this.particles = [];    // 3D spark bursts
    this.flyingDebris = []; // exploded mystery gift box lids & ribbons

    // Contraptions
    this.plungerState = { pull: 0, charging: false, visualZ: 0 };
    this.plungerGroup = null;
    this.plungerSpring = null;
    this.shooterGateOpen = false;
    this.snowglobeFlakes = null;
    this.snowglobeShake = 0;
    this.spinner = { x: -2.58, z: -1.15, halfW: 0.42, angle: 0, vel: 0, mesh: null, accum: 0 };
    this.chimney = { x: 1.40, z: -3.55, r: 0.44, holdBall: null, holdTimer: 0, fireMat: null, fireBoost: 0, light: null };
    this.candyGuard = { x: BOARD.CENTER_X, z: 4.92, r: 0.22, mesh: null, activeY: 0 };
    this.mysteryCrate = null;
    this.crateSpawnTimer = 4.0;
    this.cratePowerupIdx = 0;
    this.treeBulbs = [];
    this.treeStar = null;
    this.treeStarHalo = null;
    this.insertLamps = [];
    this.fairyLights = [];
    this.trophyGroup = null;

    this._initMaterials();
    this._buildLighting();
    this._buildCabinetAndPlayfield();
    this._buildWallsAndSlingshots();
    this._buildFlippersAndPlunger();
    this._buildSnowglobeAndBellBumpers();
    this._buildCandySpinner();
    this._buildGingerbreadBank();
    this._buildChimneyVault();
    this._buildLightUpChristmasTree();
    this._buildCandyGuardPost();
    this._buildTopGarlandMarquee();
  }

  _initMaterials() {
    const t = this.textures;
    this.mats = {
      playfield: new THREE.MeshStandardMaterial({
        map: t.playfield,
        roughness: 0.24,
        metalness: 0.08,
      }),
      mahogany: new THREE.MeshStandardMaterial({
        map: t.mahogany.map,
        bumpMap: t.mahogany.bumpMap,
        bumpScale: 0.025,
        roughness: 0.36,
        metalness: 0.08,
      }),
      darkWood: new THREE.MeshStandardMaterial({
        color: '#230e08',
        roughness: 0.48,
        metalness: 0.08,
      }),
      brass: new THREE.MeshStandardMaterial({
        map: t.brass,
        color: '#f5d47a',
        roughness: 0.22,
        metalness: 0.88,
      }),
      goldBall: new THREE.MeshStandardMaterial({
        color: '#ffd670',
        roughness: 0.14,
        metalness: 0.94,
      }),
      silverBall: new THREE.MeshStandardMaterial({
        color: '#e8eef5',
        roughness: 0.12,
        metalness: 0.94,
      }),
      snowBall: new THREE.MeshStandardMaterial({
        color: '#d8eeff',
        roughness: 0.35,
        metalness: 0.12,
        emissive: '#3b74a8',
        emissiveIntensity: 0.32,
      }),
      crimson: new THREE.MeshStandardMaterial({
        color: '#b81628',
        roughness: 0.28,
        metalness: 0.22,
      }),
      emerald: new THREE.MeshStandardMaterial({
        color: '#155a3a',
        roughness: 0.42,
        metalness: 0.16,
      }),
      cream: new THREE.MeshStandardMaterial({
        color: '#ead9bc',
        roughness: 0.42,
        metalness: 0.04,
      }),
      snow: new THREE.MeshStandardMaterial({
        color: '#b8c6d8',
        roughness: 0.96,
        metalness: 0.02,
      }),
      pine: new THREE.MeshStandardMaterial({
        color: '#14442a',
        roughness: 0.76,
      }),
      pineFrost: new THREE.MeshStandardMaterial({
        color: '#255c3d',
        roughness: 0.72,
      }),
      berry: new THREE.MeshStandardMaterial({
        color: '#cf1828',
        roughness: 0.24,
        metalness: 0.14,
      }),
      candyCane: new THREE.MeshStandardMaterial({
        map: t.candyCane,
        roughness: 0.22,
        metalness: 0.06,
      }),
      stone: new THREE.MeshStandardMaterial({
        map: t.stone,
        roughness: 0.86,
      }),
      giftWrap: new THREE.MeshStandardMaterial({
        map: t.giftWrap,
        roughness: 0.38,
        metalness: 0.14,
      }),
      cookie: new THREE.MeshStandardMaterial({
        color: '#a35d2a',
        roughness: 0.68,
      }),
      glass: new THREE.MeshPhysicalMaterial({
        color: '#f2f7ff',
        roughness: 0.04,
        metalness: 0.02,
        transparent: true,
        opacity: 0.24,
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
    // Rich dark workshop backdrop table extending outside cabinet
    const workbench = new THREE.Mesh(
      new THREE.PlaneGeometry(28, 32),
      new THREE.MeshStandardMaterial({ color: '#170d0a', roughness: 0.92 })
    );
    workbench.rotation.x = -Math.PI / 2;
    workbench.position.y = -0.65;
    this.root.add(workbench);

    // Main Lacquered Wooden Playfield Surface (6.80 x 11.40)
    const board = new THREE.Mesh(new THREE.BoxGeometry(6.84, 0.30, 11.44), this.mats.playfield);
    board.position.set(0, -0.15, 0);
    board.receiveShadow = true;
    this.root.add(board);

    // Thick Carved Victorian Mahogany Outer Cabinet Walls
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

    // Brushed Brass Top Rail Trim & Corner Caps along cabinet edge
    [BOARD.LEFT - 0.21, BOARD.RIGHT + 0.21].forEach((rx) => {
      const strip = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.06, 12.28), this.mats.brass);
      strip.position.set(rx, wallY + wallH * 0.5 + 0.02, 0);
      this.root.add(strip);
    });
    [[-3.62, -5.92], [3.62, -5.92], [-3.62, 5.92], [3.62, 5.92]].forEach(([cx, cz]) => {
      const finial = new THREE.Mesh(new THREE.SphereGeometry(0.16, 14, 12), this.mats.brass);
      finial.position.set(cx, wallY + wallH * 0.5 + 0.04, cz);
      this.root.add(finial);
    });

    // Brass Divider Rail separating right shooter lane from main playfield
    const divLen = 8.40;
    const div = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.52, divLen), this.mats.brass);
    div.position.set(BOARD.DIVIDER_X, 0.26, 1.35);
    div.castShadow = true;
    this.root.add(div);

    // Decorative Bottom Apron Covers flanking the center drain (brass-trimmed mahogany shields)
    const buildApronCorner = (pts) => {
      const shape = new THREE.Shape();
      shape.moveTo(pts[0][0], -pts[0][1]);
      for (let i = 1; i < pts.length; i++) shape.lineTo(pts[i][0], -pts[i][1]);
      shape.closePath();
      const geo = new THREE.ExtrudeGeometry(shape, { depth: 0.40, bevelEnabled: true, bevelThickness: 0.03, bevelSize: 0.03, bevelSegments: 2 });
      geo.rotateX(-Math.PI / 2);
      const mesh = new THREE.Mesh(geo, this.mats.mahogany);
      mesh.position.y = 0.02;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      this.root.add(mesh);
    };
    buildApronCorner([[-3.40, 3.12], [-1.94, 4.22], [-1.94, 5.68], [-3.40, 5.68]]);
    buildApronCorner([[2.48, 3.12], [1.02, 4.22], [1.02, 5.68], [2.48, 5.68]]);

    // Recessed glowing festive insert lamps embedded into center medallion & bonus lanes!
    const lampSpots = [
      { x: -0.46, z: 0.52, col: '#ffd966' },
      { x: -1.10, z: -0.05, col: '#4be894' },
      { x: 0.18, z: -0.05, col: '#4be894' },
      { x: -0.46, z: -3.20, col: '#ff6464' },
      { x: -2.58, z: 0.25, col: '#ffd966' },
      { x: 1.56, z: 0.35, col: '#ffae44' },
    ];
    lampSpots.forEach((ls, idx) => {
      const mat = new THREE.MeshBasicMaterial({ color: ls.col, transparent: true, opacity: 0.55 });
      const disc = new THREE.Mesh(new THREE.CircleGeometry(0.17, 18), mat);
      disc.rotation.x = -Math.PI / 2;
      disc.position.set(ls.x, 0.012, ls.z);
      this.root.add(disc);
      this.insertLamps.push({ mat, phase: idx * 1.1, baseCol: new THREE.Color(ls.col), flash: 0 });
    });
  }

  _addWall(ax, az, bx, bz, bounce = 0.68, kind = 'wall', visibleRail = false) {
    this.walls.push({ ax, az, bx, bz, bounce, kind });
    if (visibleRail) {
      const dx = bx - ax;
      const dz = bz - az;
      const len = Math.hypot(dx, dz);
      const rail = new THREE.Mesh(
        new THREE.CylinderGeometry(0.055, 0.055, len, 10),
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
    // 1. Curved Brass Semicircular Top Arch (14 smooth segments from left wall to right shooter wall!)
    const archCx = 0;
    const archCz = -2.35;
    const archRx = 3.40;
    const archRz = 3.30;
    const segs = 16;
    const archPts = [];
    for (let i = 0; i <= segs; i++) {
      const ang = Math.PI + (i / segs) * Math.PI; // PI (left) -> 1.5*PI (top) -> 2*PI (right)
      archPts.push({ x: archCx + Math.cos(ang) * archRx, z: archCz + Math.sin(ang) * archRz });
    }
    for (let i = 0; i < segs; i++) {
      this._addWall(archPts[i].x, archPts[i].z, archPts[i + 1].x, archPts[i + 1].z, 0.72, 'arch', true);
    }

    // 2. Left & Right Outer Walls
    this._addWall(BOARD.LEFT, -2.35, BOARD.LEFT, BOARD.BOTTOM, 0.65, 'wall');
    this._addWall(BOARD.RIGHT, -2.35, BOARD.RIGHT, BOARD.BOTTOM, 0.65, 'wall');

    // 3. Shooter Lane Inner Divider Wall (from z = -2.85 down to z = +5.65)
    this._addWall(BOARD.DIVIDER_X, -2.85, BOARD.DIVIDER_X, BOARD.BOTTOM, 0.62, 'divider');

    // 4. Lower Inlane Funnels guiding balls cleanly onto the Left & Right Flippers!
    this._addWall(BOARD.LEFT, 3.12, -1.92, 4.20, 0.52, 'inlane', true);
    this._addWall(BOARD.MAIN_RIGHT, 3.12, 1.00, 4.20, 0.52, 'inlane', true);

    // 5. Twin Festive Slingshot Kickers above the Inlanes (ornate burgundy/brass shields + crimson elastic bands!)
    const buildSlingshot = (pts) => {
      // pts[0] -> pts[1] is the active bouncy crimson slingshot hypotenuse!
      this._addWall(pts[0][0], pts[0][1], pts[1][0], pts[1][1], 1.38, 'slingshot', true);
      this._addWall(pts[1][0], pts[1][1], pts[2][0], pts[2][1], 0.65, 'wall', true);
      this._addWall(pts[2][0], pts[2][1], pts[0][0], pts[0][1], 0.65, 'wall', true);

      // Ornate crimson-velvet & gold diamond cap + 3 turned brass posts
      const shape = new THREE.Shape();
      shape.moveTo(pts[0][0], -pts[0][1]);
      shape.lineTo(pts[1][0], -pts[1][1]);
      shape.lineTo(pts[2][0], -pts[2][1]);
      shape.closePath();
      const capGeo = new THREE.ExtrudeGeometry(shape, { depth: 0.16, bevelEnabled: false });
      capGeo.rotateX(-Math.PI / 2);
      const cap = new THREE.Mesh(capGeo, this.mats.crimson);
      cap.position.y = 0.24;
      cap.castShadow = true;
      this.root.add(cap);

      const cx = (pts[0][0] + pts[1][0] + pts[2][0]) / 3;
      const cz = (pts[0][1] + pts[1][1] + pts[2][1]) / 3;
      const emblem = new THREE.Mesh(new THREE.OctahedronGeometry(0.15, 0), this.mats.brass);
      emblem.scale.set(1, 0.35, 1);
      emblem.position.set(cx, 0.44, cz);
      this.root.add(emblem);

      pts.forEach(([px, pz]) => {
        const post = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.12, 0.48, 14), this.mats.brass);
        post.position.set(px, 0.24, pz);
        post.castShadow = true;
        this.root.add(post);
      });
    };

    buildSlingshot([[-2.62, 1.85], [-1.72, 3.15], [-2.78, 2.86]]);
    buildSlingshot([[1.70, 1.85], [0.80, 3.15], [1.86, 2.86]]);

    // 6. Subtle left spinner lane outer guide post
    const guidePost = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.14, 0.52, 14), this.mats.brass);
    guidePost.position.set(-2.06, 0.26, -1.85);
    guidePost.castShadow = true;
    this.root.add(guidePost);
    this.bumpers.push({ x: -2.06, z: -1.85, r: 0.16, kick: 5.5, kind: 'post', mesh: guidePost, halo: null, pulse: 0 });
  }

  _buildFlippersAndPlunger() {
    // Left & Right Sculpted Crimson-and-Brass Mechanical Flippers (authentic 0.67 clear center drain gap!)
    const makeFlipper = (side, px, pz, restAngle, upAngle) => {
      const length = 1.12;
      const g = new THREE.Group();
      g.position.set(px, 0.22, pz);

      // Tapered classic pinball flipper blade
      const pivotCap = new THREE.Mesh(new THREE.CylinderGeometry(0.175, 0.185, 0.42, 18), this.mats.brass);
      pivotCap.castShadow = true;
      g.add(pivotCap);

      const bladeGroup = new THREE.Group();
      const body = new THREE.Mesh(new THREE.BoxGeometry(length, 0.34, 0.23), this.mats.crimson);
      body.position.set(length * 0.5, 0, 0);
      body.castShadow = true;
      bladeGroup.add(body);

      const topBrass = new THREE.Mesh(new THREE.BoxGeometry(length - 0.08, 0.05, 0.12), this.mats.brass);
      topBrass.position.set(length * 0.5, 0.175, 0);
      bladeGroup.add(topBrass);

      const tip = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, 0.34, 14), this.mats.crimson);
      tip.position.set(length, 0, 0);
      tip.castShadow = true;
      bladeGroup.add(tip);

      g.add(bladeGroup);
      this.root.add(g);

      const f = {
        side,
        px,
        pz,
        length,
        rBase: 0.16,
        rTip: 0.11,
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

    // Angle in XZ: 0 = +X, +angle = clockwise toward +Z, -angle = counter-clockwise toward -Z
    this.flippers.push(makeFlipper('left', -1.92, 4.20, 0.44, -0.56));
    this.flippers.push(makeFlipper('right', 1.00, 4.20, Math.PI - 0.44, Math.PI + 0.56));

    // Coiled Brass Spring Plunger in the Right Shooter Lane (x = 3.00)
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

    // Coiled brass spring rings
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
    // 1. CENTERPIECE ILLUMINATED 3D CRYSTAL SNOWGLOBE BUMPER! (-0.46, -1.85)
    const sg = new THREE.Group();
    sg.position.set(BOARD.CENTER_X, 0, -1.85);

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

    // Miniature decorated Christmas tree + tiny crimson cottage inside crystal snowglobe bumper!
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

    // Tiny crimson alpine cottage beside the tree inside the snowglobe
    const cabin = new THREE.Mesh(new THREE.BoxGeometry(0.20, 0.18, 0.18), this.mats.crimson);
    cabin.position.set(0.18, 0.37, 0.08);
    sg.add(cabin);
    const roof = new THREE.Mesh(new THREE.ConeGeometry(0.17, 0.14, 4), this.mats.snow);
    roof.rotation.y = Math.PI / 4;
    roof.position.set(0.18, 0.52, 0.08);
    sg.add(roof);

    // Swirling 3D snow particles inside snowglobe bumper
    const fCount = 28;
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

    const sgHaloMat = new THREE.MeshBasicMaterial({ color: '#ffd966', transparent: true, opacity: 0.55, blending: THREE.AdditiveBlending, depthWrite: false });
    const sgHalo = new THREE.Mesh(new THREE.RingGeometry(0.60, 0.78, 32), sgHaloMat);
    sgHalo.rotation.x = -Math.PI / 2;
    sgHalo.position.y = 0.018;
    sg.add(sgHalo);

    this.root.add(sg);
    this.bumpers.push({ x: BOARD.CENTER_X, z: -1.85, r: 0.62, kick: 11.4, kind: 'snowglobe', mesh: sg, halo: sgHaloMat, pulse: 0 });

    // 2. TWIN ANTIQUE BRASS JINGLE-BELL POP BUMPERS flanking lower-center!
    const bellSpots = [
      { x: -1.66, z: -0.58, col: '#55ee9c' },
      { x:  0.76, z: -0.58, col: '#ff6e72' },
    ];
    bellSpots.forEach((bs) => {
      const bg = new THREE.Group();
      bg.position.set(bs.x, 0, bs.z);

      const pedestal = new THREE.Mesh(new THREE.CylinderGeometry(0.36, 0.42, 0.24, 20), this.mats.crimson);
      pedestal.position.y = 0.12;
      pedestal.castShadow = true;
      bg.add(pedestal);

      const bell = new THREE.Mesh(new THREE.SphereGeometry(0.35, 22, 18), this.mats.brass);
      bell.position.y = 0.44;
      bell.castShadow = true;
      bg.add(bell);

      const band = new THREE.Mesh(new THREE.TorusGeometry(0.36, 0.032, 8, 24), this.mats.brass);
      band.rotation.x = Math.PI / 2;
      band.position.y = 0.44;
      bg.add(band);

      const bow = createBowMesh(this.mats.crimson, 1.35);
      bow.position.set(0, 0.80, 0);
      bg.add(bow);

      const haloMat = new THREE.MeshBasicMaterial({ color: bs.col, transparent: true, opacity: 0.50, blending: THREE.AdditiveBlending, depthWrite: false });
      const halo = new THREE.Mesh(new THREE.RingGeometry(0.42, 0.56, 28), haloMat);
      halo.rotation.x = -Math.PI / 2;
      halo.position.y = 0.018;
      bg.add(halo);

      this.root.add(bg);
      this.bumpers.push({ x: bs.x, z: bs.z, r: 0.44, kick: 10.6, kind: 'bell', mesh: bg, halo: haloMat, pulse: 0 });
    });
  }

  _buildCandySpinner() {
    // Left Orbit Lane Peppermint Candy-Cane Pinwheel Spinner (-2.58, -1.15)
    const sg = new THREE.Group();
    sg.position.set(this.spinner.x, 0, this.spinner.z);

    // Overhead brass arch gate straddling the lane
    [-0.46, 0.46].forEach((ox) => {
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.065, 0.92, 10), this.mats.brass);
      post.position.set(ox, 0.46, 0);
      sg.add(post);
    });
    const crossbar = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 0.98, 10), this.mats.brass);
    crossbar.rotation.z = Math.PI / 2;
    crossbar.position.y = 0.86;
    sg.add(crossbar);

    // Spinning Peppermint Candy-Cane Paddle suspended from axle!
    const paddle = new THREE.Mesh(new THREE.BoxGeometry(0.76, 0.56, 0.075), this.mats.candyCane);
    paddle.position.y = 0.54;
    paddle.castShadow = true;
    const pivot = new THREE.Group();
    pivot.position.y = 0.62;
    paddle.position.y = -0.06;
    pivot.add(paddle);
    sg.add(pivot);

    this.root.add(sg);
    this.spinner.mesh = pivot;
  }

  _buildGingerbreadBank() {
    // 3 Sculpted Knock-Down 3D Gingerbread Cookie Targets along Right Mid-Bank!
    const zPositions = [-0.45, 0.35, 1.15];
    zPositions.forEach((cz, idx) => {
      const cg = new THREE.Group();
      cg.position.set(2.04, 0.04, cz);
      cg.rotation.y = -Math.PI / 2;

      // Slot bezel in board
      const slot = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.05, 0.16), this.mats.brass);
      slot.position.y = 0.0;
      cg.add(slot);

      // Hinged Gingerbread Cookie target figure
      const hinge = new THREE.Group();
      hinge.position.y = 0.02;

      const body = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.32, 0.08), this.mats.cookie);
      body.position.y = 0.24;
      body.castShadow = true;
      hinge.add(body);

      const head = new THREE.Mesh(new THREE.CylinderGeometry(0.145, 0.145, 0.084, 14), this.mats.cookie);
      head.rotation.x = Math.PI / 2;
      head.position.y = 0.49;
      hinge.add(head);

      const arms = new THREE.Mesh(new THREE.BoxGeometry(0.52, 0.10, 0.075), this.mats.cookie);
      arms.position.y = 0.32;
      hinge.add(arms);

      // Icing gumdrop buttons & crimson bow tie!
      [0.20, 0.29].forEach((by, bIdx) => {
        const btn = new THREE.Mesh(
          new THREE.SphereGeometry(0.036, 8, 8),
          bIdx === 0 ? this.mats.berry : this.mats.emerald
        );
        btn.position.set(0, by, 0.048);
        hinge.add(btn);
      });
      const bow = createBowMesh(this.mats.crimson, 0.56);
      bow.position.set(0, 0.38, 0.055);
      hinge.add(bow);

      cg.add(hinge);
      this.root.add(cg);

      this.cookies.push({
        idx,
        x: 2.04,
        z: cz,
        r: 0.30,
        down: false,
        rotX: 0,
        hinge,
      });
    });
  }

  _buildChimneyVault() {
    // Upper-Right Stone Brick Mini Fireplace Chimney Kickout Hole! (+1.40, -3.55)
    const cg = new THREE.Group();
    cg.position.set(this.chimney.x, 0, this.chimney.z);
    cg.rotation.y = -0.58;

    // Dark recessed kickout pit glowing warm orange
    const hole = new THREE.Mesh(
      new THREE.CylinderGeometry(0.38, 0.38, 0.04, 22),
      new THREE.MeshBasicMaterial({ color: '#ff6e1e' })
    );
    hole.position.y = 0.01;
    cg.add(hole);

    const rim = new THREE.Mesh(new THREE.TorusGeometry(0.41, 0.045, 8, 24), this.mats.brass);
    rim.rotation.x = Math.PI / 2;
    rim.position.y = 0.04;
    cg.add(rim);

    // Stone Hearth Arch framing the back of the kickout
    const leftPier = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.92, 0.34), this.mats.stone);
    leftPier.position.set(-0.46, 0.46, -0.26);
    leftPier.castShadow = true;
    const rightPier = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.92, 0.34), this.mats.stone);
    rightPier.position.set(0.46, 0.46, -0.26);
    rightPier.castShadow = true;
    const mantle = new THREE.Mesh(new THREE.BoxGeometry(1.26, 0.18, 0.44), this.mats.mahogany);
    mantle.position.set(0, 0.96, -0.24);
    mantle.castShadow = true;
    const stack = new THREE.Mesh(new THREE.BoxGeometry(0.76, 0.55, 0.32), this.mats.stone);
    stack.position.set(0, 1.30, -0.28);
    cg.add(leftPier, rightPier, mantle, stack);

    // Custom GLSL Flickering Mini Hearth Fire right inside the chimney!
    const fireMat = createMiniFireMaterial();
    const flame = new THREE.Mesh(new THREE.PlaneGeometry(0.68, 0.68, 6, 8), fireMat);
    flame.position.set(0, 0.44, -0.18);
    cg.add(flame);
    this.chimney.fireMat = fireMat;

    const fLight = new THREE.PointLight('#ff8c30', 2.4, 4.8, 1.6);
    fLight.position.set(0, 0.55, 0.05);
    cg.add(fLight);
    this.chimney.light = fLight;

    this.root.add(cg);
  }

  _buildLightUpChristmasTree() {
    // Upper-Left Towering 3D Light-Up Frosted Christmas Tree Meter! (-2.38, -3.55)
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

    const tiers = [
      { r: 0.64, h: 0.58, y: 0.56, mat: this.mats.pine },
      { r: 0.50, h: 0.52, y: 0.94, mat: this.mats.pineFrost },
      { r: 0.36, h: 0.46, y: 1.28, mat: this.mats.pine },
      { r: 0.22, h: 0.38, y: 1.56, mat: this.mats.pineFrost },
    ];
    const bulbColors = ['#ff5a5a', '#ffe072', '#52e896', '#ffae42'];
    let bulbIdx = 0;

    tiers.forEach((tier, tIdx) => {
      const cone = new THREE.Mesh(new THREE.ConeGeometry(tier.r, tier.h, 10), tier.mat);
      cone.position.y = tier.y;
      cone.castShadow = true;
      tg.add(cone);

      const count = 4 - Math.floor(tIdx / 2);
      for (let b = 0; b < count; b++) {
        const ang = (b / count) * Math.PI * 2 + tIdx * 0.6;
        const col = bulbColors[bulbIdx % bulbColors.length];
        const bMat = new THREE.MeshStandardMaterial({
          color: col,
          emissive: col,
          emissiveIntensity: 0.08,
          roughness: 0.25,
        });
        const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.068, 10, 8), bMat);
        bulb.position.set(Math.cos(ang) * tier.r * 0.85, tier.y - 0.12, Math.sin(ang) * tier.r * 0.85);
        tg.add(bulb);
        this.treeBulbs.push({ mat: bMat, tierIndex: bulbIdx, lit: false });
        bulbIdx++;
      }
    });

    // Gilded Star Topper that ignites at 10/10!
    const starMat = new THREE.MeshStandardMaterial({
      color: '#ffd968',
      emissive: '#ffcf54',
      emissiveIntensity: 0.15,
      roughness: 0.2,
      metalness: 0.8,
    });
    const star = new THREE.Mesh(new THREE.OctahedronGeometry(0.16, 0), starMat);
    star.position.y = 1.86;
    tg.add(star);
    this.treeStar = star;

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
    halo.position.y = 1.86;
    halo.scale.set(0.95, 0.95, 1);
    tg.add(halo);
    this.treeStarHalo = halo;

    this.root.add(tg);
    // Solid bumper base around the tree pot so balls bounce off it cleanly!
    this.bumpers.push({ x: -2.38, z: -3.55, r: 0.58, kick: 8.5, kind: 'tree', mesh: tg, halo: null, pulse: 0 });
  }

  _buildCandyGuardPost() {
    // Retractable Peppermint Candy-Cane Center Drain Guard Post (fully recessed below floor when off!)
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
  }

  _buildTopGarlandMarquee() {
    // Ornate Illuminated Victorian Pinball Backbox Headboard rising behind the Top Arch!
    const bb = new THREE.Group();
    bb.position.set(0, 0.92, BOARD.TOP - 0.36);

    // Carved mahogany backbox cabinet housing
    const housing = new THREE.Mesh(new THREE.BoxGeometry(7.68, 2.75, 0.56), this.mats.mahogany);
    housing.position.set(0, 1.38, -0.18);
    housing.castShadow = true;
    bb.add(housing);

    // Brass top crown molding & brass bezel framing the vintage backlit marquee
    const crown = new THREE.Mesh(new THREE.BoxGeometry(7.92, 0.22, 0.72), this.mats.brass);
    crown.position.set(0, 2.82, -0.14);
    bb.add(crown);

    const bezel = new THREE.Mesh(new THREE.BoxGeometry(7.05, 2.28, 0.14), this.mats.brass);
    bezel.position.set(0, 1.46, 0.08);
    bb.add(bezel);

    // Backlit Vintage Holiday Translite Marquee ("NOEL PINBALL — CHRISTMAS DAY TOYBOX ARCADE")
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

    this.root.add(bb);

    // Festive Pine Garland & Warm Twinkling Fairy Lights draped right along the Backbox Apron!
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

  // ---- INTERACTIVE 3D MYSTERY GIFT CRATE ON PLAYFIELD ----
  spawnMysteryCrate() {
    if (this.mysteryCrate) return;
    const spots = [
      { x: -0.46, z: 0.85 },
      { x: -1.32, z: 0.95 },
      { x:  0.42, z: 0.95 },
      { x: -0.46, z: -0.10 },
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
    const powerups = ['snowball', 'multiball', 'guard'];
    const powerup = powerups[this.cratePowerupIdx++ % powerups.length];
    this.mysteryCrate = { x: spot.x, z: spot.z, r: 0.42, mesh: g, powerup, spawnT: 0 };
  }

  _smashMysteryCrate(ball) {
    const mc = this.mysteryCrate;
    if (!mc) return;

    this._spawnSparkBurst(new THREE.Vector3(mc.x, 0.45, mc.z), 24, '#ffe280');

    // Detach exploded box tumbling out dramatically!
    this.flyingDebris.push({
      mesh: mc.mesh,
      vel: new THREE.Vector3((ball.vx || 2) * 0.25, 5.2, -2.5),
      angVel: new THREE.Vector3(5.5, 6.2, -4.5),
      t: 0,
      ttl: 0.72,
    });
    this.mysteryCrate = null;
    this.crateSpawnTimer = 10.5;

    let label = '';
    if (mc.powerup === 'multiball' && this.balls.length < 3) {
      this.spawnBonusBall(0, -3.2);
      label = '★ GIFT SURPRISE: BELL MULTIBALL!';
    } else if (mc.powerup === 'snowball') {
      this.giantSnowballTimer = 8.5;
      label = '❄ GIFT SURPRISE: GIANT SNOWBALL 2X!';
    } else {
      this.candyGuardTimer = 10.5;
      label = '✦ GIFT SURPRISE: CANDY-CANE GUARD!';
    }
    this.advanceTreeLight(2);
    if (this.cb.onGiftSmash) this.cb.onGiftSmash(mc.powerup, label);
  }

  // ---- BALL SPAWNING & LAUNCHING ----
  spawnBallInPlunger() {
    // Only spawn in plunger if no ball currently waiting in plunger lane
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
    });
    this.shooterGateOpen = true;
  }

  spawnBonusBall(x = 1.25, z = -3.10) {
    if (this.balls.length >= 3) return;
    const mesh = new THREE.Mesh(new THREE.SphereGeometry(BOARD.BALL_R, 20, 16), this.mats.silverBall);
    mesh.castShadow = true;
    mesh.position.set(x, BOARD.BALL_R, z);
    this.root.add(mesh);
    this.balls.push({
      x,
      z,
      vx: -4.2 - Math.random() * 2.5,
      vz: 3.4 + Math.random() * 2.0,
      r: BOARD.BALL_R,
      inShooter: false,
      captured: false,
      isBonus: true,
      mesh,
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
    const power = powerOverride !== null ? powerOverride : Math.max(0.72, this.plungerState.pull);
    shooterBall.vz = -(17.6 + power * 4.4 + (Math.random() - 0.5) * 1.1);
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
    if (pressed && !was && this.cb.onFlipper) {
      this.cb.onFlipper(side);
    }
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
      // TREE FULLY LIT -> GOLDEN STAR IGNITES + CHRISTMAS FEVER + BONUS MULTIBALL!
      this.treeStar.material.emissiveIntensity = 2.2;
      this.treeStarHalo.material.opacity = 0.92;
      this.fever = 1.0;
      this._spawnSparkBurst(new THREE.Vector3(-2.38, 1.88, -3.55), 32, '#ffe888');
      this.spawnBonusBall(-1.6, -2.5);
      if (this.cb.onTreeLit) this.cb.onTreeLit();
    }
  }

  // ---- SHOWSTOPPER 3D ENDING TROPHY ON CENTER MEDALLION ----
  showEndingTrophy(rank = 'S') {
    if (this.mysteryCrate) {
      this.root.remove(this.mysteryCrate.mesh);
      this.mysteryCrate = null;
    }
    if (this.trophyGroup) {
      this.root.remove(this.trophyGroup);
      this.trophyGroup = null;
    }
    const g = new THREE.Group();
    g.position.set(BOARD.CENTER_X, 0.05, 0.85);
    g.scale.setScalar(0.05);

    const ped = new THREE.Mesh(new THREE.CylinderGeometry(0.74, 0.86, 0.24, 28), this.mats.darkWood);
    ped.position.y = 0.12;
    ped.castShadow = true;
    g.add(ped);

    const trim = new THREE.Mesh(new THREE.TorusGeometry(0.76, 0.04, 10, 32), this.mats.brass);
    trim.rotation.x = Math.PI / 2;
    trim.position.y = 0.24;
    g.add(trim);

    if (rank === 'S' || rank === 'A') {
      // Grand Golden Jingle Bell Trophy with Velvet Bow & Crown!
      const bell = new THREE.Mesh(new THREE.SphereGeometry(0.62, 26, 20), this.mats.brass);
      bell.position.y = 0.86;
      bell.castShadow = true;
      g.add(bell);
      const band = new THREE.Mesh(new THREE.TorusGeometry(0.63, 0.045, 10, 28), this.mats.brass);
      band.rotation.x = Math.PI / 2;
      band.position.y = 0.86;
      g.add(band);
      const bow = createBowMesh(this.mats.crimson, 2.5);
      bow.position.y = 1.50;
      g.add(bow);
      const star = new THREE.Mesh(
        new THREE.OctahedronGeometry(0.18, 0),
        new THREE.MeshBasicMaterial({ color: new THREE.Color('#ffea8a').multiplyScalar(1.9) })
      );
      star.position.y = 1.76;
      g.add(star);
    } else {
      // Festive Silver Bell + Candy Cane Keepsake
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
    this._spawnSparkBurst(new THREE.Vector3(BOARD.CENTER_X, 1.2, 0.85), 36, '#ffe688');
  }

  resetForNewRun() {
    this.balls.forEach((b) => this.root.remove(b.mesh));
    this.balls = [];
    this.chimney.holdBall = null;
    this.chimney.holdTimer = 0;

    if (this.mysteryCrate) {
      this.root.remove(this.mysteryCrate.mesh);
      this.mysteryCrate = null;
    }
    if (this.trophyGroup) {
      this.root.remove(this.trophyGroup);
      this.trophyGroup = null;
    }

    this.cookies.forEach((c) => {
      c.down = false;
      c.rotX = 0;
      c.hinge.rotation.x = 0;
    });

    this.treeLightsLit = 0;
    this.treeBulbs.forEach((b) => {
      b.lit = false;
      b.mat.emissiveIntensity = 0.08;
    });
    this.treeStar.material.emissiveIntensity = 0.15;
    this.treeStarHalo.material.opacity = 0;

    this.fever = 0;
    this.giantSnowballTimer = 0;
    this.candyGuardTimer = 0;
    this.crateSpawnTimer = 2.8;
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
      const sz = 0.22 + Math.random() * 0.24;
      sp.scale.set(sz, sz, 1);
      this.root.add(sp);
      const ang = Math.random() * Math.PI * 2;
      const spd = 1.6 + Math.random() * 3.8;
      this.particles.push({
        sprite: sp,
        vel: new THREE.Vector3(Math.cos(ang) * spd, 2.0 + Math.random() * 3.2, Math.sin(ang) * spd),
        t: 0,
        ttl: 0.45 + Math.random() * 0.30,
      });
    }
  }

  // ---- SUBSTEPPED RIGID-BODY PHYSICS ENGINE (8 substeps/frame!) ----
  update(dt, playing = true) {
    this.time += dt;
    this.chimney.fireBoost = Math.max(0, this.chimney.fireBoost - dt * 1.4);
    this.snowglobeShake = Math.max(0, this.snowglobeShake - dt * 1.6);

    if (playing) {
      if (this.giantSnowballTimer > 0) this.giantSnowballTimer = Math.max(0, this.giantSnowballTimer - dt);
      if (this.candyGuardTimer > 0) this.candyGuardTimer = Math.max(0, this.candyGuardTimer - dt);

      // Plunger charge animation
      if (this.plungerState.charging && this.hasBallInShooter()) {
        this.plungerState.pull = Math.min(1, this.plungerState.pull + dt * 1.35);
      } else if (!this.plungerState.charging) {
        this.plungerState.pull = Math.max(0, this.plungerState.pull - dt * 6.5);
      }

      // Mystery Gift Crate spawner
      if (!this.mysteryCrate && !this.hasBallInShooter()) {
        this.crateSpawnTimer -= dt;
        if (this.crateSpawnTimer <= 0) {
          this.spawnMysteryCrate();
        }
      }

      // Chimney captured ball kickout timer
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
          b.vx = -6.8 - Math.random() * 2.2;
          b.vz = 7.6 + Math.random() * 2.4;
          this._spawnSparkBurst(new THREE.Vector3(this.chimney.x, 0.55, this.chimney.z), 26, '#ffcf68');
          if (this.cb.onChimneyKickout) this.cb.onChimneyKickout();
        }
      }

      // Run 8 physics substeps for rock-solid zero-tunnel pinball collisions!
      const SUBSTEPS = 8;
      const subDt = dt / SUBSTEPS;
      for (let s = 0; s < SUBSTEPS; s++) {
        this._stepPhysics(subDt);
      }
    }

    this._updateVisuals(dt);
  }

  _stepPhysics(dt) {
    // 1. Update mechanical flipper rotation & angular velocity
    for (const f of this.flippers) {
      f.prevAngle = f.angle;
      const target = f.pressed ? f.upAngle : f.restAngle;
      const speed = f.pressed ? 21.0 : 14.5;
      const diff = target - f.angle;
      const step = Math.sign(diff) * Math.min(Math.abs(diff), speed * dt);
      f.angle += step;
      f.angVel = (f.angle - f.prevAngle) / dt;
    }

    // 2. Step each active ball
    const targetR = this.giantSnowballTimer > 0 ? BOARD.SNOWBALL_R : BOARD.BALL_R;
    for (let bi = this.balls.length - 1; bi >= 0; bi--) {
      const b = this.balls[bi];
      if (b.captured) continue;

      b.r = targetR;

      // Apply playfield gravity (+Z down slope)
      if (!b.inShooter || b.vz < -0.2 || b.z < 4.30) {
        b.vz += BOARD.GRAVITY * dt;
      }

      // Gentle air/wood rolling friction
      b.vx *= Math.pow(0.996, dt * 60);
      b.vz *= Math.pow(0.996, dt * 60);

      // Clamp max velocity
      const spd = Math.hypot(b.vx, b.vz);
      if (spd > BOARD.MAX_SPEED) {
        const s = BOARD.MAX_SPEED / spd;
        b.vx *= s;
        b.vz *= s;
      }

      b.x += b.vx * dt;
      b.z += b.vz * dt;

      // Plunger floor rest when sitting inside shooter lane
      if (b.inShooter) {
        const restZ = 4.38 + this.plungerState.pull * 0.55;
        if (b.z > restZ) {
          b.z = restZ;
          if (b.vz > 0) b.vz = 0;
        }
        // Keep neatly centered inside shooter channel until exiting top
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
        // Once ball exits shooter lane into upper main arena, snap one-way gate shut!
        if (b.x < BOARD.DIVIDER_X - 0.15) {
          b.inShooter = false;
          this.shooterGateOpen = false;
        }
      } else {
        // One-way gate prevents main playfield balls from falling back down shooter lane
        if (b.x > BOARD.DIVIDER_X - b.r - 0.04 && b.z > -2.95) {
          b.x = BOARD.DIVIDER_X - b.r - 0.04;
          if (b.vx > 0) b.vx = -b.vx * 0.65;
        }
      }

      // 3. Static walls, curved arch, inlanes & slingshots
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
              const kick = Math.max(10.5, -vn * w.bounce);
              b.vx += nx * (kick - vn);
              b.vz += nz * (kick - vn);
              this._spawnSparkBurst(new THREE.Vector3(cp.x, 0.3, cp.z), 8, '#ff9a68');
              if (this.cb.onSlingshot) this.cb.onSlingshot();
            } else {
              b.vx -= (1 + w.bounce) * vn * nx;
              b.vz -= (1 + w.bounce) * vn * nz;
              if (-vn > 3.2 && this.cb.onRubberBounce) this.cb.onRubberBounce(-vn);
            }
          }
        }
      }

      // 4. Mechanical Flippers (Capsule + Real Rotational Impulse!)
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

          // Tangential surface velocity of rotating flipper blade at contact point!
          const rx = cp.x - f.px;
          const rz = cp.z - f.pz;
          const vfx = -f.angVel * rz;
          const vfz =  f.angVel * rx;

          const relVx = b.vx - vfx;
          const relVz = b.vz - vfz;
          const relVn = relVx * nx + relVz * nz;
          if (relVn < 0) {
            const rest = Math.abs(f.angVel) > 2 ? 0.86 : 0.45;
            b.vx -= (1 + rest) * relVn * nx;
            b.vz -= (1 + rest) * relVn * nz;

            // Extra crisp arcade upward snap when actively swinging up!
            const swingingUp = (f.side === 'left' && f.angVel < -2) || (f.side === 'right' && f.angVel > 2);
            if (swingingUp) {
              const lever = 0.55 + cp.t * 0.65;
              b.vx += nx * 2.8 * lever;
              b.vz += nz * 3.4 * lever - 2.4 * lever;
            }
          }
        }
      }

      // 5. Pop Bumpers (Snowglobe + Twin Brass Bells + Tree Base + Guide Post)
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
          const outSpeed = Math.max(bmp.kick, Math.hypot(b.vx, b.vz) * 0.88);
          b.vx = nx * outSpeed;
          b.vz = nz * outSpeed;
          bmp.pulse = 1.0;

          if (bmp.kind === 'snowglobe') {
            this.snowglobeShake = 1.0;
            this._spawnSparkBurst(new THREE.Vector3(bmp.x + nx * bmp.r, 0.5, bmp.z + nz * bmp.r), 14, '#fff2b0');
            this.advanceTreeLight(1);
            if (this.cb.onSnowglobeHit) this.cb.onSnowglobeHit();
          } else if (bmp.kind === 'bell') {
            this._spawnSparkBurst(new THREE.Vector3(bmp.x + nx * bmp.r, 0.42, bmp.z + nz * bmp.r), 12, '#ffd968');
            this.advanceTreeLight(1);
            if (this.cb.onBellHit) this.cb.onBellHit();
          } else if (bmp.kind === 'tree') {
            this._spawnSparkBurst(new THREE.Vector3(bmp.x + nx * bmp.r, 0.4, bmp.z + nz * bmp.r), 10, '#6cf2a8');
            this.advanceTreeLight(1);
            if (this.cb.onBellHit) this.cb.onBellHit();
          }
        }
      }

      // 6. Retractable Candy-Cane Center Drain Guard Post!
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
          b.vz = -Math.abs(nz * 11.2) - 4.2;
          this._spawnSparkBurst(new THREE.Vector3(cg.x, 0.45, cg.z), 12, '#ff7882');
          if (this.cb.onSlingshot) this.cb.onSlingshot();
        }
      }

      // 7. Knock-Down 3D Gingerbread Cookie Drop Targets!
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
          this._spawnSparkBurst(new THREE.Vector3(c.x, 0.42, c.z), 14, '#ffba5a');
          this.advanceTreeLight(1);

          const droppedCount = this.cookies.filter((k) => k.down).length;
          const allDown = droppedCount === this.cookies.length;
          if (this.cb.onCookieDrop) this.cb.onCookieDrop(droppedCount, allDown);

          if (allDown) {
            // Reset bank shortly & unleash Gingerbread Multiball!
            this.spawnBonusBall(1.4, -2.9);
            setTimeout(() => {
              this.cookies.forEach((k) => { k.down = false; });
            }, 950);
          }
        }
      }

      // 8. Left Lane Peppermint Candy-Cane Spinner pass-through!
      if (Math.abs(b.x - this.spinner.x) < this.spinner.halfW && Math.abs(b.z - this.spinner.z) < 0.24) {
        if (Math.abs(b.vz) > 1.8) {
          this.spinner.vel += Math.abs(b.vz) * 1.15;
          this.spinner.vel = Math.min(48, this.spinner.vel);
        }
      }

      // 9. Upper-Right Stone Fireplace Chimney Kickout Hole!
      if (!this.chimney.holdBall && !b.inShooter) {
        const dist = Math.hypot(b.x - this.chimney.x, b.z - this.chimney.z);
        if (dist < this.chimney.r) {
          this.chimney.holdBall = b;
          this.chimney.holdTimer = 0.62;
          b.captured = true;
          b.vx = 0;
          b.vz = 0;
          b.mesh.visible = false;
          this.advanceTreeLight(2);
          this._spawnSparkBurst(new THREE.Vector3(this.chimney.x, 0.35, this.chimney.z), 18, '#ff9d3b');
        }
      }

      // 10. Interactive 3D Mystery Gift Crate Smash!
      if (this.mysteryCrate && !b.inShooter) {
        const mc = this.mysteryCrate;
        const dist = Math.hypot(b.x - mc.x, b.z - mc.z);
        if (dist < b.r + mc.r) {
          this._smashMysteryCrate(b);
        }
      }

      // 11. Ball-to-Ball Multiball Collisions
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
          const dvx = b.vx - o.vx;
          const dvz = b.vz - o.vz;
          const vn = dvx * nx + dvz * nz;
          if (vn < 0) {
            const imp = -0.92 * vn;
            b.vx += imp * nx;
            b.vz += imp * nz;
            o.vx -= imp * nx;
            o.vz -= imp * nz;
          }
        }
      }

      // 12. Bottom Center Drain Check
      if (b.z > BOARD.BOTTOM + 0.55) {
        this.root.remove(b.mesh);
        this.balls.splice(bi, 1);
        if (this.balls.length === 0) {
          this.spawnBallInPlunger();
          if (this.cb.onDrain) this.cb.onDrain();
        }
      }
    }
  }

  _updateVisuals(dt) {
    // 1. Update ball mesh positions, Giant Snowball material/scale & physical rolling rotation!
    const isSnow = this.giantSnowballTimer > 0;
    for (const b of this.balls) {
      if (b.captured) continue;
      b.mesh.position.set(b.x, b.r, b.z);
      const sc = b.r / BOARD.BALL_R;
      b.mesh.scale.setScalar(sc);
      const wantMat = isSnow ? this.mats.snowBall : (b.isBonus ? this.mats.silverBall : this.mats.goldBall);
      if (b.mesh.material !== wantMat) b.mesh.material = wantMat;

      // Physically roll ball sphere proportional to XZ displacement
      const speed = Math.hypot(b.vx, b.vz);
      if (speed > 0.05) {
        const axis = new THREE.Vector3(b.vz / speed, 0, -b.vx / speed);
        b.mesh.rotateOnWorldAxis(axis, (speed * dt) / b.r);
      }
    }

    // 2. Flipper & Plunger visuals
    for (const f of this.flippers) {
      f.mesh.rotation.y = -f.angle;
    }
    this.plungerGroup.position.z = 4.72 + this.plungerState.pull * 0.58;
    this.plungerSpring.scale.z = 1 - this.plungerState.pull * 0.55;

    // 3. Pop Bumper recoil & glow halos
    for (const bmp of this.bumpers) {
      bmp.pulse = Math.max(0, bmp.pulse - dt * 5.2);
      const sc = 1 + Math.sin(bmp.pulse * Math.PI) * 0.14;
      bmp.mesh.scale.set(sc, 1 + bmp.pulse * 0.08, sc);
      if (bmp.halo) {
        bmp.halo.opacity = 0.42 + bmp.pulse * 0.55 + this.fever * 0.18;
      }
    }

    // 4. Snowglobe swirling 3D snowflakes!
    if (this.snowglobeFlakes) {
      const pos = this.snowglobeFlakes.geometry.attributes.position;
      const data = this.snowglobeFlakes.userData.data;
      const mult = 1 + this.snowglobeShake * 4.5 + this.fever * 1.2;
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

    // 5. Candy-Cane Spinner rotation & quarter-turn clicks
    if (this.spinner.vel > 0.05) {
      const dAng = this.spinner.vel * dt;
      this.spinner.angle += dAng;
      this.spinner.accum += dAng;
      this.spinner.vel *= Math.pow(0.955, dt * 60);
      if (this.spinner.accum >= Math.PI) {
        this.spinner.accum -= Math.PI;
        if (this.cb.onSpinnerClick) this.cb.onSpinnerClick();
      }
      this.spinner.mesh.rotation.x = this.spinner.angle;
    }

    // 6. Gingerbread Drop-Target snap-down hinges
    for (const c of this.cookies) {
      const targetRot = c.down ? -Math.PI * 0.47 : 0;
      c.rotX = THREE.MathUtils.lerp(c.rotX, targetRot, Math.min(1, dt * 16));
      c.hinge.rotation.x = c.rotX;
    }

    // 7. Retractable Candy-Cane Safety Post (sinks cleanly beneath wood board when off!)
    const targetGuardY = this.candyGuardTimer > 0 ? 0.02 : -0.75;
    this.candyGuard.mesh.position.y = THREE.MathUtils.lerp(this.candyGuard.mesh.position.y, targetGuardY, Math.min(1, dt * 10));

    // 8. Chimney GLSL Flame & Warm Firelight
    if (this.chimney.fireMat) {
      this.chimney.fireMat.uniforms.uTime.value += dt;
      this.chimney.fireMat.uniforms.uBoost.value = this.chimney.fireBoost + this.fever * 0.35;
      this.chimney.light.intensity = 2.4 + Math.sin(this.time * 15) * 0.35 + this.chimney.fireBoost * 2.2;
    }

    // 9. Mystery Gift Crate gentle bob & spin
    if (this.mysteryCrate) {
      const mc = this.mysteryCrate;
      mc.spawnT = Math.min(1, mc.spawnT + dt * 4.2);
      const ease = 1 - Math.pow(1 - mc.spawnT, 3);
      mc.mesh.scale.setScalar(ease);
      mc.mesh.rotation.y += dt * 1.4;
      mc.mesh.position.y = 0.05 + Math.sin(this.time * 4.5) * 0.05;
    }

    // 10. Playfield Insert Lamps, Garland Fairy Lights & Tree Star Twinkle
    this.insertLamps.forEach((l) => {
      const wave = 0.38 + 0.42 * Math.sin(this.time * (3.2 + this.fever * 4) + l.phase);
      l.mat.opacity = Math.min(0.95, wave + this.fever * 0.25);
    });
    this.fairyLights.forEach((fl) => {
      const p = 0.8 + 0.28 * Math.sin(this.time * (3.5 + this.fever * 3) + fl.phase);
      fl.halo.scale.setScalar(fl.baseScale * p);
    });
    if (this.treeStar) {
      this.treeStar.rotation.y += dt * (1.2 + this.fever * 2.5);
    }

    // 11. Ending Trophy Pop-in & Spin
    if (this.trophyGroup) {
      const s = THREE.MathUtils.lerp(this.trophyGroup.scale.x, 1.0, Math.min(1, dt * 5));
      this.trophyGroup.scale.setScalar(s);
      this.trophyGroup.rotation.y += dt * 0.85;
    }

    // 12. Flying Debris & Sparkle Particles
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
