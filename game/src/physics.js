// Salvage Yard — physics.js: a small hand-written verlet physics engine.
// No external engine, no library: particles, sticks (beams / ropes /
// springs), one-sided static segments, circle collisions, breakable joints,
// impact damage and explosions. Written for this game, in this session.
//
// The three rules that keep the yard honest:
//   1. Every static segment names its SOLID side (a unit normal). A floor's
//      normal points up, a ceiling's down, a wall's inward. Without it the
//      segment is a two-sided line, and a part that sinks a hair past it
//      gets pushed further down instead of back up — straight through.
//   2. Each frame is split into 6 substeps, and every step is clamped to
//      12px, so a fast part moves less than a particle radius per substep
//      and can never tunnel through the thin ground line.
//   3. Impact speed is read BEFORE the positional push-out: the push is a
//      correction, not motion, and feeding it back as velocity pumps energy
//      into resting contacts until parts sink through the floor.

import { WORLD } from './config.js';

// Solver constants. SUBSTEPS x STICK_PASSES is the whole stability budget:
// 6 substeps, 4 constraint passes each, step clamp 12px.
const SUBSTEPS = 6;
const STICK_PASSES = 4;
const MAX_STEP = 12;
const IMPACT_SOUND_SPEED = 2.5;

let nextParticleId = 1;
let nextStickId = 1;

export function createWorld() {
  return {
    particles: [],
    sticks: [],
    statics: [],
    time: 0,
    running: false,
    onBreak: null,      // (stick, cause) => void
    onDestroy: null,    // (particle, cause) => void
    onImpact: null,     // (particle, speed) => void
  };
}

export function addParticle(world, opts) {
  const p = {
    id: nextParticleId++,
    x: opts.x, y: opts.y, ox: opts.x, oy: opts.y,
    fx: 0, fy: 0,
    r: opts.r ?? 6,
    mass: opts.mass ?? 1,
    invMass: 0,
    fixed: !!opts.fixed,
    kind: opts.kind ?? 'point',
    mat: opts.mat ?? 'wood',
    health: opts.health ?? 30,
    maxHealth: opts.health ?? 30,
    group: opts.group ?? 0,
    dead: false,
    lift: opts.lift ?? 0,       // balloon buoyancy (upward accel)
    thrust: opts.thrust ?? 0,   // rocket thrust
    thrustAngle: opts.thrustAngle ?? 0,
    drive: opts.drive ?? 0,     // wheel drive force
    label: opts.label ?? '',
  };
  p.invMass = p.fixed ? 0 : 1 / p.mass;
  world.particles.push(p);
  return p;
}

export function addStick(world, a, b, opts = {}) {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const s = {
    id: nextStickId++,
    a, b,
    rest: opts.rest ?? Math.hypot(dx, dy),
    stiff: opts.stiff ?? 1,
    breakStrain: opts.breakStrain ?? 0.2,
    mat: opts.mat ?? 'wood',
    kind: opts.kind ?? 'beam',
    thickness: opts.thickness ?? 7,
    dead: false,
    strained: 0,
  };
  world.sticks.push(s);
  return s;
}

export function addStatic(world, x1, y1, x2, y2, opts = {}) {
  // nx/ny is the solid side's unit normal: the side particles must stay on.
  const s = {
    x1, y1, x2, y2,
    friction: opts.friction ?? 0.25,
    bounce: opts.bounce ?? 0.1,
    label: opts.label ?? '',
    nx: opts.nx ?? null,
    ny: opts.ny ?? null,
  };
  world.statics.push(s);
  return s;
}

export function removeParticle(world, p) {
  p.dead = true;
  for (const s of world.sticks) {
    if (s.a === p || s.b === p) s.dead = true;
  }
}

export function removeStick(world, s) {
  s.dead = true;
}

// ---- forces ----

function applyForces(world, gravityScale = 1) {
  for (const p of world.particles) {
    if (p.dead || p.fixed) continue;
    p.fy += WORLD.gravity * gravityScale * p.mass;
    if (p.lift) p.fy -= p.lift * gravityScale * p.mass;
    if (p.thrust) {
      p.fx += Math.cos(p.thrustAngle) * p.thrust * gravityScale * p.mass;
      p.fy += Math.sin(p.thrustAngle) * p.thrust * gravityScale * p.mass;
    }
  }
}

// ---- integration (one verlet step, step-clamped) ----

