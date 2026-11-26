// flight-model.js — fixed-wing crop-duster physics: throttle sets speed,
// bank turns, pitch sets climb/sink, wind drifts the airframe. Arcade-stable:
// the stick commands a target velocity and the airframe damps toward it, so
// the capture controller (and a keyboard pilot) can hold a spray line at
// 30 ft without fighting the model. Pure numbers — no three.js here.

import { groundHeight, STRIP } from './terrain.js';

export const LIMITS = {
  maxSpeed: 30,        // m/s at full throttle (~58 kt)
  minFlySpeed: 11,     // m/s — below this the wing stops flying
  maxClimb: 6,         // m/s
  maxSink: 8,          // m/s
  fuelBurnBase: 0.05,  // % per second cruising
  fuelBurnFull: 0.14,  // % per second at full throttle
  softSink: 3.0,       // m/s — a soft strip landing
  hardSink: 6.0,       // m/s — hard, damages the wing
};

export function freshState() {
  return {
    x: 0, y: 56, z: 300,
    heading: 0,        // radians, 0 = due north (-z), grows clockwise
    pitch: 0,          // radians, visual (+ = nose up)
    bank: 0,           // radians, visual (+ = right wing down)
    vx: 0, vy: 0, vz: 0,
    speed: 0,          // horizontal speed, m/s
    vs: 0,             // vertical speed m/s (for the landing verdict)
    throttle: 0,       // 0..1 — W/S
    rpm: 0,            // % — the gauge the pilot watches
    fuel: 100,         // %
    tank: 100,         // % — the spray tank (the resource)
    nozzle: 0,         // % clogged — grows while spraying, slows coverage
    wing: 100,         // % — wing health; clips and hard landings damage it
    onGround: false,
    landed: false,
    crashed: false,
    touchSink: 0,      // m/s sink at the moment of ground contact (the landing verdict)
    airborneOnce: false, // true once the plane has lifted off this sortie
    gust: 0,           // current crosswind, m/s (from the west)
    windKt: 0,
  };
}

