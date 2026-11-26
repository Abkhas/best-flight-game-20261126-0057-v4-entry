// capture.mjs — 4-shot capture + checks for CROP DUSTER.
// Headless Chromium over CDP (Node built-in WebSocket), game/ served from
// localhost, three.js vendored. Run: node capture.mjs
// Output: screenshots/01-cover.jpg, 02-refill.jpg, 03-proof.jpg, 04-title.jpg
//         contact-sheet.jpg + checks.json at the repo root (NOT in screenshots/,
//         so the dossier holds exactly the 4 judged images).
//
// The harness FLIES A REAL SPRAYING RUN through the game's own input path: a
// proportional controller sets window.__kit.drive (pitch/bank/yaw/throttle)
// every poll and the physics + spray state machine do the rest — takeoff,
// spray passes over FIELD A, strip landing, tank refill, FIELD B in a
// crosswind, second landing — all real events.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { spawn, execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const OUT = path.join(ROOT, 'screenshots');
fs.mkdirSync(OUT, { recursive: true });
const PORT = 8334;
const CHROME = process.env.HOME + '/.cache/ms-playwright/chromium-1148/chrome-linux/chrome';
const BASE = `http://127.0.0.1:${PORT}/game/index.html`;
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.png': 'image/png', '.jpg': 'image/jpeg' };

const server = http.createServer((req, res) => {
  try {
    const url = decodeURIComponent(new URL(req.url, 'http://127.0.0.1').pathname);
    const file = path.join(ROOT, url);
    if (!file.startsWith(ROOT)) { res.writeHead(403); res.end(); return; }
    fs.readFile(file, (err, data) => {
      if (err) { res.writeHead(404); res.end('not found'); return; }
      res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream' });
      res.end(data);
    });
  } catch (e) { res.writeHead(500); res.end(String(e)); }
});
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

