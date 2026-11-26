// main.js — renderer, input, game loop, screen state, and the window.__kit
// staging API the screenshot harness drives. No network, no build step.

import * as THREE from 'three';
import { buildWorld, STRIP, groundHeight } from './terrain.js';
import { buildDuster, poseDuster, animateDuster } from './duster.js';
import { freshState, step, LIMITS, overStrip } from './flight-model.js';
import { windAt } from './wind.js';
import { MISSIONS, missionState, updateMission, nextTarget, nextTargetPos } from './missions.js';
import { freshSpray, updateSpray, toggleSpray } from './spray.js';
import { drawAll } from './instruments.js';
import { updateHUD, setMessage, showHUD, renderPersistentBars, showDecision, getDecisionKind } from './hud.js';
import { makeCamera, updateCamera, CAM_MODES } from './camera.js';
import { ensureAudio, updateAudio, chime, thud } from './audio.js';
import { record, logEvent, addFlightTime, GAME } from './saves.js';
import { radio } from './radio.js';
import { showTitle, showProof, showPause, showEnd, showLog, hideScreens } from './screens.js';

// --- renderer / scene ------------------------------------------------------
const canvas = document.getElementById('scene');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: false });
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.setPixelRatio(1);
const scene = new THREE.Scene();
const camera = makeCamera();
const world = buildWorld(scene);
const duster = buildDuster();
scene.add(duster);

let flight = freshState();
let spray = freshSpray();
let missionId = 1;
let mission = missionState(1);
let camMode = 'chase';
let camIndex = 0;
let prevCamMode = '';
let screen = 'title'; // title | flying | paused | ended | proof | log
let frozen = false; // capture harness freezes physics after the cover shot
let frames = 0;
let lastT = performance.now();
let msgShown = false;
let drive = null; // harness steering: {pitch, bank, yaw, throttle} -1..1, merged with keys
let flightSeconds = 0;

// --- mission control -------------------------------------------------------
function beginMission(id, count = true) {
  const def = MISSIONS[id - 1];
  missionId = id;
  mission = missionState(id);
  spray = freshSpray();
  flight = freshState();
  Object.assign(flight, def.spawn);
  flight.pitch = 0; flight.bank = 0; flight.vx = 0; flight.vy = 0; flight.vz = 0;
  flight.fuel = 100; flight.tank = 100; flight.nozzle = record.nozzleCarry || 0;
  flight.wing = 100;
  flight.onGround = true;
  flightSeconds = 0;
  world.setWeather('golden');
  camMode = 'chase'; camIndex = 0;
  if (count) {
    record.missionsFlown += 1;
    logEvent(`Field ${id} started — ${def.name}`);
    radio('MARTHA · FARM RADIO', `DUSTER-7, CLEARED FOR ${def.name.toUpperCase()}`);
    radio('MARTHA · FARM RADIO', def.radio.toUpperCase());
  }
  setMessage(def.name + ' — ' + def.brief, 5);
  hideScreens();
  showHUD(true);
  applyCamVisibility();
  screen = 'flying';
  msgShown = false;
}

function parkAtBase() {
  // Title backdrop: the duster sits on Golden Acres Strip at golden hour.
  flight = freshState();
  flight.x = STRIP.x + 40; flight.y = STRIP.y + 2; flight.z = STRIP.z;
  flight.heading = Math.PI / 2; flight.throttle = 0; flight.rpm = 0;
  flight.onGround = true;
  poseDuster(duster, flight);
}

function applyCamVisibility() {
  const cockpit = camMode === 'cockpit';
  document.getElementById('canopy').classList.toggle('on', cockpit && screen === 'flying');
  document.getElementById('panel').classList.toggle('on', cockpit && screen === 'flying');
  document.getElementById('reticle').style.display = cockpit && screen === 'flying' ? 'block' : 'none';
  document.getElementById('winch-cam').style.display = screen === 'flying' ? 'block' : 'none';
  layoutPersistentBars();
  layoutLabels();
}

// Place-name labels float over the 3D world — they collide with the HUD
// text in the cockpit view and with the title, so they show only in
// chase/spray views over the flying screens.
function layoutLabels() {
  const show = screen !== 'title' && camMode !== 'cockpit';
  for (const l of world.labels) l.visible = show;
}

