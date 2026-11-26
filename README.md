# CROP DUSTER — Spray the Fields of Willow Creek Valley Before the Rain

A 3D three.js radial-engine crop duster over patchwork farmland at golden
hour. The loop is the spray run: take off from Golden Acres Strip
(RWY 09/27) → fly low over a field → open the spray at 30 ft → cover it
pass by pass (the tank empties, the nozzle clogs, the crosswind pushes the
spray off the crop) → return to the strip to refill → complete the field →
move to the next field, all before the rain front arrives. Three cameras
(chase / cockpit / spray-cam looking straight down at the field), and the
cockpit view shows a lit instrument panel — engine RPM, airspeed, altitude,
vertical speed, heading, spray tank, spray pressure — plus a field-map
chart that draws the five fields, the river, the road, the farm, the
village, the strip and the duster dot.

## The campaign — 5 fields, different goals

1. **Field A · Wheat** — 3 passes, 3.2 ha, calm wind.
2. **Field B · Corn** — 2 passes, 2.3 ha, crosswind (spray drifts east).
3. **Field C · Orchard** — 2 passes, 1.9 ha, precision, trees + power lines.
4. **Field D · River** — 2 passes, 2.8 ha, low over Willow Creek.
5. **Field E · Hillside** — 2 passes, 2.2 ha, climb for it.

5 fields, 12.4 ha, 15 stars (3 per field). A field is scored on real
measures: spray accuracy (share of spray inside the 4–30 m band), passes,
tank left, nozzle clog. +2500 per pass, +6000 per field complete, +4000
soft strip landing (+2000 hard). Medals per field: GOLD ≥13500 (A) /
≥11000 (B–E), SILVER ≥60% of that, BRONZE >0.

## The economy — decisions, not just flying

- **Spray tank** drains while spraying; **fuel** burns in flight; the
  **nozzle** clogs while spraying (a clogged nozzle costs coverage);
  the **wing** takes damage on power-line clips and hard landings.
- **TANK LOW decision** — at 12% tank: 1 RTB to refill · 2 finish the field.
- **WIND SHIFTING decision** — over the corn in a crosswind: 1 abort the
  pass · 2 fly the crosswind.
- **TURNAROUND — pick 1 of 3** on the strip: refill tank (−1 rain-min) /
  clear clogged nozzle (−2) / refit, bigger tank (−3). The same three
  choices sit on the title screen as refit points, earned per field.
- **Rain clock** — 12:00 per field; the rain front ends the spraying.
- **Flight recorder** — altitude + speed over the flight, drawn from the
  recorded time-series, on the proof screen, with a landing plan (sink,
  speed, off-centreline, spray error) and an incident log of real events
  (power-line clips with the wing % they cost, refills, gusts, landings).

## The world — a place, not a course

GOLDEN ACRES FARM (red barn, silver silo, farmhouse with lit windows),
WILLOW CREEK (the river), WILLOW CREEK VILLAGE (a dozen lit houses + a
church), the OLD WINDMILL (turning sails), GOLDEN ACRES STRIP RWY 09/27
(centreline, edge lights, hangar, windsock), power lines, orchard rows,
and the RAIN FRONT wall in the north. The radio voice is MARTHA · FARM
RADIO ("Wind's picking up from the west, Seven — finish the north field
first.") and the log reports only real events.

## The verified flight (capture.mjs flies it for real)

Takeoff → 3 spray passes over FIELD A (+13500) → soft strip landing
(+4000) → tank refilled at the strip → FIELD B in a crosswind, WIND
SHIFTING answered CROSSWIND → 2 passes (+11000) → second soft landing
(+4000) → 2/5 fields, 5.5 ha, coverage 44%, score 32500, GOLD medal,
rank A. All four shots show that one record: (1) cover — cockpit over
FIELD C spraying, tank 12%, TANK LOW decision up, rain 09:30; (2) refill
at the strip, turnaround box up; (3) proof — flight recorder + landing
plan + incident log; (4) title — flight-plan briefing board, 5 fields ·
12.4 ha · 15 stars.

## Play

Open `game/index.html` in desktop Chrome (no network, no build step) or
`node serve.ts` and open http://localhost:8080. W/S throttle, arrows fly,
A/D rudder, SPACE spray on/off, C camera, 1–5 field, M pilot log, P pause,
R restart. `node capture.mjs` re-flies the verified run and rebuilds the
4 screenshots, the contact sheet and checks.json.
