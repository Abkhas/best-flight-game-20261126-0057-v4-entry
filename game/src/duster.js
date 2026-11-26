// duster.js — DUSTER-7, the radial-engine crop duster, built from parts:
// round radial engine + spinning prop, yellow fuselage with DUSTER-7 livery,
// glass cockpit, hopper behind the pilot, spray boom under the wings with
// nozzles, braced wings with struts, tail, fixed gear. No imported models.
// The spray trail is a fading cone of droplets behind the boom that drifts
// with the wind — the loop, made visible.

import * as THREE from 'three';

function liveryTexture() {
  const c = document.createElement('canvas'); c.width = 512; c.height = 128;
  const g = c.getContext('2d');
  g.fillStyle = '#f0b02a'; g.fillRect(0, 0, 512, 128);
  g.fillStyle = '#2a6a2a'; g.fillRect(0, 84, 512, 20);
  g.fillStyle = '#1a2230'; g.font = 'bold 52px "Courier New", monospace';
  g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText('DUSTER-7', 256, 46);
  g.font = 'bold 22px "Courier New", monospace';
  g.fillStyle = '#2a6a2a';
  g.fillText('GOLDEN ACRES · SPRAY', 256, 116);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function topTexture() {
  const c = document.createElement('canvas'); c.width = 256; c.height = 470;
  const g = c.getContext('2d');
  g.fillStyle = '#2a6a2a'; g.fillRect(0, 0, 256, 470);
  g.fillStyle = '#ffffff'; g.font = 'bold 46px "Courier New", monospace';
  g.textAlign = 'center'; g.textBaseline = 'middle';
  g.save(); g.translate(128, 235); g.rotate(-Math.PI / 2);
  g.fillText('DUSTER-7', 0, 0); g.restore();
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export function buildDuster() {
  const d = new THREE.Group();
  const yellow = new THREE.MeshPhongMaterial({ color: 0xf0b02a, specular: 0xd8c8a8, shininess: 60 });
  const green = new THREE.MeshPhongMaterial({ color: 0x2a6a2a, specular: 0x88aa88, shininess: 40 });
  const dark = new THREE.MeshPhongMaterial({ color: 0x232a36, specular: 0x556677, shininess: 50 });
  const steel = new THREE.MeshPhongMaterial({ color: 0x6a6a72, specular: 0xaaaaaa, shininess: 80 });
  const glass = new THREE.MeshPhongMaterial({
    color: 0x1a2e42, specular: 0xffffff, shininess: 160, transparent: true, opacity: 0.6,
  });

  // fuselage: tapered body, nose forward (-z)
  const body = new THREE.Mesh(new THREE.CylinderGeometry(0.85, 0.55, 5.6, 12), yellow);
  body.rotation.x = Math.PI / 2; body.position.set(0, 0.2, 0.4); d.add(body);
  // radial engine: dark cowling ring + cylinder block + spinner
  const cowl = new THREE.Mesh(new THREE.CylinderGeometry(1.05, 0.95, 1.1, 12), dark);
  cowl.rotation.x = Math.PI / 2; cowl.position.set(0, 0.2, -2.6); d.add(cowl);
  for (let i = 0; i < 9; i++) {
    const a = (i / 9) * Math.PI * 2;
    const cyl = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.16, 0.7, 6), steel);
    cyl.position.set(Math.cos(a) * 0.75, 0.2 + Math.sin(a) * 0.75, -2.5);
    cyl.rotation.z = a + Math.PI / 2;
    d.add(cyl);
  }
  const spinner = new THREE.Mesh(new THREE.ConeGeometry(0.42, 0.9, 10), green);
  spinner.rotation.x = -Math.PI / 2; spinner.position.set(0, 0.2, -3.5); d.add(spinner);
  // prop: two dark blades + blur disc
  const prop = new THREE.Group();
  prop.position.set(0, 0.2, -3.2);
  for (const s of [-1, 1]) {
    const blade = new THREE.Mesh(new THREE.BoxGeometry(0.28, 4.6, 0.08), dark);
    blade.position.y = s * 2.1; prop.add(blade);
    const tip = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.7, 0.1),
      new THREE.MeshBasicMaterial({ color: 0xf0b02a }));
    tip.position.y = s * 4.2; prop.add(tip);
  }
  d.add(prop);
  // livery plates on both flanks
  const liv = liveryTexture();
  for (const s of [-1, 1]) {
    const plate = new THREE.Mesh(new THREE.PlaneGeometry(4.6, 1.15),
      new THREE.MeshBasicMaterial({ map: liv }));
    plate.position.set(s * 0.87, 0.3, 0.6);
    plate.rotation.y = s * Math.PI / 2;
    d.add(plate);
  }
  // top livery: reads from the chase camera
  const roof = new THREE.Mesh(new THREE.PlaneGeometry(1.5, 4.2),
    new THREE.MeshBasicMaterial({ map: topTexture() }));
  roof.rotation.x = -Math.PI / 2;
  roof.position.set(0, 1.06, 0.6);
  d.add(roof);
  // cockpit: glass bubble + hopper behind it
  const canopy = new THREE.Mesh(new THREE.SphereGeometry(0.85, 12, 8), glass);
  canopy.scale.set(0.85, 0.7, 1.2); canopy.position.set(0, 0.95, -0.9); d.add(canopy);
  const hopper = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.9, 1.6), green);
  hopper.position.set(0, 0.85, 0.9); d.add(hopper);
  const hopperLid = new THREE.Mesh(new THREE.CylinderGeometry(0.4, 0.4, 0.25, 10), steel);
  hopperLid.position.set(0, 1.4, 0.9); d.add(hopperLid);
  // wings: long low wing + struts to the fuselage (a duster reads by its struts)
  const wing = new THREE.Mesh(new THREE.BoxGeometry(11.5, 0.22, 1.9), yellow);
  wing.position.set(0, 0.35, -0.6); d.add(wing);
  const wingTipL = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.26, 1.9), green);
  wingTipL.position.set(-5.6, 0.35, -0.6); d.add(wingTipL);
  const wingTipR = wingTipL.clone(); wingTipR.position.x = 5.6; d.add(wingTipR);
  for (const s of [-1, 1]) {
    for (const z of [-1.2, 0.1]) {
      const strut = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, 2.4, 6), steel);
      strut.position.set(s * 2.6, -0.6, z);
      strut.rotation.z = s * 0.5;
      d.add(strut);
    }
  }
  // spray boom under the wings + nozzles: the working end of the plane
  const boom = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.12, 10.5, 8), steel);
  boom.rotation.z = Math.PI / 2; boom.position.set(0, -0.35, 0.4); d.add(boom);
  for (let i = -5; i <= 5; i++) {
    const noz = new THREE.Mesh(new THREE.ConeGeometry(0.12, 0.4, 6), dark);
    noz.rotation.x = Math.PI; noz.position.set(i * 1.0, -0.6, 0.4); d.add(noz);
  }
  // tail: fuselage taper + fin + stabilizer
  const tailCone = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.2, 3.2, 8), yellow);
  tailCone.rotation.x = Math.PI / 2; tailCone.position.set(0, 0.35, 4.6); d.add(tailCone);
  const fin = new THREE.Mesh(new THREE.BoxGeometry(0.18, 2.0, 1.6), green);
  fin.position.set(0, 1.3, 5.6); d.add(fin);
  const stab = new THREE.Mesh(new THREE.BoxGeometry(3.6, 0.14, 1.1), yellow);
  stab.position.set(0, 0.5, 5.7); d.add(stab);
  // fixed gear: two wheels + spreader bar
  for (const s of [-1, 1]) {
    const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.09, 1.4, 6), steel);
    leg.position.set(s * 1.1, -0.9, -0.8); leg.rotation.z = s * 0.3; d.add(leg);
    const wheel = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.55, 0.35, 12), dark);
    wheel.rotation.z = Math.PI / 2; wheel.position.set(s * 1.35, -1.55, -0.8); d.add(wheel);
  }
  const spreader = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 2.7, 6), steel);
  spreader.rotation.z = Math.PI / 2; spreader.position.set(0, -1.5, -0.8); d.add(spreader);
  // nav lights
  const navL = new THREE.Mesh(new THREE.SphereGeometry(0.16, 8, 8), new THREE.MeshBasicMaterial({ color: 0xff3333 }));
  navL.position.set(-5.8, 0.35, -0.6); d.add(navL);
  const navR = new THREE.Mesh(new THREE.SphereGeometry(0.16, 8, 8), new THREE.MeshBasicMaterial({ color: 0x33ff66 }));
  navR.position.set(5.8, 0.35, -0.6); d.add(navR);

  // --- spray trail: a cone of droplets under the boom, drifting with wind ---
  const TRAIL_N = 90;
  const trailGeo = new THREE.BufferGeometry();
  const trailPos = new Float32Array(TRAIL_N * 3);
  trailGeo.setAttribute('position', new THREE.BufferAttribute(trailPos, 3));
  const trail = new THREE.Points(trailGeo, new THREE.PointsMaterial({
    color: 0xd8e8c8, size: 1.6, transparent: true, opacity: 0.75, depthWrite: false,
  }));
  trail.visible = false;
  trail.frustumCulled = false;
  d.add(trail);
  const droplets = [];
  for (let i = 0; i < TRAIL_N; i++) droplets.push({ x: 0, y: 0, z: 0, life: 0 });

  // --- spray mist: the cloud billowing under the boom while spraying ---
  // (visible at the bottom of the cockpit frame as well as in chase view)
  const mist = new THREE.Mesh(
    new THREE.ConeGeometry(4.5, 12, 12, 1, true),
    new THREE.MeshBasicMaterial({ color: 0xd8e8c8, transparent: true, opacity: 0.28, depthWrite: false, side: THREE.DoubleSide }),
  );
  mist.rotation.x = Math.PI * 0.75;
  // under the wing, just ahead of the cockpit eye (local z -2.2) — the
  // plume shows at the bottom of the cockpit frame (above the instrument
  // panel) as well as in chase view
  mist.position.set(0, -3.5, -2.0);
  mist.visible = false;
  d.add(mist);

  d.userData = { prop, trail, trailPos, droplets, trailIdx: 0, mist };
  return d;
}