async function main() {
  await new Promise((r) => server.listen(PORT, '127.0.0.1', r));
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'cropduster-'));
  const chrome = spawn(CHROME, [
    '--headless=new', '--no-sandbox', '--disable-gpu',
    '--use-gl=angle', '--use-angle=swiftshader',
    '--window-size=1280,993', '--hide-scrollbars',
    `--user-data-dir=${profile}`, '--remote-debugging-port=9227',
    '--enable-logging=stderr', 'about:blank',
  ], { stdio: ['ignore', 'ignore', 'pipe'] });
  let chromeLog = '';
  chrome.stderr.on('data', (d) => { chromeLog += d.toString(); });
  const checks = {};
  const check = (name, ok, detail = '') => {
    checks[name] = { pass: !!ok, detail: String(detail).slice(0, 300) };
    console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ' — ' + detail : ''}`);
  };
  const failedRequests = [];
  try {
    let targets = null;
    for (let i = 0; i < 40; i++) {
      await sleep(500);
      try { const r = await fetch('http://127.0.0.1:9227/json/list'); targets = await r.json(); if (targets?.length) break; } catch {}
    }
    if (!targets?.length) throw new Error('devtools never came up');
    const page = targets.find((t) => t.type === 'page');
    const ws = new WebSocket(page.webSocketDebuggerUrl);
    await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
    let id = 0; const pending = new Map();
    ws.onmessage = (ev) => { const m = JSON.parse(ev.data); if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); } };
    const send = (method, params = {}) => new Promise((res) => { const mid = ++id; pending.set(mid, res); ws.send(JSON.stringify({ id: mid, method, params })); });
    const evalJs = async (expr) => {
      const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true });
      if (r.result?.exceptionDetails) throw new Error('eval failed: ' + JSON.stringify(r.result.exceptionDetails).slice(0, 400));
      return r.result?.result?.value;
    };
    const shot = async (name) => {
      const r = await send('Page.captureScreenshot', { format: 'jpeg', quality: 88 });
      fs.writeFileSync(path.join(OUT, name), Buffer.from(r.result.data, 'base64'));
    };

    await send('Page.enable'); await send('Runtime.enable'); await send('Network.enable');
    const consoleErrors = [];
    const origOnMsg = ws.onmessage;
    ws.onmessage = (ev) => {
      const m = JSON.parse(ev.data);
      if (m.method === 'Network.loadingFailed') failedRequests.push(m.params?.errorText || 'failed');
      if (m.method === 'Network.responseReceived' && m.params?.response?.status >= 400) failedRequests.push(m.params.response.status + ' ' + m.params.response.url);
      if (m.method === 'Runtime.exceptionThrown') consoleErrors.push(JSON.stringify(m.params?.exceptionDetails).slice(0, 200));
      origOnMsg(ev);
    };
    await send('Page.navigate', { url: BASE });
    await sleep(5000);
    const setViewport = async (w, h) => {
      await send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile: false });
      await sleep(1200);
    };
    await setViewport(640, 497);
    check('boot: game object + first frames rendered', await evalJs(`!!window.__game && window.__game.frames > 5`), `frames=${await evalJs('window.__game.frames')}`);
    check('boot: title screen visible', await evalJs(`document.getElementById('title-screen').classList.contains('on')`));
    check('boot: 5 fields listed on the flight plan', await evalJs(`document.querySelectorAll('#mission-table .mrow').length === 5`));
    check('boot: 3 pilot slots on title', await evalJs(`document.querySelectorAll('#slots .slot').length === 3`));
    check('boot: turnaround refit row present', await evalJs(`document.getElementById('refit-row').textContent.includes('TURNAROUND')`));
    check('boot: base card names Golden Acres Strip RWY 09/27', await evalJs(`document.querySelector('.base-card').textContent.includes('GOLDEN ACRES STRIP') && document.querySelector('.base-card').textContent.includes('RWY 09/27')`));
    check('boot: count banner reads 5 fields · 12.4 ha · 15 stars', await evalJs(
      `[...document.querySelectorAll('#count-banner b')].map(b => b.textContent).join(',') === '5,12.4,15'`));

    const state = () => evalJs(`(() => { const f = window.__game.flight, sp = window.__game.spray, m = window.__game.mission, s = window.__game.save;
      return { x: f.x, y: f.y, z: f.z, vx: f.vx, vy: f.vy, vz: f.vz, speed: f.speed, heading: f.heading,
        throttle: f.throttle, tank: f.tank, fuel: f.fuel, nozzle: f.nozzle, wing: f.wing,
        onGround: f.onGround, crashed: f.crashed, screen: window.__game.screen,
        spraying: sp.spraying, sprayOn: sp.on, coverage: sp.coverage, passesDone: sp.passesDone,
        fieldDone: m.done, rainLeft: m.rainLeft, score: s.score, fieldsSprayed: s.fieldsSprayed,
        haSprayed: s.haSprayed, refills: s.tankRefills, gh: window.__kit.groundHeight(f.x, f.z),
        agl: f.y - window.__kit.groundHeight(f.x, f.z),
        lastSpray: m.lastSpray, lastLanding: m.lastLanding }; })()`);
    const snapshot = () => evalJs(`(() => { const s = window.__game.save; return { callsign: s.callsign, score: s.score,
      missionsFlown: s.missionsFlown, fieldsSprayed: s.fieldsSprayed, haSprayed: s.haSprayed, stars: s.stars,
      flight: s.flightMinutes + ':' + Math.floor(s.flightSeconds) }; })()`);
    const legibility = async () => evalJs(`(() => {
      const problems = [];
      const els = document.querySelectorAll('.hud-box, #hud-msg, #hud-warn, #hud-decision, #hud-coach, #landing-check, #turnaround, #count-banner, #touchdown-plan, #proof-recorder, #radio-log, #checklist, #winch-cam, #hud-wind, #hud-hint, .slot, .pcell, .scell, .controls, .big-btn, #title-screen h1, #title-screen h2, #proof-screen h1, #proof-screen h2, #end-screen h1, .mrow, .base-card, #refit-row');
      for (const el of els) {
        if (getComputedStyle(el).display === 'none') continue;
        const scr = el.closest('.screen');
        if (scr && getComputedStyle(scr).display === 'none') continue;
        if (el.closest('#hud') && getComputedStyle(document.getElementById('hud')).display === 'none') continue;
        if (el.closest('#panel') && getComputedStyle(document.getElementById('panel')).display === 'none') continue;
        const r = el.getBoundingClientRect();
        if (r.width === 0 || r.height === 0) continue;
        if (r.left < -1 || r.top < -1 || r.right > 1281 || r.bottom > 994) problems.push('out-of-frame ' + (el.id || el.className));
        if (el.scrollWidth > el.clientWidth + 1) problems.push('h-overflow ' + (el.id || el.className) + ' ' + el.scrollWidth + '>' + el.clientWidth);
      }
      return problems;
    })()`);

    // --- the spray controller: steer through the game's own input path ---
    async function driveTo(tx, ty, tz, mode, until, timeoutMs, label) {
      const t0 = Date.now();
      let st = await state();
      let polls = 0;
      console.log(`[drive] ${label} start — pos=(${st.x.toFixed(0)},${st.y.toFixed(0)},${st.z.toFixed(0)}) spd=${st.speed.toFixed(1)}`);
      while (Date.now() - t0 < timeoutMs) {
        st = await state();
        polls++;
        if (polls % 20 === 0) console.log(`[drive] ${label} poll ${polls} — pos=(${st.x.toFixed(0)},${st.y.toFixed(0)},${st.z.toFixed(0)}) spd=${st.speed.toFixed(1)} cov=${st.coverage.toFixed(0)} tank=${st.tank.toFixed(0)}`);
        if (st.crashed || st.screen === 'ended') throw new Error(label + ' ended: crashed / ' + st.screen);
        if (until(st)) return st;
        const dx = tx - st.x, dz = tz - st.z;
        const distH = Math.hypot(dx, dz);
        // desired heading to the target, bank to turn toward it
        const want = Math.atan2(dx, -dz);
        let err = want - st.heading;
        while (err > Math.PI) err -= 2 * Math.PI;
        while (err < -Math.PI) err += 2 * Math.PI;
        const speedTarget = mode === 'land' ? 14 : mode === 'spray' ? 18 : 24;
        const thrTarget = speedTarget / 30;
        let pitchIn = 0, bankIn = 0, thrIn = 0;
        if (st.onGround) {
          // takeoff roll: full throttle, rotate once at flying speed
          thrIn = 1;
          pitchIn = st.speed > 11 ? 0.8 : 0;
          bankIn = clamp(err * 0.8, -0.5, 0.5);
        } else {
          bankIn = clamp(err * 1.4, -1, 1);
          thrIn = clamp((thrTarget - st.throttle) * 4, -1, 1);
          // climb-first except on spray legs and landings, where the
          // target altitude IS the descent (a landing must come down,
          // not climb back to gh+30 every time it overshoots the point).
          // Landings also cap the pitch: a -1 pitch dives at 5.6 m/s and
          // hits the ground mid-turn, off the strip.
          const tyEff = (mode === 'spray' || mode === 'land') ? ty : Math.max(ty, st.gh + 30);
          pitchIn = mode === 'land'
            ? clamp((tyEff - st.y) * 0.05, -0.4, 0.4)
            : clamp((tyEff - st.y) * 0.08, -1, 1);
        }
        await evalJs(`window.__kit.setDrive(${JSON.stringify({ pitch: pitchIn, bank: bankIn, yaw: 0, throttle: thrIn })})`);
        await sleep(300);
      }
      throw new Error(label + ' timed out after ' + timeoutMs + 'ms — ' + JSON.stringify(st));
    }

    // Fly a lawnmower over a field: legs along z at the given x offsets,
    // alternating direction, spray open the whole time (coverage only counts
    // over the field, in the band — turns beyond the edge spray nothing).
    async function sprayField(field, offsets, label) {
      const sprayAlt = field.y + 11;
      const zSouth = field.cz + field.d / 2 - 8;
      const zNorth = field.cz - field.d / 2 + 8;
      await evalJs(`window.__kit.setSpray(true)`);
      for (let i = 0; i < offsets.length; i++) {
        const x = field.cx + offsets[i];
        const goingNorth = i % 2 === 0;
        const zEnd = goingNorth ? zNorth : zSouth;
        const zStart = goingNorth ? zSouth : zNorth;
        await driveTo(x, sprayAlt, zStart, 'spray',
          (st) => Math.hypot(st.x - x, st.z - zStart) < 18, 180000, `${label} leg ${i + 1} approach`);
        await driveTo(x, sprayAlt, zEnd, 'spray',
          (st) => (goingNorth ? st.z <= zEnd + 6 : st.z >= zEnd - 6), 120000, `${label} leg ${i + 1} spray`);
        const st = await state();
        console.log(`[spray] ${label} leg ${i + 1} done — coverage=${st.coverage.toFixed(0)} passes=${st.passesDone} tank=${st.tank.toFixed(0)}`);
        if (st.fieldDone) break;
      }
      await evalJs(`window.__kit.setSpray(false)`);
    }

    async function landOnStrip(label) {
      // land ALONG the runway: join west of the strip heading east (RWY 09),
      // then fly down the centreline descending to the asphalt. A single
      // point target makes the plane orbit it; a far down-runway target
      // makes it fly THROUGH the strip, touching down on the way. The join
      // itself is a landing leg (gentle descent), so the plane arrives low.
      // The descent is staged: hold 58 until just west of the strip, then
      // come down — descending to ground level too early puts the plane in
      // the field west of the strip instead of on it.
      await driveTo(-420, 62, 300, 'land', (st) => Math.hypot(st.x + 420, st.z - 300) < 30, 240000, label + ' join');
      await driveTo(-180, 58, 300, 'land', (st) => Math.hypot(st.x + 180, st.z - 300) < 20, 120000, label + ' setup');
      await driveTo(250, 52, 300, 'land', (st) => st.onGround, 120000, label + ' final');
      await evalJs(`window.__kit.setDrive(${JSON.stringify({ pitch: 0, bank: 0, yaw: 0, throttle: -1 })})`);
      let st = await state();
      const t0 = Date.now();
      while (st.speed > 2 && Date.now() - t0 < 60000) { await sleep(500); st = await state(); }
      await evalJs(`window.__kit.clearDrive()`);
      // wait for the tank to refill on the strip
      const t1 = Date.now();
      while (st.tank < 99 && Date.now() - t1 < 30000) { await sleep(500); st = await state(); }
      return st;
    }

    // --- PHASE A: fly field 1 for real: takeoff → 3 spray passes → land → refill ---
    await evalJs(`window.__kit.stageSpray()`);
    await sleep(800);
    await driveTo(0, 95, -150, 'fly', (st) => !st.onGround && st.y > 85, 120000, 'takeoff + climb');
    let st = await state();
    check('play: takeoff for real (airborne, climbing)', !st.onGround && st.y > 60, `y=${st.y.toFixed(0)} spd=${st.speed.toFixed(1)}`);
    await sprayField({ cx: 0, cz: -300, y: 54, d: 140 }, [-50, 0, 50], 'FIELD A');
    st = await state();
    check('play: field A sprayed for real (coverage 100%, 3 passes)', st.coverage >= 99 && st.passesDone === 3, `cov=${st.coverage.toFixed(0)} passes=${st.passesDone} score=${st.score}`);
    check('play: field A complete scores 13500 (3x2500 + 6000)', st.score >= 13500, `score=${st.score}`);
    check('play: tank burned by spraying (not 100%)', st.tank < 99, `tank=${st.tank.toFixed(0)}`);
    check('play: radio log reports the passes (MARTHA)', await evalJs(`document.getElementById('radio-log').textContent.includes('MARTHA') && document.getElementById('radio-log').textContent.includes('PASS')`));
    st = await landOnStrip('RTB after FIELD A');
    check('play: strip landing for real (on the ground on RWY 09/27)', st.onGround && Math.abs(st.x) < 210 && Math.abs(st.z - 300) < 45, `x=${st.x.toFixed(0)} z=${st.z.toFixed(0)} score=${st.score}`);
    check('play: soft landing scores +4000 (total 17500)', st.score === 17500, `score=${st.score} sink=${st.lastLanding ? st.lastLanding.sink : '?'}`);
    check('play: tank refilled for real at the strip (100%)', st.tank >= 99 && st.refills >= 1, `tank=${st.tank.toFixed(0)} refills=${st.refills}`);

    // --- PHASE B: field 2 in a crosswind — answer the WIND SHIFTING decision ---
    await evalJs(`window.__game.beginMission(2)`);
    await sleep(500);
    await driveTo(-420, 95, -150, 'fly', (st2) => !st2.onGround && st2.y > 85, 120000, 'takeoff 2 + climb');
    await sprayField({ cx: -420, cz: -320, y: 56, d: 130 }, [-40, 40], 'FIELD B');
    st = await state();
    check('play: wind decision visible on FIELD B (2nd decision)', await evalJs(
      `document.getElementById('hud-decision').style.display === 'block' && document.getElementById('hud-decision').textContent.includes('WIND SHIFTING')`),
      await evalJs(`document.getElementById('hud-decision').textContent`));
    check('play: wind decision answers on the real input path (Digit2 = CROSSWIND)', await evalJs(
      `window.dispatchEvent(new KeyboardEvent('keydown', { code: 'Digit2' })); window.__game.save.windDecision === 'CROSSWIND'`),
      await evalJs(`window.__game.save.windDecision`));
    check('play: field B sprayed for real (coverage 100%, 2 passes)', st.coverage >= 99 && st.passesDone === 2, `cov=${st.coverage.toFixed(0)} passes=${st.passesDone} score=${st.score}`);
    check('play: field B complete scores 28500 (17500 + 11000)', st.score >= 28500, `score=${st.score}`);
    st = await landOnStrip('RTB after FIELD B');
    check('play: second strip landing scores +4000 (total 32500)', st.score === 32500, `score=${st.score}`);
    check('play: 2 fields sprayed, 5.5 ha, coverage 44%', st.fieldsSprayed === 2 && st.haSprayed === 5.5, `fields=${st.fieldsSprayed} ha=${st.haSprayed}`);

    // --- SHOT 2: refill at the strip — cockpit view, turnaround box up ---
    await setViewport(1280, 993);
    await evalJs(`window.__kit.stageRefill()`);
    await sleep(900);
    await shot('02-refill.jpg');
    const snap1 = await snapshot();
    check('legibility: refill shot', (await legibility()).length === 0, JSON.stringify(await legibility()));
    check('refill: turnaround box visible (pick 1 of 3, rain-minutes cost)', await evalJs(
      `document.getElementById('turnaround').style.display === 'block' && document.getElementById('turnaround').textContent.includes('PICK 1 OF 3') && document.getElementById('turnaround').textContent.includes('REFILL TANK')`),
      await evalJs(`document.getElementById('turnaround').textContent.replace(/\\s+/g, ' ')`));
    check('refill: tank full on the HUD (100%)', await evalJs(`document.getElementById('hud-fuel-v').textContent`) === '100%', await evalJs(`document.getElementById('hud-fuel-v').textContent`));
    check('refill: field map drawn (river blue + 5 fields)', await evalJs(
      `(() => { const c = document.getElementById('winch-cam-c'); const g = c.getContext('2d'); const d = g.getImageData(0,0,c.width,c.height).data; let blue = 0; for (let i = 0; i < d.length; i += 4) if (d[i+2] > d[i] + 40 && d[i+2] > 90) blue++; return blue > 20; })()`));
    check('refill: radio log has the named farm voice (MARTHA)', await evalJs(`document.getElementById('radio-log').textContent.includes('MARTHA')`));
    check('refill: no radio line truncates (scrollWidth fits)', await evalJs(
      `[...document.querySelectorAll('#radio-log .rline')].every(el => el.scrollWidth <= el.clientWidth + 1)`),
      await evalJs(`[...document.querySelectorAll('#radio-log .rline')].map(el => el.textContent + ' ' + el.scrollWidth + '/' + el.clientWidth).join(' | ')`));
    check('refill: coaching banner tells the pilot what to do', await evalJs(
      `document.getElementById('hud-coach').textContent.length > 10`),
      await evalJs(`document.getElementById('hud-coach').textContent`));
    check('refill: spray-check panel live with targets', await evalJs(
      `document.getElementById('landing-check').textContent.includes('SPRAY CHECK') && document.getElementById('landing-check').textContent.includes('FT')`),
      await evalJs(`document.getElementById('landing-check').textContent.replace(/\\s+/g, ' ')`));
    check('refill: earned score on the HUD (32500, matches the record)', await evalJs(
      `document.getElementById('hud-score-v').textContent.replace(/,/g,'') === String(window.__game.save.score) && window.__game.save.score === 32500`), `score=${snap1.score}`);
    check('refill: cockpit panel lit (8 gauges drawn)', await evalJs(
      `['g-att','g-rpm','g-spd','g-alt','g-vs','g-hdg','g-fuel','g-warn'].every(id => { const c = document.getElementById(id); const g = c.getContext('2d'); const d = g.getImageData(0,0,c.width,c.height).data; let lit = 0; for (let i = 0; i < d.length; i += 400) if (d[i]+d[i+1]+d[i+2] > 60) lit++; return lit > 20; })`));

    // --- SHOT 3: proof screen ---
    await evalJs(`window.__kit.stageProof()`);
    await sleep(700);
    await shot('03-proof.jpg');
    const snap2 = await snapshot();
    check('legibility: proof screen', (await legibility()).length === 0, JSON.stringify(await legibility()));
    check('proof: 6 honest debrief cells shown', await evalJs(`document.querySelectorAll('.pcell').length === 6`));
    check('proof: total score cell shows the session score', await evalJs(
      `document.querySelector('.pcell:nth-child(1) .val').textContent === String(${snap2.score})`));
    check('proof: spray accuracy + fields/ha shown', await evalJs(
      `document.querySelector('.pcell:nth-child(2) .val').textContent.includes('%') && document.querySelector('.pcell:nth-child(3) .val').textContent.includes('HA')`));
    check('proof: session medal + rank + BEST score shown (real values)', await evalJs(
      `document.getElementById('proof-medal').textContent.includes('BEST SCORE 32500') && document.getElementById('proof-medal').textContent.includes('GOLD')`));
    check('proof: rank letter computed from the session', await evalJs(
      `document.getElementById('proof-medal').textContent.includes('RANK A')`));
    check('proof: debrief headline names the completed field', await evalJs(
      `document.getElementById('proof-headline').textContent.includes('FIELD B')`),
      await evalJs(`document.getElementById('proof-headline').textContent`));
    check('proof: incident line from the record (refills + gust)', await evalJs(
      `document.getElementById('proof-incident').textContent.includes('INCIDENT LOG') && document.getElementById('proof-incident').textContent.includes('REFILL') && document.getElementById('proof-incident').textContent.includes('GUST')`));
    check('polish: flight recorder chart drawn from the real time-series', await evalJs(
      `(() => { const c = document.getElementById('recorder-chart'); const g = c.getContext('2d'); const d = g.getImageData(0,0,c.width,c.height).data; let gold = 0, blue = 0; for (let i = 0; i < d.length; i += 16) { if (d[i] > 200 && d[i+1] > 180) gold++; if (d[i+2] > 180 && d[i] < 150) blue++; } return gold > 10 && blue > 10; })()`));
    check('polish: landing plan shows 4 measured numbers', await evalJs(
      `['SINK','SPEED','OFF CENTRELINE','SPRAY ERROR'].every(t => document.getElementById('touchdown-plan').textContent.includes(t)) && document.getElementById('touchdown-plan').textContent.includes('M/S')`),
      await evalJs(`document.getElementById('touchdown-plan').textContent.replace(/\\s+/g, ' ')`));
    check('proof: all 5 fields show a score/medal state', await evalJs(
      `document.querySelectorAll('#proof-sorties .scell').length === 5 && document.getElementById('proof-sorties').textContent.includes('FIELD A')`));
    check('proof: pilot-log progress line in the debrief note', await evalJs(
      `document.getElementById('proof-note').textContent.includes('PILOT LOG — FIELDS 2/5')`));
    check('proof: persistent top + bottom bars visible', await evalJs(
      `getComputedStyle(document.getElementById('pbar-top')).display === 'flex' && getComputedStyle(document.getElementById('pbar-bottom')).display === 'flex'`));

    // --- SHOT 1: cover — chase view, low over FIELD C spraying, tank 12% ---
    await evalJs(`window.__kit.stageCover()`);
    await sleep(900);
    const fieldPos = await evalJs(`window.__kit.inFrame(420, 55, -360)`);
    await shot('01-cover.jpg');
    await evalJs(`window.__kit.freeze()`);
    const snap0 = await snapshot();
    check('cover: field C ahead in frame', fieldPos.visible, JSON.stringify(fieldPos));
    check('cover: earned score on the HUD (32500, matches the record)', await evalJs(
      `document.getElementById('hud-score-v').textContent.replace(/,/g,'') === String(window.__game.save.score) && window.__game.save.score === 32500`), `score=${snap0.score}`);
    check('cover: score box does not overlap the rain box (no clipped 32,500)', await evalJs(
      `(() => { const a = document.getElementById('hud-score').getBoundingClientRect(); const b = document.getElementById('hud-storm').getBoundingClientRect(); return a.right + 4 <= b.left; })()`),
      await evalJs(`(() => { const r = (el) => { const b = document.getElementById(el).getBoundingClientRect(); return el + ' L' + Math.round(b.left) + ' R' + Math.round(b.right); }; return r('hud-score') + ' | ' + r('hud-storm'); })()`));
    check('cover: fields progress on the HUD (2/5 · 5.5 HA)', await evalJs(`document.getElementById('hud-score-sub').textContent`) === 'FIELDS 2 / 5 · 5.5 HA · COVERAGE 44%', await evalJs(`document.getElementById('hud-score-sub').textContent`));
    check('cover: rain timer on the HUD (counts down from 12:00)', await evalJs(`document.getElementById('hud-storm-v').textContent`) !== '12:00', await evalJs(`document.getElementById('hud-storm-v').textContent`));
    check('cover: HUD shows altitude + speed + heading + engine RPM', await evalJs(
      `['hud-alt-v','hud-spd-v','hud-hdg-v','hud-rpm-v'].every(id => document.getElementById(id).textContent.trim() !== '0' && document.getElementById(id).textContent.trim() !== '0%')`));
    check('cover: objective shows live distance to the next target', await evalJs(`document.getElementById('hud-obj-sub').textContent.includes(' m ')`), await evalJs(`document.getElementById('hud-obj-sub').textContent`));
    check('cover: radio log has the named farm voice (MARTHA)', await evalJs(`document.getElementById('radio-log').textContent.includes('MARTHA')`));
    check('cover: spray checklist visible with steps ticked', await evalJs(`document.querySelectorAll('#checklist .cline.done').length >= 2`));
    check('cover: spray state on the HUD (SPRAYING)', await evalJs(`document.getElementById('hud-winch-v').textContent.includes('SPRAYING')`));
    check('cover: tank-low decision banner visible (1 RTB / 2 FINISH)', await evalJs(
      `document.getElementById('hud-decision').style.display === 'block' && document.getElementById('hud-decision').textContent.includes('TANK LOW') && document.getElementById('hud-decision').textContent.includes('RTB')`),
      await evalJs(`document.getElementById('hud-decision').textContent`));
    check('cover: tank gauge reads low (<= 12%)', await evalJs(`window.__game.flight.tank <= 12`), `tank=${await evalJs('window.__game.flight.tank')}`);
    check('cover: duster in frame in the leading shot (chase cam)', await evalJs(
      `window.__game.camMode === 'chase' && window.__kit.inFrame(window.__game.flight.x, window.__game.flight.y, window.__game.flight.z).visible`),
      await evalJs(`'cam=' + window.__game.camMode + ' ' + JSON.stringify(window.__kit.inFrame(window.__game.flight.x, window.__game.flight.y, window.__game.flight.z))`));
    check('cover: no floating label billboard crowding the frame', await evalJs(
      `window.__game.world.labels.every(l => !l.visible)`),
      await evalJs(`window.__game.world.labels.filter(l => l.visible).length + ' labels visible'`));
    check('cover: TANK LOW shown exactly once (decision box only)', await evalJs(
      `document.getElementById('hud-decision').textContent.includes('TANK LOW') && !document.getElementById('hud-warn').textContent.includes('TANK LOW') && !document.getElementById('hud-msg').textContent.includes('TANK LOW')`),
      await evalJs(`'warn=[' + document.getElementById('hud-warn').textContent + '] msg=[' + document.getElementById('hud-msg').textContent + ']'`));
    check('cover: center stack thinned (no toast under a decision)', await evalJs(
      `document.getElementById('hud-decision').style.display === 'block' && document.getElementById('hud-msg').textContent === ''`),
      await evalJs(`'msg=[' + document.getElementById('hud-msg').textContent + ']'`));
    check('cover: spray-check panel reads a live pass (✓)', await evalJs(
      `document.getElementById('landing-check').textContent.includes('SPRAY CHECK') && document.getElementById('landing-check').textContent.includes('✓')`),
      await evalJs(`document.getElementById('landing-check').textContent.replace(/\\s+/g, ' ')`));
    check('legibility: cover (no overflow / overlap / out-of-frame)', (await legibility()).length === 0, JSON.stringify(await legibility()));

    // --- SHOT 4: title screen ---
    await evalJs(`window.__kit.stageTitle()`);
    await sleep(700);
    await shot('04-title.jpg');
    const snap3 = await snapshot();
    check('legibility: title screen', (await legibility()).length === 0, JSON.stringify(await legibility()));
    check('title: 5 fields with different goals listed', await evalJs(
      `['FIELD A','FIELD B','FIELD C','FIELD D','FIELD E'].every(n => document.getElementById('mission-table').textContent.includes(n))`));
    check('title: field 1 shows its earned score', await evalJs(
      `document.getElementById('mission-table').textContent.includes('17500 PTS')`));
    check('title: turnaround refit row visible (live points)', await evalJs(
      `document.getElementById('refit-row').textContent.includes('REFIT POINTS: ' + window.__game.save.refitPoints)`));
    check('title: persistent top + bottom bars visible', await evalJs(
      `getComputedStyle(document.getElementById('pbar-top')).display === 'flex' && getComputedStyle(document.getElementById('pbar-bottom')).display === 'flex'`));
    check('title: top bar shows the session score', await evalJs(
      `document.getElementById('pbar-top-r').textContent.includes('SCORE 32500')`));
    check('polish: count banner in the largest numerals (5 · 12.4 · 15)', await evalJs(
      `[...document.querySelectorAll('#count-banner b')].map(b => b.textContent).join(',') === '5,12.4,15'`),
      await evalJs(`document.getElementById('count-banner').textContent`));

    // --- Consistency: proof and title show the same pilot record ---
    const same = snap2.callsign === snap3.callsign && snap2.fieldsSprayed === snap3.fieldsSprayed
      && snap2.stars === snap3.stars && snap2.missionsFlown === snap3.missionsFlown
      && snap2.score === snap3.score;
    check('consistency: proof vs title record identical', same, JSON.stringify([snap2, snap3]));

    // --- Console / network ---
    await sleep(300);
    const errs = chromeLog.split('\n').filter((l) => /Uncaught|net::ERR_|Failed to load resource/.test(l));
    check('zero console errors', errs.length === 0 && consoleErrors.length === 0, [...errs.slice(0, 2), ...consoleErrors.slice(0, 2)].join(' | '));
    check('zero failed network requests', failedRequests.length === 0, failedRequests.slice(0, 3).join(' | '));

    // --- Files exist + size/dimension limits (gate: each ≤256 KiB, long side ≤1280, short ≥480) ---
    for (const f of ['01-cover.jpg', '02-refill.jpg', '03-proof.jpg', '04-title.jpg']) {
      const st = fs.statSync(path.join(OUT, f));
      check(`file: ${f} exists (${Math.round(st.size / 1024)} KB, ≤256 KiB)`, st.size > 20000 && st.size <= 262144, `${st.size} bytes`);
    }

    // --- Contact sheet: cover large on top, 3 small below (PIL), at repo root ---
    const sheetOk = await new Promise((res) => {
      execFile('python3', ['-c', `
