// Salvage Yard — simulation.js: the yard itself. Ground, launch ramp,
// crusher drums, the wrecking-ball crane, and the run loop: launch, quake,
// grind, score. The player builds in the yard; the yard breaks the build.
//
// The yard is built in four small steps — floor, kicker, drums, crane —
// each with its own function, so the layout reads like a map of the yard.

import { WORLD, MATERIALS, CRANE, CRUSHER_BOX } from './config.js';
import {
  addParticle, addStick, addStatic, stepWorld, damageParticle,
  applyExplosion, worldMass,
} from './physics.js';

// ---- yard construction ----

function buildFloor(world) {
  // Ground: one long static floor, plus walls left and right to keep rigs in.
  // Each static names its solid side, so a part can never be pushed through.
  addStatic(world, -50, WORLD.groundY, WORLD.width + 50, WORLD.groundY, { label: 'ground', nx: 0, ny: -1 });
  addStatic(world, 20, 0, 20, WORLD.groundY, { label: 'left wall', nx: 1, ny: 0 });
  addStatic(world, WORLD.width - 15, 0, WORLD.width - 15, WORLD.groundY, { label: 'right wall', nx: -1, ny: 0 });
  // Ceiling: balloons and rockets bob along it instead of flying off the top.
  addStatic(world, 20, 8, WORLD.width - 15, 8, { label: 'ceiling', nx: 0, ny: 1 });
}

function buildKicker(world) {
  // Launch kicker: a wedge that throws a rolling rig airborne into the
  // crusher. Its solid side faces up-left, the side a rig lands on.
  addStatic(world, 940, WORLD.groundY, 1000, WORLD.groundY - 42, { label: 'kicker ramp', nx: -0.577, ny: -0.824 });
}

function buildCrusherDrums(world) {
  // Crusher drums: two heavy toothed drums sitting on the ground that chew
  // anything that rolls between them. Fixed, structural, indestructible.
  const drumL = addParticle(world, {
    x: 1090, y: WORLD.groundY - 50, r: 42, mass: 9999, fixed: true,
    kind: 'drum', mat: 'steel', health: 99999, label: 'crusher drum',
  });
  const drumR = addParticle(world, {
    x: 1180, y: WORLD.groundY - 50, r: 42, mass: 9999, fixed: true,
    kind: 'drum', mat: 'steel', health: 99999, label: 'crusher drum',
  });
  drumL.structural = true;
  drumR.structural = true;
  return { drumL, drumR };
}

function buildCrane(world) {
  // Wrecking-ball crane: a fixed anchor high over the yard, a rope, a ball.
  // The rope is 430 long, so the ball hangs at y = 560 and its swing passes
  // straight through anything built in the middle of the yard. The rope's
  // break strain is 0.9 — it stretches, it never snaps from a swing.
  const anchor = addParticle(world, {
    x: CRANE.anchorX, y: CRANE.anchorY, r: 8, mass: 9999, fixed: true,
    kind: 'anchor', mat: 'steel', health: 99999, label: 'crane',
  });
  anchor.structural = true;
  const ball = addParticle(world, {
    x: CRANE.anchorX, y: CRANE.anchorY + CRANE.ropeLength, r: CRANE.ballRadius,
    mass: CRANE.ballMass, kind: 'ball', mat: 'steel',
    health: 99999, label: 'wrecking ball',
  });
  ball.structural = true;
  const rope = addStick(world, anchor, ball, {
    stiff: 1, breakStrain: 0.9, mat: 'rope', kind: 'rope', thickness: 4,
  });
  rope.structural = true;
  return { anchor, ball, rope };
}

export function buildYard(world) {
  buildFloor(world);
  buildKicker(world);
  const { drumL, drumR } = buildCrusherDrums(world);
  const { anchor, ball, rope } = buildCrane(world);
  return { drumL, drumR, anchor, ball, rope };
}

// ---- the wrecking ball ----

// Swing the wrecking ball: pull it sideways and let go. The pull is short
// enough that the rope never snaps from the yank alone.
export function swingWreckingBall(ball, strength = 1) {
  ball.x -= 180 * strength;
  ball.y -= 30;
  ball.ox = ball.x;
  ball.oy = ball.y;
}

