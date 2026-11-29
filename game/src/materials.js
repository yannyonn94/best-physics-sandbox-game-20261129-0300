// Salvage Yard — materials.js: factories that turn a click or drag into
// parts. Every part is particles + sticks in the verlet world, so everything
// the player builds can bend, stretch, snap and be scrapped for real.
// Factories are table-driven: one spec per part kind, one shared spawn path.

import { MATERIALS } from './config.js';
import { addParticle, addStick } from './physics.js';

let nextGroup = 1;

function matOf(kind) {
  return MATERIALS[kind];
}

// Mass grows with area: a bigger joint is a heavier joint.
function massFor(kind, r) {
  return matOf(kind).density * (r / 6) * (r / 6);
}

// The one spawn path every factory funnels through: a particle with the
// material's health, its group, and whatever behaviour flags the kind needs
// (lift for balloons, thrust for rockets, drive for wheels).
function spawnPartParticle(world, x, y, kind, r, extra = {}) {
  return addParticle(world, {
    x, y, r,
    mass: massFor(kind, r),
    kind, mat: kind,
    health: matOf(kind).hp,
    group: extra.group ?? 0,
    lift: extra.lift ?? 0,
    thrust: extra.thrust ?? 0,
    thrustAngle: extra.thrustAngle ?? 0,
    drive: extra.drive ?? 0,
    label: extra.label ?? matOf(kind).name,
  });
}

function newGroup() {
  return nextGroup++;
}

// A two-point part: two end particles joined by one stick. Beams are the
// yard's basic building block — planks, steel and glass alike — and ropes
// and springs are the same shape with different stick settings.
function beamPart(world, x1, y1, x2, y2, kind, stickOpts) {
  const group = newGroup();
  const a = spawnPartParticle(world, x1, y1, kind, stickOpts.radius ?? 7, { group });
  const b = spawnPartParticle(world, x2, y2, kind, stickOpts.radius ?? 7, { group });
  const stick = addStick(world, a, b, {
    stiff: stickOpts.stiff,
    breakStrain: matOf(kind).breakStrain,
    mat: kind,
    kind: stickOpts.stickKind,
    thickness: stickOpts.thickness,
  });
  return { group, particles: [a, b], sticks: [stick], kind };
}

// A beam between two points: two end particles joined by one stick.
export function makeBeam(world, x1, y1, x2, y2, kind) {
  return beamPart(world, x1, y1, x2, y2, kind, {
    stiff: kind === 'rope' ? 0.6 : 1,
    stickKind: kind === 'rope' ? 'rope' : 'beam',
    thickness: kind === 'steel' ? 9 : kind === 'rope' ? 3 : 7,
  });
}

// A rope: a beam that only pulls, never pushes — long break strain, thin line.
export function makeRope(world, x1, y1, x2, y2) {
  return makeBeam(world, x1, y1, x2, y2, 'rope');
}

// A spring: a soft, bouncy stick that stretches far before it snaps.
export function makeSpring(world, x1, y1, x2, y2) {
  return beamPart(world, x1, y1, x2, y2, 'spring', {
    stiff: 0.25, stickKind: 'spring', thickness: 5, radius: 6,
  });
}

// A glass pane: a beam that pays the most scrap but shatters at a touch.
export function makeGlassPane(world, x1, y1, x2, y2) {
  return makeBeam(world, x1, y1, x2, y2, 'glass');
}

// A steel beam: heavier, tougher, and the backbone of any big rig.
export function makeSteelBeam(world, x1, y1, x2, y2) {
  return makeBeam(world, x1, y1, x2, y2, 'steel');
}

// One round part: a single particle, no sticks. Wheels, barrels, balloons
// and rockets are all the same shape — only their behaviour flags differ.
function roundPart(world, x, y, kind, r, extra = {}) {
  const group = newGroup();
  const p = spawnPartParticle(world, x, y, kind, r, { group, ...extra });
  return { group, particles: [p], sticks: [], kind };
}

// A wheel: one heavy round particle that drives itself forward on the ground.
export function makeWheel(world, x, y) {
  return roundPart(world, x, y, 'wheel', 20, { drive: 0.9 });
}

// A powder barrel: one round particle that explodes on a hard hit.
export function makeBarrel(world, x, y) {
  return roundPart(world, x, y, 'barrel', 17);
}

// A balloon: lifts whatever it is tied to, and pops easily.
export function makeBalloon(world, x, y) {
  return roundPart(world, x, y, 'balloon', 22, { lift: 1.9 });
}