function integrateParticle(p, dt) {
  let vx = (p.x - p.ox) * WORLD.airDrag;
  let vy = (p.y - p.oy) * WORLD.airDrag;
  const speed = Math.hypot(vx, vy);
  if (speed > MAX_STEP) {
    vx = (vx / speed) * MAX_STEP;
    vy = (vy / speed) * MAX_STEP;
  }
  const nx = p.x + vx + p.fx * dt * dt;
  const ny = p.y + vy + p.fy * dt * dt;
  p.ox = p.x; p.oy = p.y;
  p.x = nx; p.y = ny;
  p.fx = 0; p.fy = 0;
}

function integrate(world, dt) {
  for (const p of world.particles) {
    if (p.dead || p.fixed) continue;
    integrateParticle(p, dt);
  }
}

// ---- sticks: one constraint, solved or snapped ----

function resolveStick(world, s) {
  const a = s.a, b = s.b;
  if (a.dead || b.dead) { s.dead = true; return; }
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const dist = Math.hypot(dx, dy);
  if (dist === 0) return;
  const strain = (dist - s.rest) / s.rest;
  s.strained = strain;
  if (Math.abs(strain) > s.breakStrain) {
    s.dead = true;
    if (world.onBreak) world.onBreak(s, strain > 0 ? 'stretched' : 'crushed');
    return;
  }
  const diff = (dist - s.rest) / dist;
  const k = s.stiff * 0.5;
  const wSum = a.invMass + b.invMass;
  if (wSum === 0) return;
  const wa = (a.invMass / wSum) * k;
  const wb = (b.invMass / wSum) * k;
  a.x += dx * diff * wa;
  a.y += dy * diff * wa;
  b.x -= dx * diff * wb;
  b.y -= dy * diff * wb;
}

function solveSticks(world) {
  for (const s of world.sticks) {
    if (!s.dead) resolveStick(world, s);
  }
}

// ---- statics: one-sided push-out with friction + bounce ----

// Closest point on a segment, clamped to its ends.
function closestOnSegment(seg, x, y) {
  const dx = seg.x2 - seg.x1;
  const dy = seg.y2 - seg.y1;
  const len2 = dx * dx + dy * dy;
  let t = len2 === 0 ? 0 : ((x - seg.x1) * dx + (y - seg.y1) * dy) / len2;
  t = Math.max(0, Math.min(1, t));
  return { x: seg.x1 + dx * t, y: seg.y1 + dy * t };
}

function collideWithSegment(world, p, seg) {
  const c = closestOnSegment(seg, p.x, p.y);
  // Velocity BEFORE the push-out (see rule 3 in the header).
  const vx = p.x - p.ox;
  const vy = p.y - p.oy;
  let nx, ny, push;
  if (seg.nx !== null && seg.ny !== null) {
    // One-sided: signed distance along the solid normal. Anything closer
    // than the radius is pushed back out on the solid side.
    const sd = (p.x - c.x) * seg.nx + (p.y - c.y) * seg.ny;
    if (sd >= p.r) return;
    nx = seg.nx; ny = seg.ny;
    push = p.r - sd;
  } else {
    let rx = p.x - c.x;
    let ry = p.y - c.y;
    let dist = Math.hypot(rx, ry);
    if (dist >= p.r) return;
    if (dist === 0) { rx = 0; ry = -1; dist = 1; }
    nx = rx / dist; ny = ry / dist;
    push = p.r - dist;
  }
  p.x += nx * push;
  p.y += ny * push;
  // Impact speed along the normal, for damage + sound.
  const into = -(vx * nx + vy * ny);
  if (into > IMPACT_SOUND_SPEED && world.onImpact) world.onImpact(p, into);
  // Friction + a little bounce along the surface.
  const tx = -ny, ty = nx;
  const tvx = vx * tx + vy * ty;
  const vn = vx * nx + vy * ny;
  p.ox = p.x - (vx - nx * vn * (1 + seg.bounce) - tx * tvx * seg.friction);
  p.oy = p.y - (vy - ny * vn * (1 + seg.bounce) - ty * tvx * seg.friction);
}

function collideParticleStatic(world, p) {
  for (const seg of world.statics) collideWithSegment(world, p, seg);
}

// ---- particle vs particle: soft circle push-apart ----

function collidePair(a, b) {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const min = a.r + b.r;
  const d2 = dx * dx + dy * dy;
  if (d2 >= min * min || d2 === 0) return;
  const d = Math.sqrt(d2);
  const overlap = (min - d) / d;
  const wSum = a.invMass + b.invMass;
  if (wSum === 0) return;
  const wa = (a.invMass / wSum) * overlap * 0.5;
  const wb = (b.invMass / wSum) * overlap * 0.5;
  a.x -= dx * wa; a.y -= dy * wa;
  b.x += dx * wb; b.y += dy * wb;
}

