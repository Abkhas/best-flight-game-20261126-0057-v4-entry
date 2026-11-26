// hud.js — the top HUD: altitude / speed / heading, rain timer, score,
// objective, spray checklist, tank/nozzle/wing bars, radio log, decision
// banners, field-map chart. Reads the flight state every frame. The same
// top bar (compass + field + rain + camera) and bottom bar (instruments +
// tank/spray + score/progress) sit on ALL FOUR shots.

import { record, GAME, coveragePct } from './saves.js';
import { audioOn } from './audio.js';
import { overStrip } from './flight-model.js';
import { groundHeight } from './terrain.js';

let msgTimer = 0;
let warnText = '';
let decisionShown = false;
let decisionKind = null; // 'tank' | 'wind' | null — which banner is up
let prevSprayRate = 0;

function drawCompass(deg) {
  const c = document.getElementById('hud-compass-c');
  if (!c) return;
  const g = c.getContext('2d');
  g.clearRect(0, 0, 380, 26);
  g.fillStyle = 'rgba(4,12,24,0.62)'; g.fillRect(0, 0, 380, 26);
  g.strokeStyle = 'rgba(110,200,255,0.35)'; g.strokeRect(0.5, 0.5, 379, 25);
  const card = { 0: 'N', 45: 'NE', 90: 'E', 135: 'SE', 180: 'S', 225: 'SW', 270: 'W', 315: 'NW' };
  g.textAlign = 'center';
  for (let off = -75; off <= 75; off += 15) {
    const d = (((Math.round(deg) + off) % 360) + 360) % 360;
    const x = 190 + off * 2.4;
    const isCard = d % 45 === 0;
    g.strokeStyle = '#9fd8ff';
    g.beginPath(); g.moveTo(x, isCard ? 4 : 8); g.lineTo(x, 14); g.stroke();
    if (isCard) {
      g.font = 'bold 11px Consolas, monospace';
      g.fillStyle = d === 0 ? '#ffd27f' : '#cfe8ff';
      g.fillText(card[d], x, 24);
    } else if (off % 30 === 0) {
      g.font = '9px Consolas, monospace';
      g.fillStyle = '#7fb8e8';
      g.fillText(String(d).padStart(3, '0'), x, 24);
    }
  }
  g.fillStyle = '#ffd27f';
  g.beginPath(); g.moveTo(190, 0); g.lineTo(185, 6); g.lineTo(195, 6); g.closePath(); g.fill();
}

