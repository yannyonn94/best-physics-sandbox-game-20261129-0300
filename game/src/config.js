// Salvage Yard — configuration: the numbers that define the yard.
// Concept: "SALVAGE YARD — build it, break it, sell the scrap."
// 8 materials, 5 powered parts, 12 salvage contracts, 1 daily contract,
// combo multiplier up to x8, 5 yard ranks, 3 zones (yard, ramp, crusher).
// The twist that makes it: you get PAID for destroying what you built.

// ---- the world ----

export const WORLD = {
  width: 1280,
  height: 800,
  groundY: 740,
  gravity: 0.55,
  airDrag: 0.999,
  maxParticles: 400,
};

// The three zones of the yard, left to right. A rig is born in the yard,
// rolls down the ramp, and dies in the crusher — that left-to-right journey
// is the whole game loop, drawn on the ground itself.
export const ZONES = {
  yard: { x0: 30, x1: 760, label: 'BUILD YARD' },
  ramp: { x0: 760, x1: 1000, label: 'LAUNCH RAMP' },
  crusher: { x0: 1000, x1: 1250, label: 'CRUSHER' },
};

// Which zone an x coordinate stands in (null outside the marked zones).
export function zoneAt(x) {
  for (const key of Object.keys(ZONES)) {
    const z = ZONES[key];
    if (x >= z.x0 && x < z.x1) return key;
  }
  return null;
}

// ---- the crane ----

// The wrecking-ball crane: fixed anchor high over the yard, rope 430 long,
// so the ball hangs at y = 560 and its swing passes straight through
// anything built in the middle of the yard (tower zone x 520-590).
export const CRANE = {
  anchorX: 430,
  anchorY: 130,
  ropeLength: 430,
  ballRadius: 30,
  ballMass: 14,
};

// The crusher's bite: the box a part must be inside to be ground up.
// The drums sit at x 1090 and 1180; the box spans them with room to fall in.
export const CRUSHER_BOX = { x0: 1030, x1: 1240, drop: 260 };

// ---- materials ----

// Material table: every part the player can place.
// scrap = dollars earned when the part is destroyed; hp = hits it survives;
// breakStrain = how far a stick may stretch before it snaps (fraction of
// rest length). Glass pays the most and shatters at a touch; steel is the
// backbone; rope only ever pulls, never pushes.
export const MATERIALS = {
  wood:   { name: 'Wood plank',    color: '#b07a3f', edge: '#7d5426', scrap: 12, hp: 30, breakStrain: 0.22, density: 1.0, cost: 0 },
  steel:  { name: 'Steel beam',    color: '#7d8a96', edge: '#4c5a66', scrap: 25, hp: 90, breakStrain: 0.10, density: 2.2, cost: 0 },
  rope:   { name: 'Rope',          color: '#d9c07a', edge: '#a68f4e', scrap: 4,  hp: 12, breakStrain: 0.45, density: 0.3, cost: 0 },
  glass:  { name: 'Glass pane',    color: '#9fd8e8', edge: '#5aa7bd', scrap: 40, hp: 8,  breakStrain: 0.06, density: 0.8, cost: 0 },
  wheel:  { name: 'Wheel',         color: '#2b2b2b', edge: '#111111', scrap: 30, hp: 60, breakStrain: 0.15, density: 1.6, cost: 0 },
  crate:  { name: 'Crate',         color: '#c98f2e', edge: '#8a5f14', scrap: 15, hp: 35, breakStrain: 0.20, density: 1.1, cost: 0 },
  barrel: { name: 'Powder barrel', color: '#3f7d4e', edge: '#265231', scrap: 35, hp: 15, breakStrain: 0.12, density: 1.3, cost: 0 },
  balloon:{ name: 'Balloon',       color: '#e5484d', edge: '#a92c31', scrap: 20, hp: 10, breakStrain: 0.30, density: 0.2, cost: 0 },
  rocket: { name: 'Rocket',        color: '#e8e4da', edge: '#8a8578', scrap: 50, hp: 25, breakStrain: 0.12, density: 1.4, cost: 0 },
  spring: { name: 'Spring',        color: '#ffc53d', edge: '#b8891a', scrap: 18, hp: 40, breakStrain: 0.60, density: 0.6, cost: 0 },
  anvil:  { name: 'Anvil',         color: '#3a3f4a', edge: '#14161c', scrap: 60, hp: 120, breakStrain: 0.05, density: 6.0, cost: 0 },
  skyballoon: { name: 'Sky balloon', color: '#ff9ecf', edge: '#c25a8e', scrap: 30, hp: 6, breakStrain: 0.30, density: 0.15, cost: 0 },
  glider: { name: 'Glider',        color: '#7fd4c1', edge: '#3d8a78', scrap: 45, hp: 20, breakStrain: 0.12, density: 0.9, cost: 0 },
};

// The 11 buildable materials, in toolbar order.
export const MATERIAL_KINDS = ['wood', 'steel', 'glass', 'rope', 'spring', 'wheel', 'crate', 'barrel', 'anvil', 'skyballoon', 'glider'];

// Powered parts: the 7 parts that move a rig on their own — wheels drive,
// balloons lift, rockets thrust, gliders fly sideways, springs bounce,
// barrels explode, sky balloons lift twice as hard.
export const POWERED_PARTS = ['wheel', 'balloon', 'rocket', 'spring', 'barrel', 'skyballoon', 'glider'];