// A rocket: thrusts in the direction it points (up-right by default).
export function makeRocket(world, x, y, angle = -Math.PI / 4) {
  return roundPart(world, x, y, 'rocket', 12, { thrust: 1.1, thrustAngle: angle });
}

// An anvil: one very heavy round part, denser than steel — the yard's
// anchor weight. Drop it on a rig and the rig stays put; drop it on a tower
// and the tower learns about gravity. Its mass comes from its density, so
// no new physics is needed: heavy is just a number.
export function makeAnvil(world, x, y) {
  return roundPart(world, x, y, 'anvil', 22);
}

// A sky balloon: a small balloon that lifts more than twice as hard as a
// plain balloon and pops at a touch — a fast way up, a fragile way to stay.
export function makeSkyBalloon(world, x, y) {
  return roundPart(world, x, y, 'skyballoon', 18, { lift: 3.4 });
}

// A glider: a rocket that thrusts sideways instead of up, so a rig can fly
// across the yard instead of over it. Same thrust flag, level angle.
export function makeGlider(world, x, y) {
  return roundPart(world, x, y, 'glider', 14, { thrust: 0.9, thrustAngle: 0 });
}

// A crate: four corners, four edges and two diagonals — a rigid little box.
// The diagonals are what keep it square under load; without them a crate
// folds into a diamond the first time the ball hits it.
export function makeCrate(world, x, y, size = 46) {
  const h = size / 2;
  const group = newGroup();
  const corners = [
    spawnPartParticle(world, x - h, y - h, 'crate', 6, { group }),
    spawnPartParticle(world, x + h, y - h, 'crate', 6, { group }),
    spawnPartParticle(world, x + h, y + h, 'crate', 6, { group }),
    spawnPartParticle(world, x - h, y + h, 'crate', 6, { group }),
  ];
  const sticks = [];
  const edges = [[0, 1], [1, 2], [2, 3], [3, 0], [0, 2], [1, 3]];
  for (const [i, j] of edges) {
    sticks.push(addStick(world, corners[i], corners[j], {
      stiff: 1, breakStrain: matOf('crate').breakStrain, mat: 'crate', kind: 'beam', thickness: 6,
    }));
  }
  return { group, particles: corners, sticks, kind: 'crate' };
}

// Weld two particles together with a stiff steel stick — the yard's glue.
export function weldParticles(world, a, b) {
  return addStick(world, a, b, {
    stiff: 1, breakStrain: matOf('steel').breakStrain, mat: 'steel', kind: 'beam', thickness: 5,
  });
}

// Build any part by kind from a plain descriptor — the path the blueprint
// rebuilder and the scenes share, so a rig saved as data rebuilds exactly.
export function buildPartByKind(world, entry) {
  if (entry.kind === 'crate') return makeCrate(world, entry.x, entry.y, entry.size || 46);
  if (entry.kind === 'wheel') return makeWheel(world, entry.x, entry.y);
  if (entry.kind === 'barrel') return makeBarrel(world, entry.x, entry.y);
  if (entry.kind === 'balloon') return makeBalloon(world, entry.x, entry.y);
  if (entry.kind === 'skyballoon') return makeSkyBalloon(world, entry.x, entry.y);
  if (entry.kind === 'anvil') return makeAnvil(world, entry.x, entry.y);
  if (entry.kind === 'glider') return makeGlider(world, entry.x, entry.y);
  if (entry.kind === 'rocket') return makeRocket(world, entry.x, entry.y);
  if (entry.kind === 'spring') return makeSpring(world, entry.x1, entry.y1, entry.x2, entry.y2);
  if (entry.x1 !== undefined) return makeBeam(world, entry.x1, entry.y1, entry.x2, entry.y2, entry.kind);
  return null;
}

// One-line description of a built part, for the HUD's part counter and
// for debugging a rig: kind, joints, sticks.
export function describePart(part) {
  return `${part.kind} (${part.particles.length} joints, ${part.sticks.length} sticks)`;
}

// Remove a whole part (every particle in its group) from the world.
// Structural yard pieces (crane, drums) are never in a player group, so
// they can never be deleted this way.
export function removePart(world, group) {
  for (const p of [...world.particles]) {
    if (p.group === group && !p.fixed) {
      p.dead = true;
    }
  }
  for (const s of world.sticks) {
    if (s.a.group === group || s.b.group === group) s.dead = true;
  }
  world.particles = world.particles.filter((p) => !p.dead);
  world.sticks = world.sticks.filter((s) => !s.dead);
}