// Persistent slim bars: the top bar shows on the proof + title screens
// (where the full HUD is hidden); the bottom gauge bar shows there too, and
// in chase/spray view while flying (where the big cockpit panel hides).
// In cockpit flight the panel itself is the bottom bar, so the slim one stays off.
function layoutPersistentBars() {
  const top = document.getElementById('pbar-top');
  const bot = document.getElementById('pbar-bottom');
  const staticScreen = screen === 'proof' || screen === 'title';
  top.style.display = staticScreen ? 'flex' : 'none';
  bot.style.display = (staticScreen || (screen === 'flying' && camMode !== 'cockpit')) ? 'flex' : 'none';
}

function endMission(title, text) {
  showHUD(false);
  showEnd(title, text);
  screen = 'ended';
}

const hooks = {
  onComplete: (def) => {
    chime(1318);
    setMessage(def.name + ' COMPLETE', 5);
  },
  onCrash: (reason) => {
    thud();
    radio('MARTHA · FARM RADIO', 'MAYDAY — CREW IS ON THE WAY');
    endMission('SORTIE LOST', reason === 'strip impact'
      ? 'Down on the strip. The duster is done — press R to fly again.'
      : 'Into the field. The valley keeps what it catches — press R to fly again.');
  },
  onRainFail: (m) => {
    thud();
    endMission('RAIN ARRIVED', 'The rain front arrived before the last pass was '
      + 'sprayed. Press R to fly the field again — faster this time.');
  },
};

// --- turnarounds + refits (the economy layer) ------------------------------
// In flight, stopped on the strip: 1 = REFILL TANK (−1 rain-min),
// 2 = CLEAR CLOGGED NOZZLE (−2 rain-min), 3 = REFIT BIGGER TANK (−3 min).
function applyTurnaround(i) {
  if (!(flight.onGround && flight.speed < 2 && overStrip(flight.x, flight.z))) return false;
  if (i === 0) {
    if (flight.tank >= 100) return false;
    flight.tank = 100; mission.rainLeft = Math.max(0, mission.rainLeft - 60);
    record.tankRefills += 1;
    radio('MARTHA · FARM RADIO', 'TANK FULL, SEVEN — MINUS A MINUTE');
    logEvent('Turnaround: tank refilled (−1 rain-min)');
  }
  if (i === 1) {
    if (flight.nozzle <= 0) return false;
    flight.nozzle = 0; record.nozzleClears += 1;
    mission.rainLeft = Math.max(0, mission.rainLeft - 120);
    radio('MARTHA · FARM RADIO', 'NOZZLE CLEAR, SEVEN — SPRAYS TRUE NOW');
    logEvent('Turnaround: nozzle cleared (−2 rain-min)');
  }
  if (i === 2) {
    flight.tank = 100; flight.nozzle = 0; flight.wing = 100;
    mission.rainLeft = Math.max(0, mission.rainLeft - 180);
    radio('MARTHA · FARM RADIO', 'REFIT DONE — BIGGER TANK, FRESH WING');
    logEvent('Turnaround: refit — bigger tank, fresh wing (−3 rain-min)');
  }
  return true;
}

// Title-screen refits: spend 1 refit point (earned per completed field).
function applyRefit(i) {
  if (record.refitPoints < 1) return false;
  record.refitPoints -= 1;
  if (i === 0) { flight.tank = 100; logEvent('Refit: tank refilled'); }
  if (i === 1) { flight.nozzle = 0; record.nozzleClears += 1; logEvent('Refit: nozzle cleared'); }
  if (i === 2) { flight.tank = 100; flight.nozzle = 0; flight.wing = 100; logEvent('Refit: bigger tank + fresh wing'); }
  radio('MARTHA · FARM RADIO', 'REFIT DONE — SHE IS READY');
  return true;
}

// --- input -----------------------------------------------------------------
const keys = {};
let drag = null;

