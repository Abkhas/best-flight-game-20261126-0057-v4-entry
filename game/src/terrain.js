// terrain.js — GOLDEN ACRES / WILLOW CREEK VALLEY: patchwork farmland that
// reads as a PLACE, not a course. Five named fields in different colours
// (wheat gold, corn green, fallow brown, river green, hillside tan), a farm
// with a barn + silo + lit farmhouse, a river, a road, a village with lit
// windows, a windmill, power lines and orchard rows. groundHeight(x, z) is
// the single source of truth — flight model, spray and camera all read it.

import * as THREE from 'three';

export const STRIP = { x: 0, z: 300, y: 52, r: 42, len: 400, wid: 30 }; // GOLDEN ACRES STRIP RWY 09/27
export const FIELDS = [
  { id: 1, name: 'FIELD A · WHEAT', crop: 'WHEAT', cx: 0, cz: -300, w: 200, d: 140, y: 54, passes: 3, ha: 3.2, color: 0xd8a93c },
  { id: 2, name: 'FIELD B · CORN', crop: 'CORN', cx: -420, cz: -320, w: 180, d: 130, y: 56, passes: 2, ha: 2.3, color: 0x4a7a2e },
  { id: 3, name: 'FIELD C · ORCHARD', crop: 'ORCHARD', cx: 420, cz: -360, w: 160, d: 120, y: 55, passes: 2, ha: 1.9, color: 0x5a8a3a },
  { id: 4, name: 'FIELD D · RIVER', crop: 'RIVER FIELD', cx: -380, cz: -680, w: 200, d: 140, y: 52, passes: 2, ha: 2.8, color: 0x6a9a4a },
  { id: 5, name: 'FIELD E · HILLSIDE', crop: 'HILLSIDE', cx: 400, cz: -720, w: 170, d: 120, y: 68, passes: 2, ha: 2.2, color: 0xb89a5a },
];
export const FARM = { x: -150, z: 140, y: 53 };
export const VILLAGE = { x: 560, z: 180, y: 54 };
export const WINDMILL = { x: 300, z: 60, y: 53 };

