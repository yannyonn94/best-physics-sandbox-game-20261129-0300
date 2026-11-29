// Salvage Yard — materials.js: factories that turn a click or drag into parts.
// Every part is particles + sticks in the verlet world, so everything the
// player builds can bend, stretch, snap and be scrapped for real.

import { MATERIALS } from './config.js';
import { addParticle, addStick } from './physics.js';

let nextGroup = 1;

function matOf(kind) {
  return MATERIALS[kind];
}

function spawnParticle(world, x, y, kind, r, extra = {}) {
  const m = matOf(kind);
  return addParticle(world, {
    x, y, r,
    mass: m.density * (r / 6) * (r / 6),
    kind, mat: kind,
    health: m.hp,
    group: extra.group ?? 0,
    lift: extra.lift ?? 0,
    thrust: extra.thrust ?? 0,
    thrustAngle: extra.thrustAngle ?? 0,
    drive: extra.drive ?? 0,
    label: extra.label ?? m.name,
  });
}

// A beam between two points: two end particles joined by one stick.
// Beams are the yard's basic building block — planks, steel and glass alike.
export function makeBeam(world, x1, y1, x2, y2, kind) {
  const m = matOf(kind);
  const group = nextGroup++;
  const a = spawnParticle(world, x1, y1, kind, 7, { group });
  const b = spawnParticle(world, x2, y2, kind, 7, { group });
  const stick = addStick(world, a, b, {
    stiff: kind === 'rope' ? 0.6 : 1,
    breakStrain: m.breakStrain,
    mat: kind,
    kind: kind === 'rope' ? 'rope' : 'beam',
    thickness: kind === 'steel' ? 9 : kind === 'rope' ? 3 : 7,
  });
  return { group, particles: [a, b], sticks: [stick], kind };
}

// A rope: a beam that only pulls, never pushes — long break strain, thin line.
export function makeRope(world, x1, y1, x2, y2) {
  return makeBeam(world, x1, y1, x2, y2, 'rope');
}

// A spring: a soft, bouncy stick that stretches far before it snaps.
export function makeSpring(world, x1, y1, x2, y2) {
  const m = matOf('spring');
  const group = nextGroup++;
  const a = spawnParticle(world, x1, y1, 'spring', 6, { group });
  const b = spawnParticle(world, x2, y2, 'spring', 6, { group });
  const stick = addStick(world, a, b, {
    stiff: 0.25,
    breakStrain: m.breakStrain,
    mat: 'spring',
    kind: 'spring',
    thickness: 5,
  });
  return { group, particles: [a, b], sticks: [stick], kind: 'spring' };
}

// A wheel: one heavy round particle that drives itself forward on the ground.
export function makeWheel(world, x, y) {
  const group = nextGroup++;
  const p = spawnParticle(world, x, y, 'wheel', 20, { group, drive: 0.9 });
  return { group, particles: [p], sticks: [], kind: 'wheel' };
}

// A crate: four corners, four edges and two diagonals — a rigid little box.
export function makeCrate(world, x, y, size = 46) {
  const h = size / 2;
  const group = nextGroup++;
  const corners = [
    spawnParticle(world, x - h, y - h, 'crate', 6, { group }),
    spawnParticle(world, x + h, y - h, 'crate', 6, { group }),
    spawnParticle(world, x + h, y + h, 'crate', 6, { group }),
    spawnParticle(world, x - h, y + h, 'crate', 6, { group }),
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

// A powder barrel: one round particle that explodes on a hard hit.
export function makeBarrel(world, x, y) {
  const group = nextGroup++;
  const p = spawnParticle(world, x, y, 'barrel', 17, { group });
  return { group, particles: [p], sticks: [], kind: 'barrel' };
}

// A balloon: lifts whatever it is tied to, and pops easily.
export function makeBalloon(world, x, y) {
  const group = nextGroup++;
  const p = spawnParticle(world, x, y, 'balloon', 22, { group, lift: 1.9 });
  return { group, particles: [p], sticks: [], kind: 'balloon' };
}

// A rocket: thrusts in the direction it points (up-right by default).
export function makeRocket(world, x, y, angle = -Math.PI / 4) {
  const group = nextGroup++;
  const p = spawnParticle(world, x, y, 'rocket', 12, { group, thrust: 1.1, thrustAngle: angle });
  return { group, particles: [p], sticks: [], kind: 'rocket' };
}

// A glass pane: a beam that pays the most scrap but shatters at a touch.
export function makeGlassPane(world, x1, y1, x2, y2) {
  return makeBeam(world, x1, y1, x2, y2, 'glass');
}

// A steel beam: heavier, tougher, and the backbone of any big rig.
export function makeSteelBeam(world, x1, y1, x2, y2) {
  return makeBeam(world, x1, y1, x2, y2, 'steel');
}

// Weld two particles together with a stiff steel stick — the yard's glue.
export function weldParticles(world, a, b) {
  return addStick(world, a, b, {
    stiff: 1, breakStrain: matOf('steel').breakStrain, mat: 'steel', kind: 'beam', thickness: 5,
  });
}

// Remove a whole part (every particle in its group) from the world.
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