// ---- the crusher ----

// The crusher grinds: any player particle caught between the drums takes
// steady damage and pays scrap while it is chewed. The drums drag parts
// down and inward, so nothing parked in the crusher ever climbs back out.
export function grindCrusher(world, state, onGrind) {
  const { x0, x1, drop } = CRUSHER_BOX;
  const yTop = WORLD.groundY - drop;
  for (const p of [...world.particles]) {
    if (p.dead || p.fixed || p.structural) continue;
    if (p.x > x0 && p.x < x1 && p.y > yTop) {
      p.x += (1135 - p.x) * 0.01;
      p.y += 1.2;
      damageParticle(world, p, 1.6, 'crusher');
      if (onGrind) onGrind(p);
    }
  }
}

// A powder barrel that takes a hard hit explodes: flash, boom, chain.
export function maybeExplodeBarrel(world, p, state, onBoom) {
  if (p.kind !== 'barrel' || p.dead) return false;
  applyExplosion(world, p.x, p.y, 150, 26);
  if (onBoom) onBoom(p.x, p.y);
  return true;
}

// ---- scoring ----

// Score state for one run: scrap, combo chain, breaks, best combo.
export function createRunState() {
  return {
    scrap: 0,
    totalScrap: 0,
    combo: 1,
    comboTimer: 0,
    bestCombo: 1,
    breaks: 0,
    barrelsExploded: 0,
    glassScrap: 0,
    ballBreaks: 0,
    launched: false,
    launchMass: 0,
    rocketDistance: 0,
    rocketStartX: null,
    balloonHigh: false,
    collapsed: false,
    runStart: 0,
  };
}

// Is this break inside the combo window? Breaks less than 3 seconds apart
// chain; a quiet yard resets the chain to x1.
function chainCombo(state) {
  const now = performance.now();
  if (now - state.comboTimer < 3000) {
    state.combo = Math.min(8, state.combo + 1);
  } else {
    state.combo = 1;
  }
  state.comboTimer = now;
  state.bestCombo = Math.max(state.bestCombo, state.combo);
}

// Award scrap for a destroyed part, with the live combo multiplier.
// Glass pays into its own tally for the Glass House contract; barrels
// count toward the Barrel Bomb chain.
export function awardScrap(state, part) {
  const mat = MATERIALS[part.mat] || MATERIALS.wood;
  chainCombo(state);
  const value = mat.scrap * state.combo;
  state.scrap += value;
  state.totalScrap += value;
  state.breaks += 1;
  if (part.mat === 'glass') state.glassScrap += value;
  if (part.mat === 'barrel') state.barrelsExploded += 1;
  return value;
}

// ---- the frame ----

// Advance one frame of the run: physics, crusher, combo decay, and the
// contract trackers (rocket distance, balloon height). Barrels explode the
// moment they are destroyed — that is handled in the world's onDestroy hook
// in main.js, where the particle still has a position.
export function runFrame(world, yard, state, hooks) {
  stepWorld(world, 1);
  grindCrusher(world, state, (p) => {
    if (hooks.onGrind) hooks.onGrind(p);
  });
  if (performance.now() - state.comboTimer > 3000) state.combo = 1;
  trackRockets(world, state);
  trackBalloons(world, state);
  if (hooks.onFrame) hooks.onFrame(world, state);
  return worldMass(world);
}

// Track the rocket's sideways travel for its contract.
function trackRockets(world, state) {
  const rockets = world.particles.filter((p) => p.kind === 'rocket' && !p.dead);
  for (const r of rockets) {
    if (state.rocketStartX === null) state.rocketStartX = r.x;
    state.rocketDistance = Math.max(state.rocketDistance, Math.abs(r.x - state.rocketStartX));
  }
}

// A balloon rig above the crane counts as flying high.
function trackBalloons(world, state) {
  const balloons = world.particles.filter((p) => p.kind === 'balloon' && !p.dead);
  if (balloons.some((b) => b.y < 200)) state.balloonHigh = true;
}