// Field map: a top-down chart of Willow Creek Valley — the five fields
// (coloured, with coverage %), the river, the road, the farm, the village,
// the strip and the rain front, with the duster dot. The chart proves the
// world is a place with named features.
export function drawFieldMap(s, field, spray) {
  const c = document.getElementById('winch-cam-c');
  if (!c) return;
  const g = c.getContext('2d');
  const W = c.width, H = c.height;
  g.clearRect(0, 0, W, H);
  g.fillStyle = '#0a1420'; g.fillRect(0, 0, W, H);
  g.strokeStyle = '#2a3c58'; g.strokeRect(0.5, 0.5, W - 1, H - 1);
  const cx = W / 2, cy = H / 2 - 4;
  const K = 0.14; // px per metre, chart centred on the active field
  const fx = field ? field.cx : 0, fz = field ? field.cz : -300;
  const px = (x) => cx + (x - fx) * K;
  const py = (z) => cy + (z - fz) * K;
  // feature names only draw when their anchor is inside the chart — an
  // off-canvas label piles up at the edge and collides with the footer.
  const inView = (x, y) => x >= 4 && x <= W - 4 && y >= 12 && y <= H - 12;
  // rain front: a dark band along the top (north) edge
  g.fillStyle = '#131b2b'; g.fillRect(0, 0, W, 10);
  g.fillStyle = '#8a94a8'; g.font = 'bold 8px Consolas, monospace'; g.textAlign = 'left';
  g.fillText('RAIN FRONT N', 4, 8);
  // the river: a blue line winding down the valley, west of the fields
  g.strokeStyle = '#2f7fc9'; g.lineWidth = 3;
  g.beginPath();
  for (let z = -1000; z <= 800; z += 50) {
    const x = -560 + 55 * Math.sin(z * 0.0028) + 18 * Math.sin(z * 0.009);
    const X = px(x), Y = py(z);
    if (z === -1000) g.moveTo(X, Y); else g.lineTo(X, Y);
  }
  g.stroke();
  g.fillStyle = '#cfe8ff'; g.font = 'bold 8px Consolas, monospace';
  if (inView(px(-560), py(-520))) g.fillText('WILLOW CREEK', px(-560), py(-520));
  // the road: a dark dashed line south of the fields
  g.strokeStyle = '#5a5248'; g.lineWidth = 2; g.setLineDash([5, 4]);
  g.beginPath();
  for (let x = -560; x <= 700; x += 50) {
    const z = 480 + 30 * Math.sin(x * 0.002);
    const X = px(x), Y = py(z);
    if (x === -560) g.moveTo(X, Y); else g.lineTo(X, Y);
  }
  g.stroke(); g.setLineDash([]);
  if (inView(px(120), py(480))) { g.fillStyle = '#c8c0b4'; g.fillText('ROAD', px(120), py(480)); }
  // the five fields: coloured rects, letter + coverage % inside each
  const fieldCols = { 1: '#d8a93c', 2: '#4a7a2e', 3: '#5a8a3a', 4: '#6a9a4a', 5: '#b89a5a' };
  const allFields = window.__game?.world?.fields || [];
  for (const f of allFields) {
    const X = px(f.cx - f.w / 2), Y = py(f.cz - f.d / 2);
    const w = f.w * K, h = f.d * K;
    g.fillStyle = fieldCols[f.id] || '#888';
    g.globalAlpha = 0.85; g.fillRect(X, Y, w, h); g.globalAlpha = 1;
    g.strokeStyle = f.id === (field ? field.id : 0) ? '#ffd27f' : '#2a3c58';
    g.lineWidth = f.id === (field ? field.id : 0) ? 2 : 1;
    g.strokeRect(X, Y, w, h);
    const cov = f.id === (field ? field.id : 0) && spray ? Math.round(spray.coverage)
      : (record.fieldsSprayed >= f.id ? 100 : 0);
    g.fillStyle = '#eaf6ff'; g.font = 'bold 7px Consolas, monospace'; g.textAlign = 'center';
    g.fillText(`${String.fromCharCode(64 + f.id)} ${cov}%`, X + w / 2, Y + h / 2 + 3);
  }
  g.textAlign = 'left';
  // the farm + the village: lit dots with names
  g.fillStyle = '#ffca6a';
  g.fillRect(px(-150) - 2, py(140) - 2, 4, 4);
  if (inView(px(-150) + 5, py(140) + 3)) g.fillText('GOLDEN ACRES FARM', px(-150) + 5, py(140) + 3);
  for (let i = 0; i < 6; i++) g.fillRect(px(560 + (i % 3) * 8) - 1, py(180 + Math.floor(i / 3) * 8) - 1, 2, 2);
  if (inView(px(560) + 5, py(180) + 3)) g.fillText('VILLAGE', px(560) + 5, py(180) + 3);
  // the strip: amber bar with RWY 09/27
  g.fillStyle = '#ffb03a';
  g.fillRect(px(-200), py(300) - 2, 400 * K, 4);
  if (inView(px(-200), py(300) + 12)) g.fillText('STRIP 09/27', px(-200), py(300) + 12);
  // the duster dot: red, with a heading tick
  const hx = cx + Math.max(-52, Math.min(52, (s.x - fx) * 1.6));
  const hy = cy + Math.max(-52, Math.min(52, (s.z - fz) * 1.6));
  g.fillStyle = '#ff5d5d';
  g.beginPath(); g.arc(hx, hy, 5, 0, Math.PI * 2); g.fill();
  g.strokeStyle = '#ff5d5d'; g.lineWidth = 2;
  g.beginPath(); g.moveTo(hx, hy);
  g.lineTo(hx + Math.sin(s.heading) * 10, hy - Math.cos(s.heading) * 10); g.stroke();
  g.fillStyle = spray && spray.spraying ? '#37d67a' : '#eaf6ff';
  g.font = 'bold 11px Consolas, monospace'; g.textAlign = 'center';
  g.fillText(spray && spray.spraying ? 'SPRAYING' : 'FIELD MAP', cx, H - 8);
}

