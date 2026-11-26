// missions.js — the campaign: 5 fields with DIFFERENT goals, winds and
// hazards. Field A wheat (3 passes), Field B corn (2 passes, a crosswind),
// Field C orchard (precision, trees + power lines), Field D river field,
// Field E hillside field. Counts here are the honest totals in saves.js
// (5 fields, 12.4 ha, 15 stars) — change them here and saves.js follows.

import { FIELDS, STRIP, groundHeight } from './terrain.js';
import { record, logEvent, addScore } from './saves.js';
import { radio } from './radio.js';
import { touchdown, applyLanding, overStrip } from './flight-model.js';
import { resetSprayForNext } from './spray.js';

export const MISSIONS = [
  {
    id: 1, name: 'FIELD A · WHEAT', kicker: 'FIELD 1 OF 5 · WHEAT · 3 PASSES',
    brief: 'Three passes over the wheat before the rain — low and steady.',
    radio: 'THREE PASSES OVER THE WHEAT, SEVEN',
    goal: '3 PASSES · WHEAT · 3.2 HA',
    field: FIELDS[0], strip: STRIP, rainMinutes: 12, gust: 3.0, weather: 'golden',
    spawn: { x: 0, y: STRIP.y + 2, z: 300, heading: 0, throttle: 0 },
  },
  {
    id: 2, name: 'FIELD B · CORN', kicker: 'FIELD 2 OF 5 · CORN · CROSSWIND',
    brief: 'Corn in a crosswind — the spray drifts east, crab right.',
    radio: 'CORN IN A CROSSWIND — CRAB RIGHT, SEVEN',
    goal: '2 PASSES · CORN · CROSSWIND · 2.3 HA',
    field: FIELDS[1], strip: STRIP, rainMinutes: 12, gust: 5.0, weather: 'golden',
    spawn: { x: 0, y: STRIP.y + 2, z: 300, heading: 0, throttle: 0 },
  },
  {
    id: 3, name: 'FIELD C · ORCHARD', kicker: 'FIELD 3 OF 5 · ORCHARD · PRECISION',
    brief: 'Precision over the orchard — trees and power lines in the way.',
    radio: 'ORCHARD, SEVEN — MIND THE LINES',
    goal: '2 PASSES · ORCHARD · PRECISION · 1.9 HA',
    field: FIELDS[2], strip: STRIP, rainMinutes: 12, gust: 3.5, weather: 'golden',
    spawn: { x: 0, y: STRIP.y + 2, z: 300, heading: 0, throttle: 0 },
  },
  {
    id: 4, name: 'FIELD D · RIVER', kicker: 'FIELD 4 OF 5 · RIVER FIELD',
    brief: 'The river field — low over Willow Creek, watch the trees.',
    radio: 'RIVER FIELD, SEVEN — LOW OVER THE CREEK',
    goal: '2 PASSES · RIVER FIELD · 2.8 HA',
    field: FIELDS[3], strip: STRIP, rainMinutes: 12, gust: 4.0, weather: 'golden',
    spawn: { x: 0, y: STRIP.y + 2, z: 300, heading: 0, throttle: 0 },
  },
  {
    id: 5, name: 'FIELD E · HILLSIDE', kicker: 'FIELD 5 OF 5 · HILLSIDE',
    brief: 'The hillside field — the last one before the rain. Climb for it.',
    radio: 'LAST FIELD, SEVEN — THE HILLSIDE',
    goal: '2 PASSES · HILLSIDE · 2.2 HA',
    field: FIELDS[4], strip: STRIP, rainMinutes: 12, gust: 4.5, weather: 'golden',
    spawn: { x: 0, y: STRIP.y + 2, z: 300, heading: 0, throttle: 0 },
  },
];

export const CAMPAIGN_FIELDS = MISSIONS.length; // 5
export const CAMPAIGN_HA = MISSIONS.reduce((n, m) => n + m.field.ha, 0); // 12.4
export const CAMPAIGN_STARS = CAMPAIGN_FIELDS * 3; // 15 — 3 stars per field

export function missionState(id) {
  const def = MISSIONS[id - 1];
  return {
    id, def, done: false, result: null,
    rainLeft: def.rainMinutes * 60, // seconds — the global countdown
    rainFailed: false,
    lastSpray: null, // debrief measures for the most recent field
    lastLanding: null,
    windWarned: false, // the WIND SHIFTING decision, once per field
  };
}

// Next target the pilot should fly toward (for the objective line + marker).
export function nextTargetPos(m, world) {
  if (m.done) return { kind: 'strip', x: m.def.strip.x, y: m.def.strip.y, z: m.def.strip.z };
  const f = m.def.field;
  return { kind: 'field', x: f.cx, y: f.y, z: f.cz };
}

function distTo(s, x, y, z) { return Math.hypot(s.x - x, s.y - y, s.z - z); }

function relArrow(s, x, z) {
  const want = Math.atan2(x - s.x, -(z - s.z));
  const rel = (((want - s.heading) * 180 / Math.PI) % 360 + 540) % 360 - 180;
  const a = Math.abs(rel);
  if (a <= 22) return '↑ AHEAD';
  if (a <= 67) return rel > 0 ? '↗ RIGHT' : '↖ LEFT';
  if (a <= 112) return rel > 0 ? '→ RIGHT' : '← LEFT';
  if (a <= 157) return rel > 0 ? '↘ BEHIND-R' : '↙ BEHIND-L';
  return '↓ BEHIND';
}

