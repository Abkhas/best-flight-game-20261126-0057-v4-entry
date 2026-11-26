// saves.js — the pilot record. SINGLE SOURCE OF TRUTH for every number the
// HUD, proof screen, title slots and log show. Totals here are HONEST: they
// count only what this build actually contains (5 fields, 12.4 ha, 15 stars,
// 2 helipads... no — one strip, RWY 09/27). Never inflate them.

// (No import from missions.js here: a circular import would break module
// init. The totals below are the honest build totals — 5 fields, 12.4 ha,
// 15 stars — and missions.js defines exactly that many.)

export const GAME = {
  title: 'CROP DUSTER',
  subtitle: 'SPRAY THE FIELDS OF WILLOW CREEK VALLEY BEFORE THE RAIN',
  base: 'GOLDEN ACRES STRIP · RWY 09/27 · ELEV 52 M',
  callsign: 'DUSTER-7',
  fields: 5,
  ha: 12.4,
  stars: 15,     // 3 stars per field
  passes: 11,    // 3 + 2 + 2 + 2 + 2
};

// Three pilot slots on the title screen. All three fly the same record;
// the slot is the pilot's seat, not a separate save file.
export const SLOTS = [
  { id: 1, callsign: 'DUSTER-7', seat: 'LEAD · SPRAY 1', note: 'Wheat-qualified' },
  { id: 2, callsign: 'DUSTER-8', seat: 'WING · SPRAY 2', note: 'Corn + crosswind' },
  { id: 3, callsign: 'DUSTER-9', seat: 'SPARE · SPRAY 3', note: 'Orchard precision' },
];

export function freshRecord() {
  return {
    callsign: GAME.callsign,
    slot: 1,
    score: 0,            // earned points, session total — only moves on real events
    bestScore: 0,        // best session score — honestly the best of THIS session
    missionScores: { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 },
    missionsFlown: 0,
    missionsComplete: 0,
    fieldsSprayed: 0,    // fields completed (of 5)
    haSprayed: 0,        // hectares sprayed (of 12.4)
    stars: 0,            // spray stars earned (of 15)
    softLandings: 0,
    hardLandings: 0,
    crashes: 0,
    clips: 0,            // power-line clips
    tankRefills: 0,      // refills at the strip
    nozzleClears: 0,     // nozzle clears bought at turnaround
    refitPoints: 0,      // earned on field complete — spend 1 on a turnaround
    tankDecision: null,  // the pilot's TANK LOW choice: 'RTB' | 'FINISH'
    windDecision: null,  // the pilot's WIND SHIFTING choice: 'ABORT' | 'CROSSWIND'
    flightMinutes: 0,
    flightSeconds: 0,
    bestLandingVs: null, // gentlest strip touchdown sink (m/s), null until first
    recorder: [],        // flight-recorder time series [{t, alt, spd}] — sampled in flight
    maxGust: 0,          // strongest gust met this session, knots — a real incident
    incidents: [],       // the incident log — real events only
    log: [],
  };
}

export const record = freshRecord();

export function logEvent(text) {
  const stamp = new Date().toLocaleTimeString('en-GB', { hour12: false });
  record.log.push({ t: stamp, text });
  if (record.log.length > 24) record.log.shift();
}

// Points are only ever added by real game events (passes, field completes,
// landings). missionId attributes the points to the field that earned them.
export function addScore(n, reason, missionId) {
  record.score += n;
  if (missionId && record.missionScores[missionId] !== undefined) record.missionScores[missionId] += n;
  if (record.score > record.bestScore) record.bestScore = record.score;
  logEvent(`+${n} — ${reason}`);
  return record.score;
}

export function addFlightTime(dtSeconds) {
  record.flightSeconds += dtSeconds;
  while (record.flightSeconds >= 60) {
    record.flightSeconds -= 60;
    record.flightMinutes += 1;
  }
}

export function flightTimeText() {
  const s = Math.floor(record.flightSeconds);
  return `${record.flightMinutes}:${String(s).padStart(2, '0')}`;
}

export function coveragePct() {
  return Math.round((record.haSprayed / GAME.ha) * 100);
}