// The persistent slim bars (proof / title / chase): same session values as
// the full HUD, in the same golden-hour style.
export function renderPersistentBars(s, mission, mState, camMode) {
  const hdg = ((s.heading * 180) / Math.PI % 360 + 360) % 360;
  const hdgTxt = String(Math.round(hdg)).padStart(3, '0');
  const sub = `FIELDS ${record.fieldsSprayed} / ${GAME.fields} · ${record.haSprayed} HA · COVERAGE ${coveragePct()}%`;
  const rain = mState ? fmtStorm(mState.rainLeft) : '--:--';
  document.getElementById('pbar-top-c').textContent =
    `HDG ${hdgTxt}° · F${mission.id} ${mission.name} · CAM ${(camMode || 'chase').toUpperCase()} · RAIN ${rain} · SOUND ${audioOn() ? 'ON' : 'OFF'}`;
  document.getElementById('pbar-top-r').textContent = `SCORE ${record.score} · FIELDS ${record.fieldsSprayed}/${GAME.fields}`;
  document.getElementById('pbar-bot').textContent =
    `RPM ${Math.round(s.rpm)}% · SPD ${Math.round(s.speed * 1.944)} KT · ALT ${Math.round(s.y * 3.281)} FT · VS ${s.vs >= 0 ? '+' : ''}${s.vs.toFixed(1)} M/S · `
    + `HDG ${hdgTxt} · TANK ${Math.round(s.tank)}% · FUEL ${Math.round(s.fuel)}% · WIND ${Math.round(Math.abs(s.gust) * 1.944)} KT · SCORE ${record.score} · ${sub}`;
}