window.addEventListener('keydown', (e) => {
  if (e.repeat) return;
  keys[e.code] = true;
  ensureAudio();
  const code = e.code;
  if (code === 'KeyC' && screen === 'flying') {
    camIndex = (camIndex + 1) % CAM_MODES.length;
    camMode = CAM_MODES[camIndex];
    applyCamVisibility();
    setMessage('CAMERA — ' + camMode.toUpperCase(), 2);
  }
  if (code === 'Space' && screen === 'flying') {
    const on = toggleSpray(spray);
    setMessage(on ? 'SPRAY OPEN — HOLD HER LOW' : 'SPRAY OFF', 2);
    e.preventDefault();
  }
  if (code === 'KeyP') {
    if (screen === 'flying') { screen = 'paused'; showPause(); }
    else if (screen === 'paused') { screen = 'flying'; hideScreens(); }
  }
  if (code === 'KeyR' && (screen === 'flying' || screen === 'ended' || screen === 'paused')) beginMission(missionId);
  if (code === 'KeyM') {
    if (screen === 'flying') { screen = 'log'; showLog(); }
    else if (screen === 'log') { screen = 'flying'; hideScreens(); }
    else if (screen === 'paused') { screen = 'log'; showLog(); }
  }
  if (code === 'Digit1' || code === 'Digit2' || code === 'Digit3' || code === 'Digit4' || code === 'Digit5') {
    const n = Number(code.slice(-1));
    // A decision banner is up: 1/2 answer it (the other digits do nothing
    // while a decision is pending — no accidental mission switch mid-choice).
    if (screen === 'flying' && (code === 'Digit1' || code === 'Digit2')) {
      const kind = getDecisionKind();
      if (kind === 'wind' && record.windDecision === null) {
        mission.windWarned = true;
        if (code === 'Digit1') {
          record.windDecision = 'ABORT';
          radio('DUSTER-7', 'MARTHA, DUSTER-7 ABORTING THE PASS');
          radio('MARTHA · FARM RADIO', 'ROGER, ABORT — COME AROUND AGAIN');
          showDecision(false);
          setMessage('DECISION — ABORTING THE PASS', 4);
        } else {
          record.windDecision = 'CROSSWIND';
          radio('DUSTER-7', 'FLYING THE CROSSWIND, MARTHA');
          radio('MARTHA · FARM RADIO', 'ROGER — CRAB RIGHT, HOLD 30 FT');
          showDecision(false);
          setMessage('DECISION — FLYING THE CROSSWIND', 4);
        }
        return;
      }
      if (kind === 'tank' && record.tankDecision === null && flight.tank <= 12) {
        if (code === 'Digit1') {
          record.tankDecision = 'RTB';
          radio('DUSTER-7', 'MARTHA, DUSTER-7 RTB — TANK LOW');
          radio('MARTHA · FARM RADIO', 'ROGER, RTB — STRIP IS CLEAR');
          showDecision(false);
          setMessage('DECISION — RTB TO THE STRIP', 4);
        } else if (code === 'Digit2') {
          record.tankDecision = 'FINISH';
          radio('DUSTER-7', 'FINISHING THE FIELD, MARTHA');
          radio('MARTHA · FARM RADIO', 'ROGER — FINISH IT, THEN RTB');
          showDecision(false);
          setMessage('DECISION — FINISHING THE FIELD', 4);
        }
        return;
      }
      if (kind) return; // a banner is up but this key is not its answer
    }
    // Turnaround on the strip: 1/2/3 pick the refit (rain-minutes cost).
    if (screen === 'flying' && flight.onGround && flight.speed < 2 && !decisionVisible()) {
      if (n >= 1 && n <= 3 && applyTurnaround(n - 1)) return;
    }
    if (screen !== 'title') beginMission(n);
  }
  if (code === 'Enter' && screen === 'title') beginMission(missionId);
  if (code === 'Escape' && screen === 'log') { screen = 'flying'; hideScreens(); }
});
window.addEventListener('keyup', (e) => { keys[e.code] = false; });

canvas.addEventListener('pointerdown', (e) => { drag = { x: e.clientX, y: e.clientY, dx: 0, dy: 0 }; ensureAudio(); });
window.addEventListener('pointermove', (e) => {
  if (!drag) return;
  drag.dx = e.clientX - drag.x; drag.dy = e.clientY - drag.y;
});
window.addEventListener('pointerup', () => { drag = null; });

document.getElementById('btn-fly').addEventListener('click', () => { ensureAudio(); beginMission(missionId); });
document.getElementById('btn-resume').addEventListener('click', () => { screen = 'flying'; hideScreens(); });
document.getElementById('btn-again').addEventListener('click', () => beginMission(missionId));
document.getElementById('btn-proof-back').addEventListener('click', () => {
  if (screen === 'proof') { screen = 'flying'; hideScreens(); showHUD(true); }
});
document.getElementById('btn-log-back').addEventListener('click', () => { screen = 'flying'; hideScreens(); });

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});