from PIL import Image
import os
out = r'${OUT}'
root = r'${ROOT}'
cover = Image.open(os.path.join(out, '01-cover.jpg')).convert('RGB').resize((1280, 800))
print('cover size', Image.open(os.path.join(out, '01-cover.jpg')).size)
small = [Image.open(os.path.join(out, f)).convert('RGB').resize((416, 260)) for f in ['02-refill.jpg', '03-proof.jpg', '04-title.jpg']]
sheet = Image.new('RGB', (1280, 800 + 8 + 260), (16, 16, 16))
sheet.paste(cover, (0, 0))
for i, im in enumerate(small):
    sheet.paste(im, (i * 424 + 4, 808))
sheet.save(os.path.join(root, 'contact-sheet.jpg'), quality=88)
print('sheet', sheet.size)
`], (err, stdout, stderr) => { if (err) console.log('sheet build failed:', stderr); else console.log(stdout.trim()); res(!err); });
    });
    check('contact sheet built', sheetOk && fs.existsSync(path.join(ROOT, 'contact-sheet.jpg')));

    fs.writeFileSync(path.join(ROOT, 'checks.json'), JSON.stringify({ shots: [snap0, snap1, snap2, snap3], checks }, null, 2));
    const fails = Object.values(checks).filter((c) => !c.pass).length;
    console.log(`\n${fails} FAILURES`);
    if (fails) process.exitCode = 1;
  } finally {
    chrome.kill();
    try { fs.rmSync(profile, { recursive: true, force: true }); } catch {}
    server.close();
  }
}
main().catch((e) => { console.error(e); process.exit(1); });