export function nextTarget(m, world, s, spray) {
  const t = nextTargetPos(m, world);
  const d = Math.round(distTo(s, t.x, t.y, t.z));
  if (m.done) return `Field done — strip ${d} m ${relArrow(s, t.x, t.z)} — land and refuel`;
  const f = m.def.field;
  const left = f.passes - (spray ? spray.passesDone : 0);
  return `${f.name} — ${left} pass${left === 1 ? '' : 'es'} left · ${d} m ${relArrow(s, t.x, t.z)} — spray low, 4–30 m`;
}

// Per-frame mission logic. Returns an event string when something happens.
export function updateMission(m, s, spray, world, hooks, dt) {
  // --- the rain clock: the global countdown that forces decisions ---
  if (!m.done && !m.rainFailed) {
    m.rainLeft -= dt;
    if (m.rainLeft <= 0) {
      m.rainLeft = 0; m.rainFailed = true;
      radio('MARTHA · FARM RADIO', 'RAIN IS HERE — SPRAYING IS DONE');
      logEvent(`Rain arrived on field ${m.id} — failed`);
      hooks.onRainFail?.(m);
      return 'RAIN ARRIVED — SPRAYING DONE';
    }
  }

  // --- obstacle clips: power-line poles at FIELD B and FIELD C ---
  if (!s.onGround && world.powerPoles) {
    for (const p of world.powerPoles) {
      const d = Math.hypot(s.x - p.x, s.z - p.z);
      if (d < 5 && s.y < p.y + 2 && s.y > p.y - 16) {
        if (!spray._clipCool || spray._clipCool <= 0) {
          spray._clipCool = 4;
          s.wing = Math.max(0, s.wing - 15);
          s.nozzle = Math.min(100, s.nozzle + 20);
          record.clips += 1;
          const inc = `FIELD ${m.id}: clipped a power line, wing 100%→${Math.round(s.wing)}%`;
          record.incidents.push(inc);
          radio('MARTHA · FARM RADIO', 'CLIPPED A LINE — CHECK THE WING');
          logEvent(inc);
          return 'CLIPPED A POWER LINE — WING ' + Math.round(s.wing) + '% · NOZZLE ' + Math.round(s.nozzle) + '%';
        }
      }
    }
  }
  if (spray._clipCool > 0) spray._clipCool -= dt;

  // --- field complete: move to the next field ---
  if (spray.coverage >= 100 && !m.done) {
    m.done = true; m.result = 'complete';
    record.fieldsSprayed += 1;
    record.haSprayed = Math.round((record.haSprayed + m.def.field.ha) * 10) / 10;
    record.missionsComplete += 1;
    record.refitPoints += 1;
    radio('MARTHA · FARM RADIO', `${m.def.name} DONE — ${record.fieldsSprayed} OF 5 FIELDS`);
    logEvent(`Field ${m.id} complete — ${record.fieldsSprayed}/5 fields, ${record.haSprayed} ha`);
    hooks.onComplete?.(m.def);
    return `${m.def.name} COMPLETE — ${record.fieldsSprayed}/5 FIELDS · NEXT FIELD WAITS`;
  }

  // --- landing on the strip (with or without a field done) ---
  // Only a real touchdown counts: the plane must have been airborne.
  if (s.onGround && s.airborneOnce) {
    const verdict = touchdown(s);
    if (verdict === 'soft' || verdict === 'hard') {
      const sink = s.touchSink;
      const pts = verdict === 'soft' ? 4000 : 2000;
      // score the landing once per touchdown (not every frame on the ground)
      if (!m._landingScored) {
        m._landingScored = true;
        addScore(pts, `${verdict} landing on RWY 09/27 (${sink.toFixed(1)} m/s)`, m.id);
        m.lastLanding = {
          sink, verdict, points: pts,
          touchdownSpeed: Math.round(s.speed * 1.944),
          // lateral offset from the runway centreline (z = 300), not the
          // radial distance from the strip centre — the centreline is
          // what a pilot aligns to.
          offCentre: Math.abs(s.z - STRIP.z),
          sprayErr: null,
        };
        if (record.bestLandingVs === null || sink < record.bestLandingVs) record.bestLandingVs = sink;
        if (verdict === 'soft') record.softLandings += 1; else record.hardLandings += 1;
        applyLanding(s, verdict);
        radio('MARTHA · FARM RADIO', `${verdict === 'soft' ? 'GREASED IT' : 'HARD ONE'} +${pts} — TANK AT THE PUMP`);
        logEvent(`${verdict} landing on the strip ${sink.toFixed(1)} m/s, +${pts}`);
        return `${verdict === 'soft' ? 'GREASED IT' : 'HARD LANDING'} +${pts} — REFILL AT THE STRIP`;
      }
    } else if (verdict === 'crash') {
      record.crashes += 1;
      logEvent('Crash on the strip — sortie over');
      hooks.onCrash?.('strip impact');
      return 'CRASH — STRIP IMPACT';
    } else if (verdict === 'rough') {
      // a field stop: the duster sits in the crop — take off again when ready
      if (!m._roughLogged) {
        m._roughLogged = true;
        logEvent('Field stop in the crop — throttle up to take off again');
        return 'FIELD STOP — THROTTLE UP TO TAKE OFF AGAIN';
      }
    }
  } else {
    m._landingScored = false;
    m._roughLogged = false;
  }
  return null;
}