// --- main loop -------------------------------------------------------------
function loop(now) {
  requestAnimationFrame(loop);
  const dt = Math.min(0.1, (now - lastT) / 1000 || 0.016);
  lastT = now;
  frames += 1;
  const t = now / 1000;
  world.tick(t);

  if (screen === 'flying' && !frozen) {
    // stick: arrows fly (up = nose down), A/D rudder, W/S throttle, drag steers.
    // The harness drive overrides keys when set (same input path, real physics).
    const pitchIn = (keys.ArrowUp ? -1 : 0) + (keys.ArrowDown ? 1 : 0)
      + (drag ? drag.dy / 120 : 0) + (drive ? drive.pitch : 0);
    const bankIn = (keys.ArrowRight ? 1 : 0) - (keys.ArrowLeft ? 1 : 0)
      + (drag ? drag.dx / 120 : 0) + (drive ? drive.bank : 0);
    const yawIn = (keys.KeyD ? 1 : 0) - (keys.KeyA ? 1 : 0) + (drive ? drive.yaw : 0);
    const thrIn = (keys.KeyW ? 1 : 0) - (keys.KeyS ? 1 : 0) + (drive ? drive.throttle : 0);
    // crosswind: slow sinusoids, stronger over FIELD B and as the rain closes in
    const wind = windAt(t, missionId, mission.rainLeft);
    const gust = wind.gust;
    step(flight, {
      pitch: Math.max(-1, Math.min(1, pitchIn)),
      bank: Math.max(-1, Math.min(1, bankIn)),
      yaw: Math.max(-1, Math.min(1, yawIn)),
      throttle: Math.max(-1, Math.min(1, thrIn)),
    }, dt, gust);
    flight.windKt = wind.kt;
    flightSeconds += dt;
    addFlightTime(dt);
    // flight recorder: altitude + speed sampled twice a second, so the proof
    // screen can draw the real flight as a chart (SQUALL LINE's device).
    record.maxGust = Math.max(record.maxGust, Math.abs(gust) * 1.944);
    if (!record._recT || flightSeconds - record._recT >= 0.5) {
      record._recT = flightSeconds;
      record.recorder.push({ t: Math.round(flightSeconds), alt: Math.round(flight.y * 3.281), spd: Math.round(flight.speed * 1.944) });
      if (record.recorder.length > 300) record.recorder.shift();
    }
    world.markNext?.(nextTargetPos(mission, world), flight);
    const sEvent = updateSpray(spray, flight, mission, dt);
    if (sEvent) { setMessage(sEvent, 4); if (/COMPLETE|PASS/.test(sEvent)) chime(988); }
    const mEvent = updateMission(mission, flight, spray, world, hooks, dt);
    if (mEvent) { setMessage(mEvent, 5); if (/COMPLETE|GREASED/.test(mEvent)) chime(1318); }
    // the field overlay darkens as coverage grows — the sprayed half reads
    for (const f of world.fields) {
      const over = world.fieldMeshes[f.id];
      if (!over) continue;
      const cov = f.id === missionId ? spray.coverage : (record.fieldsSprayed >= f.id ? 100 : 0);
      over.material.opacity = cov * 0.0045;
    }
    updateHUD(flight, MISSIONS[missionId - 1], nextTarget(mission, world, flight, spray), dt, mission, camMode, spray);
    drawAll(flight, spray, mission);
    updateAudio(flight.throttle, flight.speed);
    if (flight.tank <= 0 && !msgShown) { msgShown = true; setMessage('TANK DRY — RTB TO THE STRIP FOR A REFILL', 5); }
    if (flight.fuel <= 0 && !msgShown) { msgShown = true; setMessage('FUEL EMPTY — GLIDING DOWN, FIND THE STRIP', 5); }
  }

  poseDuster(duster, flight);
  animateDuster(duster, flight, spray.spraying, flight.gust, dt, t);
  const camForView = screen === 'title' ? 'orbit' : camMode;
  const snapCam = camForView !== prevCamMode;
  prevCamMode = camForView;
  const tgt = nextTargetPos(mission, world);
  updateCamera(camera, flight, camForView, t, snapCam, tgt);
  renderer.render(scene, camera);
}

// --- public handles for the capture harness + debugging --------------------
window.__game = {
  get frames() { return frames; },
  get screen() { return screen; },
  get missionId() { return missionId; },
  get camMode() { return camMode; },
  get save() { return record; },
  get flight() { return flight; },
  get mission() { return mission; },
  get spray() { return spray; },
  get flightSeconds() { return flightSeconds; },
  beginMission,
  applyRefit,
  duster, world, camera,
};