export function isPowered(kind) {
  return POWERED_PARTS.includes(kind);
}

// ---- combo + ranks ----

// Breaks inside a 3-second window chain: each one raises the multiplier by
// 1, up to x8. A quiet yard resets to x1.
export const COMBO = {
  windowMs: 3000,
  maxMultiplier: 8,
  perBreak: 1,
};

// 5 yard ranks, by lifetime scrap earned.
export const RANKS = [
  { at: 0,     name: 'Rookie' },
  { at: 1000,  name: 'Tinkerer' },
  { at: 3000,  name: 'Welder' },
  { at: 7000,  name: 'Demolitionist' },
  { at: 15000, name: 'Scrap King' },
];

// ---- contracts ----

// The 18 salvage contracts. Each has an id, a short name, a plain-English
// goal, a target number and a bonus payout. Progress is checked live in
// contracts.js against the run state.
export const CONTRACTS = [
  { id: 'first-scrap',   name: 'First Scrap',     goal: 'Earn 100 scrap in total',                 target: 100,  bonus: 50 },
  { id: 'chain-reaction', name: 'Chain Reaction',  goal: 'Reach combo x4',                          target: 4,    bonus: 120 },
  { id: 'heavy-haul',    name: 'Heavy Haul',      goal: 'Send a rig over 150kg into the crusher',  target: 150,  bonus: 150 },
  { id: 'balloonist',    name: 'Balloonist',      goal: 'Float a balloon rig above the crane',     target: 1,    bonus: 150 },
  { id: 'rocket-science', name: 'Rocket Science',  goal: 'Fly a rocket rig 500px sideways',         target: 500,  bonus: 180 },
  { id: 'six-wheels',    name: 'Six Wheels',      goal: 'Launch a rig with 6 or more wheels',      target: 6,    bonus: 200 },
  { id: 'barrel-bomb',   name: 'Barrel Bomb',     goal: 'Explode 3 barrels in one chain',          target: 3,    bonus: 220 },
  { id: 'glass-house',   name: 'Glass House',     goal: 'Scrap 200 from glass in one run',         target: 200,  bonus: 200 },
  { id: 'tower-of-scrap',name: 'Tower of Scrap',  goal: 'Stack parts 10 high, then topple it',     target: 10,   bonus: 180 },
  { id: 'wrecking-crew', name: 'Wrecking Crew',   goal: 'Wrecking ball breaks 8 parts, one swing', target: 8,    bonus: 250 },
  { id: 'steel-giant',   name: 'Steel Giant',     goal: 'Build with 20 or more steel beams',       target: 20,   bonus: 200 },
  { id: 'scrap-king',    name: 'Scrap King',      goal: 'Earn 5,000 scrap in total',                target: 5000, bonus: 500 },
  { id: 'break-century', name: 'Century Breaker', goal: 'Break 100 parts in total',                 target: 100,  bonus: 250 },
  { id: 'combo-max',     name: 'Full Combo',      goal: 'Reach combo x8',                            target: 8,    bonus: 300 },
  { id: 'fifty-parts',   name: 'Fifty Parts',     goal: 'Build a yard holding 50 parts at once',     target: 50,   bonus: 200 },
  { id: 'mega-haul',     name: 'Mega Haul',       goal: 'Send a rig over 500kg into the crusher',    target: 500,  bonus: 300 },
  { id: 'glass-mountain', name: 'Glass Mountain', goal: 'Scrap 500 from glass in one run',           target: 500,  bonus: 300 },
  { id: 'rocket-far',    name: 'Long Haul Rocket', goal: 'Fly a rocket rig 1200px sideways',         target: 1200, bonus: 300 },
];

// Daily contract: one of four, picked from the calendar date so every day
// differs. Same four, rotating — the yard never repeats a day.
export const DAILY_CONTRACTS = [
  { id: 'daily-smash',  name: 'Daily: Smash 30',   goal: 'Break 30 parts today',   target: 30,   bonus: 300 },
  { id: 'daily-rich',   name: 'Daily: Rich Haul',  goal: 'Earn 800 scrap today',   target: 800,  bonus: 300 },
  { id: 'daily-chain',  name: 'Daily: Hot Chain',  goal: 'Reach combo x6 today',   target: 6,    bonus: 350 },
  { id: 'daily-air',    name: 'Daily: Air Mail',   goal: 'Fly a rig over the crusher', target: 1, bonus: 350 },
];

export function dailyContractFor(date) {
  const day = Math.floor(date.getTime() / 86400000);
  const idx = ((day % DAILY_CONTRACTS.length) + DAILY_CONTRACTS.length) % DAILY_CONTRACTS.length;
  return DAILY_CONTRACTS[idx];
}

// ---- palette ----

// Flat, high-contrast yard palette: warm sky, dark steel panels, one
// orange accent. No gradients, no glass — the design gate's bans, baked in.
export const COLORS = {
  sky: '#f7e8c9',
  ground: '#8a6b45',
  groundTop: '#a8875e',
  yardLine: '#5d4526',
  panel: '#1f2a33',
  panelEdge: '#0f171d',
  panelText: '#f5f1e6',
  panelMuted: '#b9c4c9',
  accent: '#ff7a1a',
  accent2: '#ffc53d',
  danger: '#e5484d',
  ok: '#4caf6d',
};