function hash(x, z) {
  const s = Math.sin(x * 127.1 + z * 311.7) * 43758.5453;
  return s - Math.floor(s);
}
function noise(x, z) {
  const xi = Math.floor(x), zi = Math.floor(z);
  const xf = x - xi, zf = z - zi;
  const u = xf * xf * (3 - 2 * xf), v = zf * zf * (3 - 2 * zf);
  const a = hash(xi, zi), b = hash(xi + 1, zi), c = hash(xi, zi + 1), d = hash(xi + 1, zi + 1);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
function smooth(t) { const x = Math.max(0, Math.min(1, t)); return x * x * (3 - 2 * x); }

function baseHeight(x, z) {
  let h = 50 + 7 * noise(x * 0.004, z * 0.004) + 3 * noise(x * 0.02, z * 0.02);
  // gentle hills rising at the valley edges, so the valley reads as a valley
  const edge = Math.max(0, (Math.abs(x) - 850) / 300) + Math.max(0, (-z - 900) / 300) + Math.max(0, (z - 650) / 300);
  h += edge * edge * 60;
  // the hillside field sits higher than the valley floor
  const dE = Math.hypot(x - 400, z + 720);
  h += 16 * Math.exp(-(dE * dE) / (260 * 260));
  return h;
}

function flatBlend(x, z, cx, cz, r) {
  const d = Math.hypot(x - cx, z - cz);
  return smooth((d - r * 0.55) / (r * 0.75));
}

export function groundHeight(x, z) {
  let h = baseHeight(x, z);
  for (const f of FIELDS) {
    const b = flatBlend(x, z, f.cx, f.cz, Math.max(f.w, f.d) * 0.62);
    h = f.y * (1 - b) + h * b;
  }
  const sb = flatBlend(x, z, STRIP.x, STRIP.z, 240);
  h = STRIP.y * (1 - sb) + h * sb;
  const fb = flatBlend(x, z, FARM.x, FARM.z, 90);
  h = FARM.y * (1 - fb) + h * fb;
  const vb = flatBlend(x, z, VILLAGE.x, VILLAGE.z, 110);
  h = VILLAGE.y * (1 - vb) + h * vb;
  return h;
}

export function fieldAt(x, z) {
  for (const f of FIELDS) {
    if (Math.abs(x - f.cx) <= f.w / 2 && Math.abs(z - f.cz) <= f.d / 2) return f;
  }
  return null;
}

function gradientTexture(stops, w = 16, h = 512) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const g = c.getContext('2d');
  const grad = g.createLinearGradient(0, 0, 0, h);
  for (const [at, col] of stops) grad.addColorStop(at, col);
  g.fillStyle = grad; g.fillRect(0, 0, w, h);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function glowSprite(color = '#ffd27f') {
  const c = document.createElement('canvas'); c.width = 64; c.height = 64;
  const g = c.getContext('2d');
  const grad = g.createRadialGradient(32, 32, 2, 32, 32, 30);
  grad.addColorStop(0, color); grad.addColorStop(0.35, color + 'aa'); grad.addColorStop(1, color + '00');
  g.fillStyle = grad; g.fillRect(0, 0, 64, 64);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

const labelSprites = []; // every floating place-name label, for cockpit/title hiding
function makeLabel(text, scale = 1) {
  const c = document.createElement('canvas'); c.width = 512; c.height = 96;
  const g = c.getContext('2d');
  g.fillStyle = 'rgba(3,7,15,0.72)';
  g.beginPath(); g.roundRect(6, 10, 500, 76, 14); g.fill();
  g.strokeStyle = 'rgba(255,210,127,0.85)'; g.lineWidth = 3; g.stroke();
  g.fillStyle = '#ffd27f'; g.font = 'bold 40px "Courier New", monospace';
  g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText(text, 256, 50);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: t, transparent: true, depthWrite: false }));
  sp.scale.set(110 * scale, 20.6 * scale, 1);
  labelSprites.push(sp);
  return sp;
}

