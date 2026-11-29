// Salvage Yard — builder.js: build mode. Pick a tool, click or drag on the
// canvas, and the yard builds. Drag draws a beam; a click drops a part;
// weld joins two points; delete removes a whole part.
//
// Tools are a registry, not a chain of ifs: each entry names its input mode
// (drag / click / weld / delete) and the factory that makes its part, so
// adding a part means adding one row, never touching the pointer code.

import { nearestParticle, pinParticle } from './physics.js';
import {
  makeBeam, makeSpring, makeWheel, makeCrate, makeBarrel,
  makeBalloon, makeRocket, makeAnvil, makeSkyBalloon, makeGlider,
  weldParticles, removePart, buildPartByKind,
} from './materials.js';

// The registry: id, label, hint, input mode, and the factory for click tools.
export const TOOLS = [
  { id: 'wood',   label: 'Wood',    hint: 'Drag to lay a wood plank',                    mode: 'drag' },
  { id: 'steel',  label: 'Steel',   hint: 'Drag to lay a steel beam',                    mode: 'drag' },
  { id: 'glass',  label: 'Glass',   hint: 'Drag to lay a glass pane — fragile, pays best', mode: 'drag' },
  { id: 'rope',   label: 'Rope',    hint: 'Drag to string a rope between two points',    mode: 'drag' },
  { id: 'spring', label: 'Spring',  hint: 'Drag to place a bouncy spring',               mode: 'drag' },
  { id: 'wheel',  label: 'Wheel',   hint: 'Click to drop a driving wheel',               mode: 'click', make: makeWheel },
  { id: 'crate',  label: 'Crate',   hint: 'Click to drop a crate',                       mode: 'click', make: makeCrate },
  { id: 'barrel', label: 'Barrel',  hint: 'Click to drop a powder barrel — it explodes', mode: 'click', make: makeBarrel },
  { id: 'balloon',label: 'Balloon', hint: 'Click to tie on a lifting balloon',            mode: 'click', make: makeBalloon },
  { id: 'rocket', label: 'Rocket',  hint: 'Click to bolt on a rocket',                    mode: 'click', make: makeRocket },
  { id: 'anvil',  label: 'Anvil',   hint: 'Click to drop a heavy anvil — it holds a rig down', mode: 'click', make: makeAnvil },
  { id: 'skyballoon', label: 'Sky Balloon', hint: 'Click to tie on a sky balloon — lifts twice as hard, pops fast', mode: 'click', make: makeSkyBalloon },
  { id: 'glider', label: 'Glider',  hint: 'Click to bolt on a glider — flies sideways across the yard', mode: 'click', make: makeGlider },
  { id: 'weld',   label: 'Weld',    hint: 'Click two points to weld them together',       mode: 'weld' },
  { id: 'delete', label: 'Delete',  hint: 'Click a part to scrap it from the yard',       mode: 'delete' },
];

export function toolById(toolId) {
  return TOOLS.find((t) => t.id === toolId) ?? TOOLS[0];
}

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

// Pin every particle of a freshly built part: the yard is frozen while the
// player builds, and only LAUNCH sets it moving.
function pinPart(part) {
  for (const p of part.particles) pinParticle(p, true);
}

function recordBuild(builder, part, kind) {
  pinPart(part);
  builder.blueprint.push(part);
  if (builder.onBuild) builder.onBuild(kind);
}

export function builderPointerDown(builder, x, y) {
  const { world } = builder;
  const tool = toolById(builder.tool);
  if (tool.mode === 'drag') {
    builder.dragStart = { x, y };
    builder.dragNow = { x, y };
    return;
  }
  if (tool.mode === 'click') {
    const part = tool.make(world, x, y);
    if (part) recordBuild(builder, part, tool.id);
    return;
  }
  if (tool.mode === 'weld') {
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
  if (tool.mode === 'delete') {
    const p = nearestParticle(world, x, y, 40);
    if (p && p.group) removePart(world, p.group);
  }
}

export function builderPointerMove(builder, x, y) {
  if (builder.dragStart) builder.dragNow = { x, y };
}

export function builderPointerUp(builder, x, y) {
  const { world } = builder;
  if (!builder.dragStart) return;
  const { x: x1, y: y1 } = builder.dragStart;
  const len = Math.hypot(x - x1, y - y1);
  builder.dragStart = null;
  builder.dragNow = null;
  if (len < 12) return; // a tap is not a beam — ignore accidental drags
  const tool = toolById(builder.tool);
  const part = tool.id === 'spring'
    ? makeSpring(world, x1, y1, x, y)
    : makeBeam(world, x1, y1, x, y, tool.id);
  if (part) recordBuild(builder, part, tool.id);
}

// Freeze the yard for building: every part pinned in place.
export function freezeYard(builder) {
  for (const p of builder.world.particles) pinParticle(p, true);
}

// Release the yard: everything dynamic, the run begins.
export function releaseYard(builder) {
  for (const p of builder.world.particles) pinParticle(p, false);
}

// Clear every player part, keeping the yard's own structures (crane, ball,
// drums) — those are structural, never pinned player parts.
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

// Rebuild the yard from the blueprint snapshot taken at launch. Quietly:
// a reset is not a new build, so no build sound and no onBuild callback.
export function rebuildFromBlueprint(builder, snapshot) {
  clearYard(builder);
  for (const entry of snapshot) {
    const part = buildPartByKind(builder.world, entry);
    if (!part) continue;
    for (const p of part.particles) pinParticle(p, true);
    builder.blueprint.push(part);
  }
}
