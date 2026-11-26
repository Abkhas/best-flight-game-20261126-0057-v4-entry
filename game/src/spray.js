// spray.js — the spray state machine, the distinctive loop. Fly low over a
// field, open the spray, cover it pass by pass; the tank empties, the nozzle
// clogs, the wind pushes the spray off the crop. Phases: idle → spraying →
// refilling. Every pass and every field completion is a real event the radio
// log and the score report. Coverage is MEASURED: the share of spray time
// inside the altitude band over the field — that number is the debrief.

import { groundHeight, fieldAt } from './terrain.js';
import { overStrip } from './flight-model.js';
import { record, addScore, logEvent } from './saves.js';
import { radio } from './radio.js';
import { sprayDriftM } from './wind.js';

export const SPRAY = {
  bandMin: 4,      // m AGL — below this the spray is wasted on the dirt
  bandMax: 30,     // m AGL — above this the wind takes it
  drain: 3.0,      // % of tank per second of spraying
  coverRate: 6.0,  // % of field coverage per second of good spray
  clogRate: 0.35,  // % clog per second of spraying
};

export function freshSpray() {
  return {
    on: false,           // pilot holds the spray open (SPACE)
    spraying: false,     // actually putting chemical down (on + in band + tank)
    refilling: false,    // on the strip, tank filling
    fieldId: 0,          // field under the plane right now (0 = none)
    coverage: 0,         // % of the active field covered
    passesDone: 0,       // passes completed on the active field
    inBandSamples: 0,    // spray seconds inside the band (accuracy)
    totalSamples: 0,     // spray seconds total
    accuracy: null,      // % — measured at field completion
    lastClip: null,      // the last obstacle clip, for the incident log
  };
}

// The spray only works low over a field, inside the band, with chemical left.
export function sprayWindow(s, field) {
  const agl = s.y - groundHeight(s.x, s.z);
  return {
    agl,
    inBand: agl >= SPRAY.bandMin && agl <= SPRAY.bandMax,
    overField: !!field,
    driftM: sprayDriftM(s.gust),
  };
}

// Per-frame spray logic. Returns an event string when something happens.
export function updateSpray(sp, s, mission, dt) {
  const field = fieldAt(s.x, s.z);
  sp.fieldId = field ? field.id : 0;
  const win = sprayWindow(s, field);

  // --- refilling: on the strip, stopped, tank fills ---
  // (on the strip only — a field stop is not a refuel)
  if (s.onGround && s.speed < 2 && overStrip(s.x, s.z)) {
    if (s.tank < 100) {
      sp.refilling = true;
      s.tank = Math.min(100, s.tank + 33 * dt);
      if (s.tank >= 100 && !sp._refillLogged) {
        sp._refillLogged = true;
        record.tankRefills += 1;
        radio('MARTHA · FARM RADIO', 'TANK FULL, SEVEN — SHE IS READY');
        logEvent('Tank refilled at Golden Acres Strip');
        return 'TANK REFILLED — 100% · READY TO FLY';
      }
    } else {
      sp.refilling = false;
      sp._refillLogged = false;
    }
  } else {
    sp.refilling = false;
    sp._refillLogged = false;
  }

  if (mission.done) { sp.spraying = false; return null; }
  const active = mission.def.field;
  const overActive = field && field.id === active.id;

  sp.spraying = sp.on && !s.onGround && s.tank > 0 && win.inBand && overActive;
  if (!sp.spraying) return null;

  // chemical + clog
  s.tank = Math.max(0, s.tank - SPRAY.drain * dt);
  s.nozzle = Math.min(100, s.nozzle + SPRAY.clogRate * dt);
  sp.totalSamples += dt;
  if (win.inBand) sp.inBandSamples += dt;
  // coverage: a clogged nozzle and a big crosswind both cost coverage
  const clogFactor = 1 - (s.nozzle / 100) * 0.5;
  const windFactor = Math.abs(win.driftM) > 8 ? 0.85 : 1;
  sp.coverage = Math.min(100, sp.coverage + SPRAY.coverRate * clogFactor * windFactor * dt);

  // a pass completes each time coverage crosses a pass boundary
  const passSize = 100 / active.passes;
  const passesNow = Math.floor(sp.coverage / passSize);
  if (passesNow > sp.passesDone) {
    sp.passesDone = passesNow;
    addScore(2500, `pass ${passesNow} of ${active.passes} over ${active.name}`, mission.id);
    radio('MARTHA · FARM RADIO', `PASS ${passesNow} OF ${active.passes} — COVERAGE ${Math.round(sp.coverage)}%`);
    logEvent(`Pass ${passesNow}/${active.passes} over ${active.name} — +2500`);
    if (sp.coverage >= 100) {
      // field complete: accuracy is the measured share of spray in the band
      sp.accuracy = sp.totalSamples > 0 ? Math.round((sp.inBandSamples / sp.totalSamples) * 100) : 0;
      const stars = sp.accuracy >= 85 ? 3 : sp.accuracy >= 65 ? 2 : 1;
      record.stars += stars;
      addScore(6000, `${active.name} complete — ${sp.accuracy}% accuracy`, mission.id);
      radio('MARTHA · FARM RADIO', `${active.name} DONE — ${sp.accuracy}% ON THE CROP`);
      logEvent(`${active.name} complete — accuracy ${sp.accuracy}%, ${stars}★, +6000`);
      mission.lastSpray = {
        accuracy: sp.accuracy, stars, coverage: 100,
        tankLeft: Math.round(s.tank), nozzle: Math.round(s.nozzle),
        passes: active.passes, ha: active.ha, name: active.name,
      };
      return `${active.name} COMPLETE +6000 — ${stars}★ · NEXT FIELD`;
    }
    return `PASS ${passesNow} OF ${active.passes} +2500 — COVERAGE ${Math.round(sp.coverage)}%`;
  }
  if (s.tank <= 0) {
    sp.on = false;
    radio('MARTHA · FARM RADIO', 'TANK DRY, SEVEN — RTB FOR A REFILL');
    logEvent('Tank ran dry over ' + active.name);
    return 'TANK DRY — RTB TO THE STRIP';
  }
  return null;
}

// SPACE (or the harness): toggle the spray.
export function toggleSpray(sp) {
  sp.on = !sp.on;
  return sp.on;
}

// Reset for the next field.
export function resetSprayForNext(sp) {
  sp.coverage = 0; sp.passesDone = 0;
  sp.inBandSamples = 0; sp.totalSamples = 0; sp.accuracy = null; sp.on = false;
}