// Place the duster group from the flight state. Forward is -z in model space.
export function poseDuster(d, s) {
  d.position.set(s.x, s.y, s.z);
  d.rotation.order = 'YXZ';
  d.rotation.y = s.heading;
  d.rotation.x = s.pitch;   // +pitch = nose up (rotation about +x lifts the -z nose)
  d.rotation.z = -s.bank;   // +bank = right wing down (roll about the forward axis)
}

// Prop spin + spray trail. spraying: bool; gust: m/s crosswind (+x drift).
export function animateDuster(d, s, spraying, gust, dt, t) {
  const u = d.userData;
  u.prop.rotation.z += (4 + s.rpm * 0.35) * dt * 4;
  u.mist.visible = spraying && !s.onGround;
  if (u.mist.visible) u.mist.material.opacity = 0.30 + Math.sin(t * 7) * 0.06;
  const attr = u.trail.geometry.attributes.position;
  if (spraying && !s.onGround) {
    u.trail.visible = true;
    // emit droplets from the boom, spread across its span
    for (let k = 0; k < 4; k++) {
      const i = u.trailIdx = (u.trailIdx + 1) % u.droplets.length;
      const drop = u.droplets[i];
      drop.x = (Math.random() - 0.5) * 10;
      drop.y = -0.6;
      drop.z = 0.4 + (Math.random() - 0.5) * 1.5;
      drop.life = 1.0;
    }
    for (let i = 0; i < u.droplets.length; i++) {
      const drop = u.droplets[i];
      if (drop.life <= 0) { attr.setXYZ(i, 0, -50, 0); continue; }
      drop.life -= dt * 0.55;
      drop.y -= dt * 6;            // falls toward the crop
      drop.z += dt * 8;            // trails behind the plane (local +z)
      drop.x += gust * dt * 1.2;   // the wind pushes the spray east
      attr.setXYZ(i, drop.x, drop.y, drop.z);
    }
    attr.needsUpdate = true;
    u.trail.material.opacity = 0.55 + Math.sin(t * 9) * 0.12;
  } else {
    u.trail.visible = false;
  }
}