function ribbon(path, width, yOff, color, opacity = 0.95) {
  const pts = [];
  for (let i = 0; i < path.length; i++) {
    const [x, z] = path[i];
    pts.push([x, groundHeight(x, z) + yOff, z]);
  }
  const posArr = new Float32Array(pts.length * 2 * 3);
  const idx = [];
  for (let i = 0; i < pts.length; i++) {
    const [x, y, z] = pts[i];
    const [nx, , nz] = pts[Math.min(i + 1, pts.length - 1)];
    const [px, , pz] = pts[Math.max(i - 1, 0)];
    let dx = nx - px, dz = nz - pz;
    const len = Math.hypot(dx, dz) || 1; dx /= len; dz /= len;
    const ox = -dz * width / 2, oz = dx * width / 2;
    posArr.set([x + ox, y, z + oz], i * 6);
    posArr.set([x - ox, y, z - oz], i * 6 + 3);
    if (i > 0) { const a = (i - 1) * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(posArr, 3));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  return new THREE.Mesh(geo, new THREE.MeshBasicMaterial({
    color, transparent: opacity < 1, opacity, side: THREE.DoubleSide,
  }));
}

export function buildWorld(scene) {
  const world = {
    tick: () => {}, fields: [], strip: null, windmillBlades: null,
    groundHeight, markNext: null, setWeather: null, clouds: [], fieldMeshes: {},
    labels: labelSprites, // floating place-name labels — hidden in cockpit + title views
  };

  // --- golden-hour sky: warm amber band low, blue overhead ---
  const skyTex = gradientTexture([
    [0.0, '#1a2a4a'], [0.38, '#3a5a8a'], [0.58, '#c98a4a'],
    [0.68, '#f0b060'], [0.76, '#e08a4e'], [0.84, '#5a3a3a'], [1.0, '#1a2233'],
  ]);
  const sky = new THREE.Mesh(
    new THREE.CylinderGeometry(3600, 3600, 1700, 32, 1, true),
    new THREE.MeshBasicMaterial({ map: skyTex, side: THREE.BackSide, fog: false }),
  );
  sky.position.y = 300; scene.add(sky);

  const sun = new THREE.DirectionalLight(0xffd9a0, 1.4);
  sun.position.set(-900, 320, 700); scene.add(sun);
  scene.add(new THREE.AmbientLight(0x8a7a6a, 1.9));
  scene.fog = new THREE.Fog(0xd8a86a, 600, 3200);
  world.setWeather = (mode) => {
    if (mode === 'rain') { scene.fog.near = 200; scene.fog.far = 1400; scene.fog.color.set(0x6a7078); }
    else { scene.fog.near = 600; scene.fog.far = 3200; scene.fog.color.set(0xd8a86a); }
  };

  // --- terrain: displaced plane, vertex-coloured pasture / fallow / woods ---
  const SIZE = 4200, SEG = 96;
  const geo = new THREE.PlaneGeometry(SIZE, SIZE, SEG, SEG);
  geo.rotateX(-Math.PI / 2);
  const pos = geo.attributes.position;
  const colors = new Float32Array(pos.count * 3);
  const pasture = new THREE.Color(0x7a9a4a), fallow = new THREE.Color(0x8a6a42);
  const woods = new THREE.Color(0x3a5a2a), dry = new THREE.Color(0xa89058);
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), z = pos.getZ(i);
    const h = groundHeight(x, z);
    pos.setY(i, h);
    const n = noise(x * 0.02, z * 0.02);
    const n2 = noise(x * 0.008 + 7, z * 0.008 + 3);
    const c = new THREE.Color();
    if (fieldAt(x, z)) c.copy(pasture).lerp(fallow, n * 0.4);
    else if (h > 90) c.copy(woods).lerp(dry, n * 0.3);
    else if (n2 > 0.62) c.copy(pasture).lerp(dry, 0.5);
    else c.copy(pasture).lerp(fallow, 0.25 + n * 0.3);
    colors[i * 3] = c.r; colors[i * 3 + 1] = c.g; colors[i * 3 + 2] = c.b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.computeVertexNormals();
  const terrain = new THREE.Mesh(geo, new THREE.MeshPhongMaterial({
    vertexColors: true, shininess: 12, specular: 0x6a7a5a, flatShading: false,
  }));
  scene.add(terrain);

  // --- the five fields: coloured crop slabs with row stripes + a sprayed
  // overlay that darkens as coverage grows (the sprayed half reads). ---
  for (const f of FIELDS) {
    const slab = new THREE.Mesh(new THREE.PlaneGeometry(f.w, f.d),
      new THREE.MeshPhongMaterial({ color: f.color, shininess: 6 }));
    slab.rotation.x = -Math.PI / 2;
    slab.position.set(f.cx, f.y + 0.6, f.cz);
    scene.add(slab);
    // crop rows: thin dark stripes along the field length
    const rowMat = new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.14 });
    for (let rx = -f.w / 2 + 6; rx < f.w / 2; rx += 12) {
      const row = new THREE.Mesh(new THREE.PlaneGeometry(1.2, f.d), rowMat);
      row.rotation.x = -Math.PI / 2;
      row.position.set(f.cx + rx, f.y + 0.9, f.cz);
      scene.add(row);
    }
    // sprayed overlay: dark green, opacity = coverage (set by main.js)
    const over = new THREE.Mesh(new THREE.PlaneGeometry(f.w, f.d),
      new THREE.MeshBasicMaterial({ color: 0x2a4a1a, transparent: true, opacity: 0, depthWrite: false }));
    over.rotation.x = -Math.PI / 2;
    over.position.set(f.cx, f.y + 1.1, f.cz);
    scene.add(over);
    world.fieldMeshes[f.id] = over;
    // field edge marker: gold corner posts + a name label
    const label = makeLabel(f.name, 0.9);
    label.position.set(f.cx, f.y + 34, f.cz);
    scene.add(label);
    world.fields.push({ ...f, mesh: slab, overlay: over });
  }

  // --- WILLOW CREEK river: a blue ribbon winding down the west side ---
  const riverPath = [];
  for (let z = -1000; z <= 800; z += 50) riverPath.push([-560 + 55 * Math.sin(z * 0.0028) + 18 * Math.sin(z * 0.009), z]);
  scene.add(ribbon(riverPath, 14, 0.7, 0x2a6ab0));
  const riverLabel = makeLabel('WILLOW CREEK', 0.9);
  riverLabel.position.set(-560, groundHeight(-560, -520) + 30, -520);
  scene.add(riverLabel);

  // --- the road: farm → village → strip, dark ribbon with pale dashes ---
  const roadPath = [];
  for (let x = -560; x <= 700; x += 50) roadPath.push([x, 480 + 30 * Math.sin(x * 0.002)]);
  scene.add(ribbon(roadPath, 9, 0.5, 0x33302c));
  const road2 = [];
  for (let z = -200; z <= 480; z += 50) road2.push([180 + 15 * Math.sin(z * 0.003), z]);
  scene.add(ribbon(road2, 8, 0.5, 0x33302c));
  const dashMat = new THREE.MeshBasicMaterial({ color: 0xd8d2c4 });
  for (let x = -540; x <= 680; x += 26) {
    const z = 480 + 30 * Math.sin(x * 0.002);
    const d = new THREE.Mesh(new THREE.PlaneGeometry(0.9, 5), dashMat);
    d.rotation.x = -Math.PI / 2;
    d.position.set(x, groundHeight(x, z) + 0.9, z);
    scene.add(d);
  }

  // --- GOLDEN ACRES FARM: red barn, silver silo, farmhouse with lit windows ---
  const farmG = new THREE.Group();
  farmG.position.set(FARM.x, FARM.y, FARM.z);
  const barn = new THREE.Mesh(new THREE.BoxGeometry(22, 12, 14),
    new THREE.MeshPhongMaterial({ color: 0x8a2a22, shininess: 20 }));
  barn.position.set(-8, 6, 0); farmG.add(barn);
  const barnRoof = new THREE.Mesh(new THREE.CylinderGeometry(7, 7, 22, 3, 1),
    new THREE.MeshPhongMaterial({ color: 0x5a2a20 }));
  barnRoof.rotation.z = Math.PI / 2; barnRoof.rotation.y = Math.PI / 2;
  barnRoof.scale.set(1, 1, 0.6); barnRoof.position.set(-8, 12.5, 0); farmG.add(barnRoof);
  const silo = new THREE.Mesh(new THREE.CylinderGeometry(4, 4, 20, 12),
    new THREE.MeshPhongMaterial({ color: 0xb8bcc2, shininess: 60 }));
  silo.position.set(10, 10, -4); farmG.add(silo);
  const siloTop = new THREE.Mesh(new THREE.SphereGeometry(4, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2),
    new THREE.MeshPhongMaterial({ color: 0x8a8e94 }));
  siloTop.position.set(10, 20, -4); farmG.add(siloTop);
  const house = new THREE.Mesh(new THREE.BoxGeometry(14, 8, 10),
    new THREE.MeshPhongMaterial({ color: 0xd8c8a8, shininess: 10 }));
  house.position.set(6, 4, 12); farmG.add(house);
  const houseRoof = new THREE.Mesh(new THREE.ConeGeometry(10, 5, 4),
    new THREE.MeshPhongMaterial({ color: 0x4a3a2a }));
  houseRoof.position.set(6, 10.5, 12); houseRoof.rotation.y = Math.PI / 4; farmG.add(houseRoof);
  const winMat = new THREE.MeshBasicMaterial({ color: 0xffca6a });
  for (const [wx, wy, wz] of [[0, 4, 17.1], [12, 4, 17.1], [6, 4, 7.1], [6, 6, 17.1]]) {
    const w = new THREE.Mesh(new THREE.PlaneGeometry(2.2, 1.8), winMat);
    w.position.set(wx, wy, wz); farmG.add(w);
  }
  const farmGlow = new THREE.Sprite(new THREE.SpriteMaterial({
    map: glowSprite('#ffca6a'), transparent: true, opacity: 0.55, depthWrite: false,
  }));
  farmGlow.scale.set(40, 40, 1); farmGlow.position.set(6, 6, 12); farmG.add(farmGlow);
  scene.add(farmG);
  const farmLabel = makeLabel('GOLDEN ACRES FARM', 1.0);
  farmLabel.position.set(FARM.x, FARM.y + 40, FARM.z);
  scene.add(farmLabel);

  // --- WILLOW CREEK VILLAGE: a dozen houses with lit windows + a church ---
  const houseCols = [0x6a5a48, 0x5a6a7a, 0x7a6a5a, 0x8a7a5a];
  for (let i = 0; i < 12; i++) {
    const x = VILLAGE.x + (hash(i, 53) - 0.5) * 150, z = VILLAGE.z + (hash(i, 59) - 0.5) * 110;
    const h = groundHeight(x, z);
    const g2 = new THREE.Group();
    const walls = new THREE.Mesh(new THREE.BoxGeometry(9, 5, 7),
      new THREE.MeshPhongMaterial({ color: houseCols[i % 4] }));
    walls.position.y = 2.5; g2.add(walls);
    const roof = new THREE.Mesh(new THREE.ConeGeometry(6.8, 4, 4),
      new THREE.MeshPhongMaterial({ color: 0x3a2e26 }));
    roof.position.y = 7; roof.rotation.y = Math.PI / 4; g2.add(roof);
    for (const wx of [-2.2, 2.2]) {
      const w = new THREE.Mesh(new THREE.PlaneGeometry(1.8, 1.4), winMat);
      w.position.set(wx, 2.8, -3.55); w.rotation.y = Math.PI; g2.add(w);
    }
    const glow = new THREE.Sprite(new THREE.SpriteMaterial({
      map: glowSprite('#ffca6a'), transparent: true, opacity: 0.45, depthWrite: false,
    }));
    glow.scale.set(15, 15, 1); glow.position.y = 4; g2.add(glow);
    g2.position.set(x, h, z);
    g2.rotation.y = hash(i, 61) * Math.PI;
    scene.add(g2);
  }
  const church = new THREE.Mesh(new THREE.BoxGeometry(10, 12, 16),
    new THREE.MeshPhongMaterial({ color: 0xd8d2c4 }));
  church.position.set(VILLAGE.x - 40, groundHeight(VILLAGE.x - 40, VILLAGE.z + 30) + 6, VILLAGE.z + 30);
  scene.add(church);
  const steeple = new THREE.Mesh(new THREE.ConeGeometry(4, 10, 4),
    new THREE.MeshPhongMaterial({ color: 0x3a3a3a }));
  steeple.position.set(VILLAGE.x - 40, groundHeight(VILLAGE.x - 40, VILLAGE.z + 30) + 17, VILLAGE.z + 30);
  steeple.rotation.y = Math.PI / 4; scene.add(steeple);
  const vilLabel = makeLabel('WILLOW CREEK VILLAGE', 1.1);
  vilLabel.position.set(VILLAGE.x, VILLAGE.y + 44, VILLAGE.z);
  scene.add(vilLabel);

  // --- the windmill: stone tower + four turning sails ---
  const wmG = new THREE.Group();
  wmG.position.set(WINDMILL.x, WINDMILL.y, WINDMILL.z);
  const tower = new THREE.Mesh(new THREE.CylinderGeometry(4, 6, 22, 10),
    new THREE.MeshPhongMaterial({ color: 0x9a8a7a }));
  tower.position.y = 11; wmG.add(tower);
  const cap = new THREE.Mesh(new THREE.ConeGeometry(4.6, 5, 10),
    new THREE.MeshPhongMaterial({ color: 0x5a3a2a }));
  cap.position.y = 24; wmG.add(cap);
  const blades = new THREE.Group();
  blades.position.set(0, 22, -5);
  for (let i = 0; i < 4; i++) {
    const sail = new THREE.Mesh(new THREE.PlaneGeometry(2.2, 11),
      new THREE.MeshBasicMaterial({ color: 0xe8e0d0, side: THREE.DoubleSide }));
    sail.position.y = 6.5;
    const arm = new THREE.Group();
    arm.rotation.z = (i * Math.PI) / 2;
    arm.add(sail);
    blades.add(arm);
  }
  wmG.add(blades);
  scene.add(wmG);
  world.windmillBlades = blades;
  const wmLabel = makeLabel('OLD WINDMILL', 0.8);
  wmLabel.position.set(WINDMILL.x, WINDMILL.y + 36, WINDMILL.z);
  scene.add(wmLabel);

  // --- GOLDEN ACRES STRIP RWY 09/27: asphalt slab, centreline, numbers, windsock, hangar ---
  const stripG = new THREE.Group();
  stripG.position.set(STRIP.x, STRIP.y, STRIP.z);
  const slab = new THREE.Mesh(new THREE.BoxGeometry(STRIP.len, 1.2, STRIP.wid),
    new THREE.MeshPhongMaterial({ color: 0x3a3d42, shininess: 10 }));
  slab.position.y = 0.4; stripG.add(slab);
  const clMat = new THREE.MeshBasicMaterial({ color: 0xf0e8d0 });
  for (let x = -180; x <= 180; x += 30) {
    const d = new THREE.Mesh(new THREE.PlaneGeometry(14, 1.6), clMat);
    d.rotation.x = -Math.PI / 2; d.position.set(x, 1.05, 0); stripG.add(d);
  }
  for (const x of [-195, 195]) {
    const th = new THREE.Mesh(new THREE.PlaneGeometry(6, 26), clMat);
    th.rotation.x = -Math.PI / 2; th.position.set(x, 1.05, 0); stripG.add(th);
  }
  const hangar = new THREE.Mesh(new THREE.BoxGeometry(30, 12, 22),
    new THREE.MeshPhongMaterial({ color: 0x5a6a7a, shininess: 30 }));
  hangar.position.set(-40, 6, -32); stripG.add(hangar);
  const hangarDoor = new THREE.Mesh(new THREE.PlaneGeometry(22, 9),
    new THREE.MeshPhongMaterial({ color: 0x2a323c }));
  hangarDoor.position.set(-40, 4.5, -20.9); stripG.add(hangarDoor);
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.25, 0.25, 12, 6),
    new THREE.MeshPhongMaterial({ color: 0x888888 }));
  pole.position.set(180, 6, 22); stripG.add(pole);
  const sock = new THREE.Mesh(new THREE.ConeGeometry(1.6, 7, 8),
    new THREE.MeshBasicMaterial({ color: 0xff7a2a }));
  sock.rotation.z = Math.PI / 2; sock.position.set(176, 11, 22); stripG.add(sock);
  // strip edge lights: amber dots along both sides, on the asphalt
  for (let x = -190; x <= 190; x += 38) {
    for (const z of [-16, 16]) {
      const l = new THREE.Mesh(new THREE.SphereGeometry(0.45, 8, 8),
        new THREE.MeshBasicMaterial({ color: 0xffb03a }));
      l.position.set(x, 0.35, z); stripG.add(l);
    }
  }
  scene.add(stripG);
  const stripLabel = makeLabel('GOLDEN ACRES STRIP · RWY 09/27', 1.1);
  stripLabel.position.set(STRIP.x, STRIP.y + 34, STRIP.z);
  scene.add(stripLabel);

  // --- power lines: poles + sagging wires along FIELD B and FIELD C ---
  const poleMat = new THREE.MeshPhongMaterial({ color: 0x4a4038 });
  const wireMat = new THREE.MeshBasicMaterial({ color: 0x1a1a1a });
  world.powerPoles = [];
  for (const [px, pz] of [[-330, -230], [-330, -290], [-330, -350], [-330, -410], [330, -270], [330, -330], [330, -390]]) {
    const py = groundHeight(px, pz);
    const poleM = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.7, 16, 6), poleMat);
    poleM.position.set(px, py + 8, pz); scene.add(poleM);
    const cross = new THREE.Mesh(new THREE.BoxGeometry(7, 0.5, 0.5), poleMat);
    cross.position.set(px, py + 14, pz); scene.add(cross);
    world.powerPoles.push({ x: px, z: pz, y: py + 14 });
  }
  // wires between consecutive poles of each line (straight segments, fine at this scale)
  for (const line of [[[-330, -230], [-330, -290], [-330, -350], [-330, -410]], [[330, -270], [330, -330], [330, -390]]]) {
    for (let i = 0; i < line.length - 1; i++) {
      const [x1, z1] = line[i], [x2, z2] = line[i + 1];
      const y1 = groundHeight(x1, z1) + 14, y2 = groundHeight(x2, z2) + 14;
      const len = Math.hypot(x2 - x1, y2 - y1, z2 - z1);
      const wire = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.12, len, 4), wireMat);
      wire.position.set((x1 + x2) / 2, (y1 + y2) / 2, (z1 + z2) / 2);
      wire.lookAt(x2, y2, z2); wire.rotateX(Math.PI / 2);
      scene.add(wire);
    }
  }

  // --- orchard rows in FIELD C + tree lines along the field edges ---
  const trunkMat = new THREE.MeshPhongMaterial({ color: 0x3a2a1e });
  const leafMat = new THREE.MeshPhongMaterial({ color: 0x3a6a2a, shininess: 8 });
  const plantTree = (x, z, s = 1) => {
    const h = groundHeight(x, z);
    const t = new THREE.Group();
    const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.4, 0.6, 3, 5), trunkMat);
    trunk.position.y = 1.5; t.add(trunk);
    const crown = new THREE.Mesh(new THREE.SphereGeometry(3.2, 8, 6), leafMat);
    crown.position.y = 5.2; t.add(crown);
    t.scale.setScalar(s); t.position.set(x, h, z);
    scene.add(t);
  };
  for (let r = 0; r < 5; r++) {
    for (let c = 0; c < 9; c++) plantTree(420 - 60 + c * 15, -360 - 40 + r * 20, 0.9 + hash(r, c) * 0.3);
  }
  for (let i = 0; i < 40; i++) {
    const x = -520 + hash(i, 3) * 60, z = -200 - hash(i, 7) * 500;
    if (fieldAt(x, z)) continue;
    plantTree(x, z, 1.1 + hash(i, 11) * 0.8);
  }
  // forest patch on the north-east hill
  for (let i = 0; i < 50; i++) {
    const a = hash(i, 41) * Math.PI * 2, r = Math.sqrt(hash(i, 43)) * 150;
    plantTree(700 + Math.cos(a) * r, -700 + Math.sin(a) * r, 1.2 + hash(i, 47) * 0.9);
  }

  // --- polish (r3): the valley reads more as a place — a hedgerow along
  // FIELD C's north edge (in the cover's sightline), a water tower at the
  // farm, and the bridge where the farm road crosses Willow Creek. All
  // decorative: no field geometry, no groundHeight change, no flight model.
  for (let x = 345; x <= 495; x += 15) plantTree(x, -428, 0.8 + hash(x, 5) * 0.3);
  for (let x = 352; x <= 488; x += 22) plantTree(x, -440, 0.7 + hash(x, 9) * 0.3);
  const towerG = new THREE.Group();
  towerG.position.set(-118, groundHeight(-118, 118), 118);
  const legMat = new THREE.MeshPhongMaterial({ color: 0x5a4a3a });
  for (const [lx, lz] of [[-3, -3], [3, -3], [-3, 3], [3, 3]]) {
    const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.35, 16, 6), legMat);
    leg.position.set(lx, 8, lz); towerG.add(leg);
  }
  const tank = new THREE.Mesh(new THREE.CylinderGeometry(5, 5, 9, 12),
    new THREE.MeshPhongMaterial({ color: 0x9aa4ac, shininess: 40 }));
  tank.position.y = 20; towerG.add(tank);
  const tankRoof = new THREE.Mesh(new THREE.ConeGeometry(5.4, 3, 12),
    new THREE.MeshPhongMaterial({ color: 0x6a3a2a }));
  tankRoof.position.y = 26; towerG.add(tankRoof);
  scene.add(towerG);
  const towerLabel = makeLabel('WATER TOWER', 0.7);
  towerLabel.position.set(-118, groundHeight(-118, 118) + 34, 118);
  scene.add(towerLabel);
  // Creek bridge: the farm road (z ≈ 454) crosses Willow Creek (x ≈ -522).
  const bridgeG = new THREE.Group();
  bridgeG.position.set(-522, groundHeight(-522, 454), 454);
  const deck = new THREE.Mesh(new THREE.BoxGeometry(38, 1.2, 10),
    new THREE.MeshPhongMaterial({ color: 0x6a4a2e }));
  deck.position.y = 1.6; bridgeG.add(deck);
  for (const [px, pz] of [[-16, -4.5], [16, -4.5], [-16, 4.5], [16, 4.5]]) {
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.6, 4, 6), legMat);
    post.position.set(px, 1, pz); bridgeG.add(post);
  }
  scene.add(bridgeG);
  const bridgeLabel = makeLabel('CREEK BRIDGE', 0.7);
  bridgeLabel.position.set(-522, groundHeight(-522, 454) + 16, 454);
  scene.add(bridgeLabel);

  // --- golden-hour clouds: warm-lit billboards drifting overhead ---
  const cloudMat = new THREE.MeshBasicMaterial({
    color: 0xe8b078, transparent: true, opacity: 0.5, depthWrite: false, fog: false,
  });
  for (let i = 0; i < 10; i++) {
    const cl = new THREE.Mesh(new THREE.SphereGeometry(90 + hash(i, 3) * 120, 10, 8), cloudMat);
    cl.scale.y = 0.22;
    cl.position.set((hash(i, 5) - 0.5) * 3200, 520 + hash(i, 11) * 200, (hash(i, 17) - 0.5) * 3200);
    cl.userData.vx = 3 + hash(i, 23) * 5;
    scene.add(cl); world.clouds.push(cl);
  }
  // --- the rain front: a dark wall in the north, with its name ---
  const frontMat = new THREE.MeshBasicMaterial({ color: 0x2a2f3a, transparent: true, opacity: 0.9, fog: false });
  for (let i = 0; i < 8; i++) {
    const cl = new THREE.Mesh(new THREE.SphereGeometry(160 + hash(i, 67) * 110, 10, 8), frontMat);
    cl.scale.y = 0.45;
    cl.position.set(-1200 + i * 320, 380 + hash(i, 71) * 140, -1150 - hash(i, 73) * 120);
    scene.add(cl);
  }
  const frontLabel = makeLabel('RAIN FRONT', 1.2);
  frontLabel.position.set(0, 560, -1120);
  scene.add(frontLabel);

  // --- next-target marker beam ---
  const markerBeam = new THREE.Mesh(
    new THREE.CylinderGeometry(1.0, 2.5, 300, 10, 1, true),
    new THREE.MeshBasicMaterial({ color: 0xffd27f, transparent: true, opacity: 0.08, depthWrite: false, side: THREE.DoubleSide }),
  );
  scene.add(markerBeam);
  world.markNext = (target) => {
    if (!target) { markerBeam.visible = false; return; }
    markerBeam.visible = true;
    markerBeam.position.set(target.x, target.y + 150, target.z);
  };

  world.tick = (t) => {
    for (const cl of world.clouds) {
      cl.position.x += cl.userData.vx * 0.016;
      if (cl.position.x > 1800) cl.position.x = -1800;
    }
    if (world.windmillBlades) world.windmillBlades.rotation.z += 0.016 * 0.9;
  };
  return world;
}