function collideParticles(world) {
  const ps = world.particles;
  for (let i = 0; i < ps.length; i++) {
    const a = ps[i];
    if (a.dead || a.fixed) continue;
    for (let j = i + 1; j < ps.length; j++) {
      const b = ps[j];
      if (b.dead) continue;
      collidePair(a, b);
    }
  }
}

// ---- wheels: a driven wheel pushes itself forward on the ground ----

function applyDrive(world, scale = 1) {
  for (const p of world.particles) {
    if (p.dead || p.fixed || !p.drive) continue;
    if (p.y + p.r >= WORLD.groundY - 2) {
      p.x += p.drive * scale;
    }
  }
}

// ---- the step ----

// One fixed step of the simulation. dt is in frame units (1 = one 60fps
// frame). Gravity is scaled by SUBSTEPS so the total pull per frame is the
// same as a single step — the substeps only buy stability, never force.
export function stepWorld(world, dt = 1) {
  if (!world.running) return;
  world.time += dt;
  const h = dt / SUBSTEPS;
  for (let s = 0; s < SUBSTEPS; s++) {
    applyForces(world, SUBSTEPS);
    integrate(world, h);
    for (let i = 0; i < STICK_PASSES; i++) solveSticks(world);
    for (const p of world.particles) {
      if (!p.dead && !p.fixed) collideParticleStatic(world, p);
    }
    collideParticles(world);
    applyDrive(world, 1 / SUBSTEPS);
  }
  // Sweep dead entries out, cheaply, once a step.
  if (world.particles.some((p) => p.dead)) {
    world.particles = world.particles.filter((p) => !p.dead);
  }
  if (world.sticks.some((s) => s.dead)) {
    world.sticks = world.sticks.filter((s) => !s.dead);
  }
}

// ---- damage + explosions ----

// Damage a particle by an amount; destroys it (and its sticks) at zero health.
export function damageParticle(world, p, amount, cause) {
  if (p.dead || p.fixed) return false;
  p.health -= amount;
  if (p.health > 0) return false;
  if (world.onDestroy) world.onDestroy(p, cause);
  removeParticle(world, p);
  return true;
}

// An explosion: radial impulse + damage, used by powder barrels.
export function applyExplosion(world, x, y, radius, power) {
  for (const p of world.particles) {
    if (p.dead || p.fixed) continue;
    const dx = p.x - x;
    const dy = p.y - y;
    const d = Math.hypot(dx, dy);
    if (d > radius + p.r) continue;
    const fall = 1 - d / (radius + p.r);
    const nx = d === 0 ? 0 : dx / d;
    const ny = d === 0 ? -1 : dy / d;
    // Positional shove (not a velocity change) so the blast reads instantly.
    p.x += nx * power * fall * 0.6;
    p.y += ny * power * fall * 0.6;
    damageParticle(world, p, 60 * fall + 10, 'explosion');
  }
}

// ---- helpers the game and the demo scenes use ----

export function particleSpeed(p) {
  return Math.hypot(p.x - p.ox, p.y - p.oy);
}

export function particleVelocity(p) {
  return { x: p.x - p.ox, y: p.y - p.oy };
}

// Pin a particle in place (build mode) or release it (launch).
export function pinParticle(p, pinned) {
  p.fixed = pinned;
  p.invMass = pinned ? 0 : 1 / p.mass;
  if (pinned) { p.ox = p.x; p.oy = p.y; }
}

export function nearestParticle(world, x, y, maxDist = 40) {
  let best = null;
  let bestD = maxDist;
  for (const p of world.particles) {
    if (p.dead || p.fixed) continue;
    const d = Math.hypot(p.x - x, p.y - y);
    if (d < bestD) { bestD = d; best = p; }
  }
  return best;
}

export function worldMass(world) {
  let m = 0;
  for (const p of world.particles) if (!p.dead && !p.fixed) m += p.mass;
  return m;
}

export function countParts(world) {
  return world.particles.filter((p) => !p.dead && !p.fixed).length;
}

// Small world census for the HUD and the contracts: live parts, live sticks.
export function worldStats(world) {
  return {
    parts: countParts(world),
    sticks: world.sticks.filter((s) => !s.dead).length,
    mass: Math.round(worldMass(world)),
  };
}

// Test hook: how many live particles sit below a given y (0 in a healthy
// yard — nothing may ever sink under the floor). The Node tests use this.
export function particlesBelow(world, y) {
  let n = 0;
  for (const p of world.particles) {
    if (!p.dead && !p.fixed && p.y - p.r > y) n++;
  }
  return n;
}