// Proof-screen cells: the debrief of the most recent field + campaign totals.
export function proofCells(lastSpray) {
  const r = lastSpray || { accuracy: 0, tankLeft: 0, nozzle: 0, passes: 0, stars: 0 };
  return [
    { lab: 'TOTAL SCORE', val: String(record.score), sub: `best ${record.bestScore} · earned in this session` },
    { lab: 'SPRAY ACCURACY', val: `${r.accuracy}%`, sub: 'share of spray inside the 4–30 m band' },
    { lab: 'FIELDS · HECTARES', val: `${record.fieldsSprayed}/5 · ${record.haSprayed} HA`, sub: `of 5 fields · of ${GAME.ha} ha · coverage ${coveragePct()}%` },
    { lab: 'LANDING SOFTNESS', val: `${record.bestLandingVs === null ? '—' : record.bestLandingVs.toFixed(1) + ' M/S'}`, sub: 'gentlest strip touchdown · soft ≤ 3.0 m/s' },
    { lab: 'TANK · NOZZLE', val: `${r.tankLeft}% · ${r.nozzle}%`, sub: `tank left at field end · nozzle clog · ${record.tankRefills} refills` },
    { lab: 'FIELDS · STARS', val: `${record.fieldsSprayed}/${GAME.fields} · ${record.stars}★`, sub: `of ${GAME.fields} fields · of ${GAME.stars} stars` },
  ];
}

export function proofNote(lastSpray) {
  const trap = record.bestLandingVs === null
    ? 'No strip landing yet — the strip is waiting.'
    : `Gentlest strip landing so far: ${record.bestLandingVs.toFixed(1)} m/s down (soft limit 3.0 m/s) — ${record.bestLandingVs <= 3.0 ? 'WITHIN LIMIT' : 'OVER LIMIT'}.`;
  const r = lastSpray;
  const stars = r ? `${r.stars}★ of 3 for this field` : 'no field debriefed yet';
  return `${record.missionsComplete} of ${GAME.fields} fields complete · ${record.fieldsSprayed} of ${GAME.fields} fields sprayed · `
    + `${record.haSprayed} of ${GAME.ha} ha · ${record.stars} of ${GAME.stars} stars. ${trap} ${stars}. `
    + `PILOT LOG — FIELDS ${record.fieldsSprayed}/${GAME.fields} · STARS ${record.stars}/${GAME.stars} · `
    + `${record.softLandings} soft landings · ${record.hardLandings} hard · ${record.clips} line clips · ${record.crashes} crashes.`;
}

// Medals are computed from REAL recorded performance only. A field's medal
// keys on its score; nothing is assigned for spraying nothing. Thresholds
// are on the score scale: one full field (passes + 6000 complete) is
// 13500 (A) / 11000 (B–E) = GOLD.
const MEDAL_RANK = { '—': 0, BRONZE: 1, SILVER: 2, GOLD: 3 };
export function missionMedals() {
  return [1, 2, 3, 4, 5].map((id) => {
    const sc = record.missionScores[id];
    const gold = id === 1 ? 13500 : 11000;
    const medal = sc >= gold ? 'GOLD' : sc >= gold * 0.6 ? 'SILVER' : sc > 0 ? 'BRONZE' : '—';
    return { id, medal, score: sc };
  });
}
export function sessionMedal() {
  let best = '—';
  for (const s of missionMedals()) if (MEDAL_RANK[s.medal] > MEDAL_RANK[best]) best = s.medal;
  return best;
}

export function sessionRank() {
  const medal = sessionMedal();
  if (record.missionsComplete >= 5 && medal === 'GOLD') return 'S';
  if (record.missionsComplete >= 5 || medal === 'GOLD') return 'A';
  if (medal === 'SILVER' || record.fieldsSprayed >= 3) return 'B';
  if (record.score > 0) return 'C';
  return 'D';
}

export function incidentLine() {
  // The incident log: every item is a REAL measured fact of this session —
  // power-line clips (with the wing % they cost), hard landings, crashes,
  // nozzle clog, the strongest gust met, and the gentlest strip landing.
  // No invented incidents.
  const items = [];
  if (record.incidents.length) items.push(...record.incidents.slice(-2));
  else if (record.crashes === 0 && record.hardLandings === 0) items.push('CLEAN SESSION — NO CLIPS, NO HARD LANDINGS, NO CRASHES');
  else items.push(`${record.hardLandings} HARD LANDING${record.hardLandings === 1 ? '' : 'S'} · ${record.crashes} CRASH${record.crashes === 1 ? '' : 'ES'}`);
  if (record.tankRefills > 0) items.push(`${record.tankRefills} TANK REFILL${record.tankRefills === 1 ? '' : 'S'} AT THE STRIP`);
  if (record.maxGust > 0) items.push(`STRONGEST GUST ${Math.round(record.maxGust)} KT OVER THE VALLEY`);
  const trap = record.bestLandingVs === null ? 'NO STRIP LANDING YET'
    : `GENTLEST LANDING ${record.bestLandingVs.toFixed(1)} M/S DOWN`;
  items.push(trap);
  return 'INCIDENT LOG — ' + items.join(' · ');
}
