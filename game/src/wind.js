// wind.js — the crosswind over Willow Creek Valley. Wind from the west
// (270°) pushes the spray east and drifts the airframe sideways; gusts rise
// and fall on two slow sinusoids, stronger over FIELD B (the corn field)
// and as the rain front closes in. One source of truth for the HUD wind
// gauge, the spray drift and the flight-model drift.

export function windAt(t, fieldId = 0, rainLeft = 720) {
  // base crosswind 6 kt from the west, gusting; FIELD B adds a 4 kt shear;
  // the last 3 minutes before the rain the gusts double.
  const base = 3.0 + Math.sin(t * 0.11) * 1.2 + Math.sin(t * 0.31) * 0.8;
  const shear = fieldId === 2 ? 2.0 : 0;
  const rainRush = rainLeft < 180 ? (180 - rainLeft) / 180 * 3.0 : 0;
  const gust = base + shear + rainRush; // m/s, +x drift (from the west)
  return { gust, kt: Math.round(gust * 1.944), dir: 270 };
}

// Spray drift: the spray cloud is pushed east by the wind, so a pass flown
// straight over the field centre lands east of it — the pilot crabs right
// (into the wind) to keep the spray on the crop. Returns metres of drift
// over the fall time of the spray (~2 s from boom to crop).
export function sprayDriftM(gust) {
  return gust * 2.0;
}