// input: { pitch: -1..1 (ArrowUp = -1 nose down), bank: -1..1,
//          yaw: -1..1 (small rudder), throttle: -1..1 (W up / S down),
//          dt, gust: m/s (crosswind from the west, +x drift) }
export function step(s, input, dt, gust = 0) {
  if (s.crashed) return s;
  if (s.onGround) {
    // taxi / takeoff roll: throttle builds speed on the ground
    s.throttle = clamp(s.throttle + input.throttle * dt * 0.5, 0, 1);
    s.rpm = 20 + s.throttle * 80;
    const burn = LIMITS.fuelBurnBase + (LIMITS.fuelBurnFull - LIMITS.fuelBurnBase) * s.throttle;
    s.fuel = Math.max(0, s.fuel - burn * dt);
    s.speed += (s.throttle * LIMITS.maxSpeed - s.speed) * Math.min(1, 1.2 * dt);
    s.heading += input.bank * 0.25 * dt; // steer on the ground
    const fwdX = Math.sin(s.heading), fwdZ = -Math.cos(s.heading);
    s.x += fwdX * s.speed * dt;
    s.z += fwdZ * s.speed * dt;
    s.vx = fwdX * s.speed; s.vz = fwdZ * s.speed; s.vy = 0; s.vs = 0;
    // rotate: at flying speed with the nose up, she lifts off
    if (s.speed >= LIMITS.minFlySpeed && input.pitch > 0.1) {
      s.onGround = false; s.airborneOnce = true;
      s.y = groundHeight(s.x, s.z) + 2.5; s.vy = 1.5;
    }
    const gy = groundHeight(s.x, s.z);
    s.y = gy + 2.0;
    s.x = clamp(s.x, -1500, 1500);
    s.z = clamp(s.z, -1400, 900);
    s.gust = gust;
    return s;
  }

  s.throttle = clamp(s.throttle + input.throttle * dt * 0.5, 0, 1);
  s.rpm = 20 + s.throttle * 80;
  const burn = LIMITS.fuelBurnBase + (LIMITS.fuelBurnFull - LIMITS.fuelBurnBase) * s.throttle;
  s.fuel = Math.max(0, s.fuel - burn * dt);
  if (s.fuel <= 0) s.throttle = Math.min(s.throttle, 0.35); // flameout: glide down

  // attitude follows the stick, smoothly
  s.pitch += (input.pitch * 0.22 - s.pitch) * Math.min(1, 4 * dt);
  s.bank += (input.bank * 0.5 - s.bank) * Math.min(1, 4 * dt);
  // bank turns the nose; rudder trims it
  const wingFactor = s.wing / 100; // a damaged wing turns slower
  s.heading += (s.bank * 0.9 * wingFactor + input.yaw * 0.3) * dt;

  // speed chases the throttle; a damaged wing costs top speed
  const targetSpeed = s.throttle * LIMITS.maxSpeed * (0.75 + 0.25 * wingFactor);
  s.speed += (targetSpeed - s.speed) * Math.min(1, 1.1 * dt);
  // vertical: nose up climbs, nose down descends; below flying speed she sinks.
  // Throttle has a deadband (0.45–0.55): level flight holds altitude there —
  // without it the plane sinks 0.24 m/s at landing throttle and settles onto
  // the ground before the strip. Above 0.55 she climbs, below 0.45 she sinks.
  const thrLift = s.throttle > 0.55 ? (s.throttle - 0.55) * 3 : s.throttle < 0.45 ? (s.throttle - 0.45) * 6 : 0;
  let targetVy = input.pitch * LIMITS.maxClimb * 0.9 + thrLift;
  if (s.speed < LIMITS.minFlySpeed) targetVy -= (LIMITS.minFlySpeed - s.speed) * 0.8;
  targetVy = clamp(targetVy, -LIMITS.maxSink, LIMITS.maxClimb);
  s.vy += (targetVy - s.vy) * Math.min(1, 2.0 * dt);
  s.vs = s.vy;
  s.y += s.vy * dt;

  // horizontal: heading * speed, plus the crosswind drift
  const fwdX = Math.sin(s.heading), fwdZ = -Math.cos(s.heading);
  s.vx = fwdX * s.speed + gust;
  s.vz = fwdZ * s.speed;
  s.x += s.vx * dt;
  s.z += s.vz * dt;
  s.gust = gust;

  s.x = clamp(s.x, -1500, 1500);
  s.z = clamp(s.z, -1400, 900);
  if (s.y > 420) { s.y = 420; s.vy = Math.min(s.vy, 0); }

  const gy = groundHeight(s.x, s.z);
  if (s.y <= gy + 2.0) {
    s.touchSink = Math.max(0, -s.vy); // capture the sink BEFORE zeroing it
    s.y = gy + 2.0;
    s.onGround = true;
    s.vy = 0; s.vs = 0;
  }
  return s;
}

export function overStrip(x, z) {
  return Math.abs(x - STRIP.x) <= STRIP.len / 2 && Math.abs(z - STRIP.z) <= STRIP.wid / 2 + 12;
}

// Touchdown verdict on the strip. Returns 'soft' | 'hard' | 'crash'.
export function touchdown(s) {
  const sink = s.touchSink ?? -s.vs;
  s.onGround = true;
  if (!overStrip(s.x, s.z)) return 'rough'; // a field landing, not the strip
  if (sink <= LIMITS.softSink && s.speed <= 15) return 'soft';
  if (sink <= LIMITS.hardSink && s.speed <= 20) return 'hard';
  return 'crash';
}

export function applyLanding(s, verdict) {
  if (verdict === 'soft') { s.landed = true; return 0; }
  if (verdict === 'hard') { s.wing = Math.max(0, s.wing - 18); s.landed = true; return 18; }
  if (verdict === 'rough') { s.landed = true; return 0; } // field stop: bumpy but survivable
  s.wing = 0; s.crashed = true; return 100;
}

function clamp(v, lo, hi) { return v < lo ? lo : v > hi ? hi : v; }
