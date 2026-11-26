// camera.js — three cameras, one pilot. Chase is the default: the whole
// duster against the patchwork fields — the cover view. Cockpit rides the nose
// with the lit panel — the refill view. Spray-cam looks straight DOWN at the
// field — the view that proves the spray line.

import * as THREE from 'three';

export const CAM_MODES = ['chase', 'cockpit', 'spray'];

export function makeCamera() {
  return new THREE.PerspectiveCamera(62, window.innerWidth / window.innerHeight, 0.1, 9000);
}

// cam: THREE camera, s: flight state, mode, t: seconds, target: field/strip pos
export function updateCamera(cam, s, mode, t, snap = false, target = null) {
  const hdg = s.heading;
  const fwd = new THREE.Vector3(Math.sin(hdg), 0, -Math.cos(hdg));
  const right = new THREE.Vector3(Math.cos(hdg), 0, Math.sin(hdg));
  const up = new THREE.Vector3(0, 1, 0);

  if (mode === 'cockpit') {
    // Pilot's eye: just behind the prop, over the cowling — the nose drops
    // away below, the field ahead and the spray trail stay in view. The eye
    // sits forward and the look is pitched down, so the prop disc stays
    // above the top of the frame instead of crossing it.
    const eye = new THREE.Vector3(s.x, s.y, s.z)
      .addScaledVector(fwd, 2.2)
      .addScaledVector(up, 1.1);
    const look = new THREE.Vector3(s.x, s.y, s.z)
      .addScaledVector(fwd, 60)
      .addScaledVector(up, Math.sin(s.pitch) * 30 - 11);
    cam.position.copy(eye);
    cam.up.set(Math.sin(s.bank), Math.cos(s.bank), 0);
    cam.lookAt(look);
  } else if (mode === 'spray') {
    // Spray-cam: high above the duster, looking straight down at the field —
    // the coverage reads as the crop darkening under the spray line.
    const tx = target ? target.x : s.x, tz = target ? target.z : s.z;
    const eye = new THREE.Vector3(s.x, s.y + 26, s.z + 10);
    cam.position.copy(eye);
    cam.up.set(0, 0, -1);
    cam.lookAt(tx, (target ? target.y : s.y - 20), tz);
  } else if (mode === 'chase') {
    // 3/4 rear view: far enough that the 11.5 m wingspan fits, offset to the
    // starboard flank so the DUSTER-7 livery reads — and the camera leans
    // toward the next target (field / strip), so the target ahead stays in
    // frame instead of dropping below it.
    const eye = new THREE.Vector3(s.x, s.y, s.z)
      .addScaledVector(fwd, -30)
      .addScaledVector(right, 13)
      .addScaledVector(up, 10);
    const look = new THREE.Vector3(s.x, s.y, s.z).addScaledVector(fwd, 25);
    if (target) look.lerp(new THREE.Vector3(target.x, target.y, target.z), 0.2);
    if (snap) cam.position.copy(eye); else cam.position.lerp(eye, 0.4);
    cam.up.set(0, 1, 0);
    cam.lookAt(look);
  } else {
    // orbit: wide, high circle around the duster — fields, farm and strip in frame
    const a = t * 0.1;
    cam.position.set(s.x + Math.sin(a) * 70, s.y + 22, s.z + Math.cos(a) * 70);
    cam.up.set(0, 1, 0);
    cam.lookAt(s.x, s.y + 1, s.z);
  }
}