window.__kit = {
  freeze() { frozen = true; },
  unfreeze() { frozen = false; },
  groundHeight,
  setDrive(d) { drive = d; },
  clearDrive() { drive = null; },
  setSpray(on) { spray.on = !!on; },
  inFrame(x, y, z) {
    const v = new THREE.Vector3(x, y, z).project(camera);
    return {
      x: Math.round((v.x + 1) / 2 * window.innerWidth),
      y: Math.round((1 - v.y) / 2 * window.innerHeight),
      visible: v.z < 1 && Math.abs(v.x) <= 1 && Math.abs(v.y) <= 1,
    };
  },
  // Shot A — fly field 1 from the strip (the harness drives the spraying).
  stageSpray() {
    beginMission(1);
    camMode = 'chase'; camIndex = 0; applyCamVisibility();
    setMessage('FIELD A · WHEAT — FLY TO THE GOLD FIELD', 6);
  },
  // Shot 2 — refill at the strip: cockpit view, duster stopped on RWY 09/27,
  // tank refilling, turnaround box up. The record is the real one earned in
  // the flight; only the camera is staged. The plane is moved to the strip
  // centre, heading east down RWY 09, so the cockpit frames the lit panel
  // with the runway, the village and the windmill ahead (wherever it actually
  // stopped after the rollout, the framing is poor). The chase view of the
  // duster on the strip is given up for it — the cover now carries the
  // external duster view.
  stageRefill() {
    flight.x = 0; flight.z = 300; flight.y = 52 + 2;
    flight.heading = Math.PI / 2; flight.speed = 0; flight.throttle = 0;
    flight.onGround = true; flight.vx = 0; flight.vz = 0; flight.vy = 0;
    flight.bank = 0; flight.pitch = 0;
    camMode = 'cockpit'; camIndex = 1; applyCamVisibility();
    setMessage('TANK REFILLING — TURNAROUND: PICK 1 OF 3', 6);
  },
  // Shot 1 — cover: chase view, low over FIELD C spraying, tank at 12%
  // with the TANK LOW decision up. The record is the real one earned in the
  // flight (fields 1–2 sprayed, landings scored); only the camera, the
  // position and the tank level are staged (same pattern as NIGHT DECK's
  // stageCover) — the decision logic itself is real, not staged. Chase (not
  // cockpit) so the DUSTER-7 itself is in frame with the field ahead and
  // the spray — the canonical flight-game view.
  stageCover() {
    beginMission(3, false);
    const f = MISSIONS[2].field;
    flight.x = f.cx + 10; flight.y = f.y + 11; flight.z = f.cz + 55;
    flight.vx = 0; flight.vy = 0; flight.vz = 0;
    flight.heading = 0; flight.pitch = 0; flight.bank = 0;
    flight.throttle = 0.7; flight.speed = 21; flight.rpm = 76;
    flight.onGround = false;
    flight.tank = 12; // TANK LOW decision fires on the real threshold
    flight.fuel = 68;
    mission.rainLeft = 570; // 09:30 on the rain clock
    spray.on = true;
    camMode = 'chase'; camIndex = 0; applyCamVisibility();
    // The floating place-name labels are 99 m-wide billboards: in chase
    // from 30 m back, FIELD C's own label fills the top third and collides
    // with the objective box + radio log. Hide them for the staged cover
    // only (layoutLabels is not called per-frame, so this persists until
    // the next camera/screen change; live chase flight keeps its labels).
    // The place still reads from the terrain, the objective box and the
    // field map, which name FIELD C / WILLOW CREEK VALLEY.
    for (const l of world.labels) l.visible = false;
    setMessage('FIELD C · ORCHARD — SPRAY LOW, MIND THE LINES', 6);
  },
  // Shot 3 — proof screen (debrief of the fields just sprayed).
  stageProof() {
    screen = 'proof'; showHUD(false);
    renderPersistentBars(flight, MISSIONS[missionId - 1], mission, camMode);
    layoutPersistentBars(); showProof(mission.lastSpray, mission.lastLanding);
  },
  // Shot 4 — title screen (flight-plan briefing board).
  stageTitle() {
    parkAtBase(); missionId = 1; screen = 'title'; showHUD(false);
    camMode = 'chase'; camIndex = 0;
    renderPersistentBars(flight, MISSIONS[0], missionState(1), camMode);
    layoutPersistentBars(); layoutLabels(); showTitle();
  },
};

// --- boot ------------------------------------------------------------------
parkAtBase();
showTitle();
layoutLabels(); // labels off on the title backdrop
requestAnimationFrame(loop);