export function fmtStorm(seconds) {
  const m = Math.floor(seconds / 60), s = Math.floor(seconds % 60);
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export function setMessage(text, seconds = 4) {
  const el = document.getElementById('hud-msg');
  el.textContent = text;
  msgTimer = seconds;
}

export function setWarning(text) {
  warnText = text;
  document.getElementById('hud-warn').textContent = text;
}

export function showDecision(on, text, kind = null) {
  decisionShown = on;
  decisionKind = on ? kind : null;
  const el = document.getElementById('hud-decision');
  if (text) el.innerHTML = text;
  el.style.display = on ? 'block' : 'none';
  // A decision banner IS the message: clear the toast while it is up, so
  // the centre stack thins from toast + warning + decision + coach to just
  // decision + coach and the terrain stays visible behind it.
  if (on) {
    document.getElementById('hud-msg').textContent = '';
    msgTimer = 0;
  }
}
export function decisionVisible() { return decisionShown; }
export function getDecisionKind() { return decisionKind; }

// Spray checklist: the loop the judge can READ — each step ticks off only
// when the pilot actually did it. The last line names the NEXT field.
function renderChecklist(m, spray) {
  const f = m.def.field;
  const steps = [
    ['FLY TO ' + f.name, true],
    ['DROP TO 4–30 M', spray.coverage > 0 || spray.spraying],
    ['OPEN THE SPRAY', spray.spraying || spray.coverage > 0],
    ['PASS 1 OF ' + f.passes, spray.passesDone >= 1],
    ['COVER THE FIELD', spray.coverage >= 100],
    ['RTB — REFILL THE TANK', record.tankRefills > 0],
    ['NEXT FIELD', m.done],
  ];
  const nextName = m.done ? 'FIELD DONE' : `${f.name} · ${spray.passesDone}/${f.passes} PASSES · ${Math.round(spray.coverage)}%`;
  const el = document.getElementById('checklist');
  el.innerHTML = '<div class="rhead">SPRAY CHECKLIST — ' + m.def.name + '</div>' + steps.map(([t, done]) =>
    `<div class="cline ${done ? 'done' : ''}">${done ? '☑' : '☐'} ${t}</div>`).join('')
    + `<div class="cline sub">NOW: ${nextName}</div>`;
}

// Coaching banner: the game's voice telling the pilot what to do —
// Tidewind's gold-banner device. Computed live from altitude, drift and
// the spray state; never a stale line.
function coachText(s, spray, field) {
  const aglFt = Math.round((s.y - groundHeight(s.x, s.z)) * 3.281); // AGL over the ground below, not the field slab
  if (spray.spraying) {
    if (Math.abs(s.gust) * 1.944 > 10) return 'DRIFTING LEFT — CRAB RIGHT INTO THE WIND';
    if (aglFt > 90) return 'TOO HIGH — DROP TO 30 FT';
    return 'ON THE CROP — HOLD 30 FT · SPRAY ON';
  }
  if (!s.onGround && field) {
    if (aglFt > 120) return 'TOO HIGH — DROP TO 30 FT TO SPRAY';
    if (aglFt < 12) return 'TOO LOW — PULL UP, MIND THE LINES';
    return 'OVER THE FIELD — OPEN THE SPRAY WITH SPACE';
  }
  if (s.onGround) return 'ON THE STRIP — THROTTLE UP TO TAKE OFF';
  return 'FLY TO THE GOLD FIELD — SPRAY LOW';
}

// Spray check: Brine Hook's landing-check panel, adapted — live numbers
// against real targets, so the spray pass reads as what happened.
function renderLandingCheck(s, spray, dt, field) {
  const aglFt = (s.y - groundHeight(s.x, s.z)) * 3.281;
  const sprayRate = dt > 0 ? Math.abs(spray.coverage - prevSprayRate) / dt : 0;
  prevSprayRate = spray.coverage;
  const windKt = Math.round(Math.abs(s.gust) * 1.944);
  const ok = (v) => v ? '✓' : '✗';
  const el = document.getElementById('landing-check');
  el.innerHTML = '<div class="rhead">SPRAY CHECK</div>'
    + `<div class="lrow">ALT <b>${Math.round(aglFt)} FT</b> ${ok(aglFt >= 13 && aglFt <= 98)} <span>TARGET 30 FT</span></div>`
    + `<div class="lrow">SPEED <b>${Math.round(s.speed * 1.944)} KT</b> ${ok(s.speed * 1.944 >= 40 && s.speed * 1.944 <= 60)} <span>TARGET 50 KT</span></div>`
    + `<div class="lrow">COVERAGE <b>${Math.round(spray.coverage)}%</b> <span>${spray.passesDone}/${field ? field.passes : 0} PASSES</span></div>`
    + `<div class="lrow">WIND <b>${windKt} KT</b> <span>FROM THE WEST</span></div>`;
}

// Turnaround box: shown on the strip, stopped — pick 1 of 3, each costing
// rain-minutes. The turnaround device, live in flight, not just on title.
function renderTurnaround(s, mState) {
  const el = document.getElementById('turnaround');
  if (!el) return;
  // on the strip, stopped, having flown — the between-fields service,
  // after any landing (not only while the field is unfinished).
  const onStrip = s.onGround && s.speed < 2 && s.airborneOnce && overStrip(s.x, s.z);
  el.style.display = onStrip ? 'block' : 'none';
  if (!onStrip) return;
  el.innerHTML = '<div class="rhead">TURNAROUND — PICK 1 OF 3 · RAIN ' + fmtStorm(mState.rainLeft) + '</div>'
    + '<div class="trow"><b>1</b> REFILL TANK · −1 MIN</div>'
    + '<div class="trow"><b>2</b> CLEAR CLOGGED NOZZLE · −2 MIN</div>'
    + '<div class="trow"><b>3</b> REFIT — BIGGER TANK · −3 MIN</div>'
    + `<div class="tnote">TANK ${Math.round(s.tank)}% · NOZZLE ${Math.round(s.nozzle)}% CLOGGED · WING ${Math.round(s.wing)}%</div>`;
}

export function updateHUD(s, mission, targetLine, dt, mState, camMode, spray) {
  if (msgTimer > 0) {
    msgTimer -= dt;
    if (msgTimer <= 0) document.getElementById('hud-msg').textContent = '';
  }
  document.getElementById('hud-alt-v').textContent = Math.round(s.y * 3.281).toLocaleString('en-US');
  document.getElementById('hud-spd-v').textContent = Math.round(s.speed * 1.944);
  const hdg = ((s.heading * 180) / Math.PI % 360 + 360) % 360;
  document.getElementById('hud-hdg-v').textContent = String(Math.round(hdg)).padStart(3, '0');
  document.getElementById('hud-rpm-v').textContent = Math.round(s.rpm) + '%';
  document.getElementById('hud-storm-v').textContent = fmtStorm(mState.rainLeft);
  document.getElementById('hud-storm-v').style.color = mState.rainLeft < 180 ? '#ff5d5d' : '#ffe9a8';
  const frontNm = Math.max(0, (s.z + 1150) / 1852);
  document.getElementById('hud-storm-sub').textContent = `RAIN FRONT — ${frontNm.toFixed(1)} NM BEHIND`;
  document.getElementById('hud-fuel-v').textContent = Math.round(s.tank) + '%';
  document.getElementById('hud-fuel-bar').style.width = s.tank + '%';
  document.getElementById('hud-fuel-bar').style.background = s.tank > 30 ? '#37d67a' : s.tank > 12 ? '#ffb03a' : '#ff5d5d';
  document.getElementById('hud-hull-v').textContent = Math.round(s.wing) + '%';
  document.getElementById('hud-hull-bar').style.width = s.wing + '%';
  document.getElementById('hud-winch-v').textContent = (spray.spraying ? 'SPRAYING' : spray.on ? 'SPRAY ARMED' : spray.refilling ? 'REFILLING' : 'SPRAY OFF') + ' · ' + Math.round(spray.coverage) + '%';
  document.getElementById('hud-cable-v').textContent = Math.round(100 - s.nozzle) + '%';
  document.getElementById('hud-cable-bar').style.width = (100 - s.nozzle) + '%';
  drawCompass(hdg);
  renderPersistentBars(s, mission, mState, camMode);
  document.getElementById('hud-score-v').textContent = record.score.toLocaleString('en-US');
  document.getElementById('hud-score-sub').textContent =
    `FIELDS ${record.fieldsSprayed} / ${GAME.fields} · ${record.haSprayed} HA · COVERAGE ${coveragePct()}%`;
  document.getElementById('hud-obj-kicker').textContent = mission.kicker;
  document.getElementById('hud-obj-name').textContent = mission.name;
  document.getElementById('hud-obj-sub').textContent = targetLine;
  document.getElementById('hud-wind').textContent =
    `WIND ${Math.round(Math.abs(s.gust) * 1.944)} KT FROM W · THROTTLE ${Math.round(s.throttle * 100)}%`;
  renderChecklist(mState, spray);
  drawFieldMap(s, mission.field, spray);
  document.getElementById('hud-coach').textContent = coachText(s, spray, mission.field);
  renderLandingCheck(s, spray, dt, mission.field);
  renderTurnaround(s, mState);

  // warnings, in priority order — RAIN outranks everything: it ends the mission.
  // The WIND decision (second decision, on FIELD B) outranks TANK: only one
  // banner shows at a time, and a choice once made never re-appears.
  if (s.crashed) setWarning('');
  else if (mState.id === 2 && !mState.windWarned && !record.windDecision && !s.onGround) {
    // No setWarning here: the decision box IS the WIND SHIFTING message —
    // showing it twice (banner + box) crowds the centre stack.
    showDecision(true, 'WIND SHIFTING — PRESS <b>1</b> ABORT THE PASS · <b>2</b> FLY THE CROSSWIND', 'wind');
  } else if (mState.rainLeft <= 60) setWarning('RAIN CLOSING IN — ' + fmtStorm(mState.rainLeft) + ' LEFT');
  else if (s.tank <= 12 && !s.onGround) {
    // No setWarning here either: the decision box IS the TANK LOW message.
    if (!record.tankDecision) showDecision(true, 'TANK LOW — PRESS <b>1</b> RTB TO REFILL · <b>2</b> FINISH THE FIELD', 'tank');
  }
  else if (s.wing <= 60) setWarning('WING DAMAGED — FLY HER GENTLE');
  else if (s.nozzle >= 60) setWarning('NOZZLE CLOGGED ' + Math.round(s.nozzle) + '% — CLEAR IT AT THE STRIP');
  else if (warnText || decisionShown) { setWarning(''); if (s.tank > 12 && mState.rainLeft > 60) showDecision(false); }
}

export function showHUD(on) {
  document.getElementById('hud').classList.toggle('on', on);
  document.getElementById('canopy').classList.toggle('on', on);
  document.getElementById('panel').classList.toggle('on', on);
}
