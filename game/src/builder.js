// Salvage Yard — builder.js: build mode. Pick a tool, click or drag on the
// canvas, and the yard builds. Drag draws a beam; a click drops a part;
// weld joins two points; delete removes a whole part.

import { nearestParticle, pinParticle } from './physics.js';
import {
  makeBeam, makeSpring, makeWheel, makeCrate, makeBarrel,
  makeBalloon, makeRocket, weldParticles, removePart,
} from './materials.js';

export const TOOLS = [
  { id: 'wood',   label: 'Wood',    hint: 'Drag to lay a wood plank' },
  { id: 'steel',  label: 'Steel',   hint: 'Drag to lay a steel beam' },
  { id: 'glass',  label: 'Glass',   hint: 'Drag to lay a glass pane — fragile, pays best' },
  { id: 'rope',   label: 'Rope',    hint: 'Drag to string a rope between two points' },
  { id: 'spring', label: 'Spring',  hint: 'Drag to place a bouncy spring' },
  { id: 'wheel',  label: 'Wheel',   hint: 'Click to drop a driving wheel' },
  { id: 'crate',  label: 'Crate',   hint: 'Click to drop a crate' },
  { id: 'barrel', label: 'Barrel',  hint: 'Click to drop a powder barrel — it explodes' },
  { id: 'balloon',label: 'Balloon', hint: 'Click to tie on a lifting balloon' },
  { id: 'rocket', label: 'Rocket',  hint: 'Click to bolt on a rocket' },
  { id: 'weld',   label: 'Weld',    hint: 'Click two points to weld them together' },
  { id: 'delete', label: 'Delete',  hint: 'Click a part to scrap it from the yard' },
];

const DRAG_TOOLS = new Set(['wood', 'steel', 'glass', 'rope', 'spring']);
const CLICK_TOOLS = new Set(['wheel', 'crate', 'barrel', 'balloon', 'rocket']);

export function createBuilder(world) {
  return {
    world,
    tool: 'wood',
    dragStart: null,
    dragNow: null,
    weldFirst: null,
    blueprint: [],
    onBuild: null,   // (kind) => void, for sound + counters
  };
}

export function setTool(builder, toolId) {
  builder.tool = toolId;
  builder.dragStart = null;
  builder.dragNow = null;
  builder.weldFirst = null;
}

export function builderPointerDown(builder, x, y) {
  const { world, tool } = builder;
  if (DRAG_TOOLS.has(tool)) {
    builder.dragStart = { x, y };
    builder.dragNow = { x, y };
    return;
  }
  if (CLICK_TOOLS.has(tool)) {
    let part = null;
    if (tool === 'wheel') part = makeWheel(world, x, y);
    if (tool === 'crate') part = makeCrate(world, x, y);
    if (tool === 'barrel') part = makeBarrel(world, x, y);
    if (tool === 'balloon') part = makeBalloon(world, x, y);
    if (tool === 'rocket') part = makeRocket(world, x, y);
    if (part) {
      for (const p of part.particles) pinParticle(p, true);
      builder.blueprint.push(part);
      if (builder.onBuild) builder.onBuild(tool);
    }
    return;
  }
  if (tool === 'weld') {
    const p = nearestParticle(world, x, y, 34);
    if (!p) return;
    if (!builder.weldFirst) {
      builder.weldFirst = p;
      return;
    }
    if (builder.weldFirst !== p) {
      const s = weldParticles(world, builder.weldFirst, p);
      builder.blueprint.push({ group: 0, particles: [], sticks: [s], kind: 'weld' });
      if (builder.onBuild) builder.onBuild('weld');
    }
    builder.weldFirst = null;
    return;
  }
  if (tool === 'delete') {
    const p = nearestParticle(world, x, y, 40);
    if (p && p.group) removePart(world, p.group);
  }
}

export function builderPointerMove(builder, x, y) {
  if (builder.dragStart) builder.dragNow = { x, y };
}

export function builderPointerUp(builder, x, y) {
  const { world, tool } = builder;
  if (!builder.dragStart) return;
  const { x: x1, y: y1 } = builder.dragStart;
  const len = Math.hypot(x - x1, y - y1);
  builder.dragStart = null;
  builder.dragNow = null;
  if (len < 12) return;
  let part = null;
  if (tool === 'spring') part = makeSpring(world, x1, y1, x, y);
  else part = makeBeam(world, x1, y1, x, y, tool);
  if (part) {
    for (const p of part.particles) pinParticle(p, true);
    builder.blueprint.push(part);
    if (builder.onBuild) builder.onBuild(tool);
  }
}

// Freeze the yard for building: every part pinned in place.
export function freezeYard(builder) {
  for (const p of builder.world.particles) pinParticle(p, true);
}

// Release the yard: everything dynamic, the run begins.
export function releaseYard(builder) {
  for (const p of builder.world.particles) pinParticle(p, false);
}

// Clear every player part, keeping the yard's own structures (crane, ball).
export function clearYard(builder) {
  for (const p of [...builder.world.particles]) {
    if (!p.fixed || p.structural) continue;
    p.dead = true;
  }
  builder.world.particles = builder.world.particles.filter((p) => !p.dead);
  builder.world.sticks = builder.world.sticks.filter((s) => !s.dead);
  builder.blueprint = [];
}

// Snapshot the blueprint as plain data (kind + coordinates) so a run can be
// rebuilt exactly after a launch, without keeping live particle references.
export function snapshotBlueprint(builder) {
  const snap = [];
  for (const part of builder.blueprint) {
    if (!part.particles || part.particles.length === 0) continue;
    if (part.kind === 'weld') continue;
    if (part.particles.length === 2) {
      const [a, b] = part.particles;
      snap.push({ kind: part.kind, x1: a.x, y1: a.y, x2: b.x, y2: b.y });
    } else if (part.particles.length === 4) {
      const xs = part.particles.map((p) => p.x);
      const ys = part.particles.map((p) => p.y);
      snap.push({
        kind: part.kind,
        x: (Math.min(...xs) + Math.max(...xs)) / 2,
        y: (Math.min(...ys) + Math.max(...ys)) / 2,
        size: Math.max(...xs) - Math.min(...xs),
      });
    } else {
      const p = part.particles[0];
      snap.push({ kind: part.kind, x: p.x, y: p.y });
    }
  }
  return snap;
}

// Rebuild the yard from the blueprint snapshot taken at launch.
export function rebuildFromBlueprint(builder, snapshot) {
  clearYard(builder);
  for (const entry of snapshot) {
    let part = null;
    if (entry.kind === 'crate') part = makeCrate(builder.world, entry.x, entry.y, entry.size || 46);
    else if (entry.kind === 'wheel') part = makeWheel(builder.world, entry.x, entry.y);
    else if (entry.kind === 'barrel') part = makeBarrel(builder.world, entry.x, entry.y);
    else if (entry.kind === 'balloon') part = makeBalloon(builder.world, entry.x, entry.y);
    else if (entry.kind === 'rocket') part = makeRocket(builder.world, entry.x, entry.y);
    else if (entry.kind === 'spring') part = makeSpring(builder.world, entry.x1, entry.y1, entry.x2, entry.y2);
    else if (entry.x1 !== undefined) part = makeBeam(builder.world, entry.x1, entry.y1, entry.x2, entry.y2, entry.kind);
    if (!part) continue;
    for (const p of part.particles) pinParticle(p, true);
    builder.blueprint.push(part);
  }
}
