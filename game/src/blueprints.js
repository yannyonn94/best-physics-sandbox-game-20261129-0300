// Salvage Yard — blueprints.js: save a rig, load it back, share the yard.
// A blueprint is just data: a name plus the same small entries buildPartByKind
// already understands (kind + x/y or x1/y1/x2/y2), so a saved rig rebuilds
// exactly through the factories the player uses — no second code path.
//
// Player blueprints live in localStorage under one key, so they survive a
// reload but never leave the player's own browser. Three yard-built starter
// rigs ship in the file itself, ready to load on the first visit: a rocket
// cart, a crane-buster and a balloon ferry. Every entry is validated on load
// (known kind, finite numbers), so a hand-edited save can never crash the
// yard — a bad row is skipped and the rest still builds.

// ---- storage ----

import { buildPartByKind } from './materials.js';
import { pinParticle } from './physics.js';

const STORE_KEY = 'salvage-yard-blueprints-v1';
const MAX_SAVED = 12;

// The kinds a blueprint row may name. Beams are the drag tools (wood, steel,
// glass, rope, spring); the rest are the click tools. Anything else is a
// typo or a tampered save, and is skipped on load.
export const BLUEPRINT_KINDS = [
  'wood', 'steel', 'glass', 'rope', 'spring',
  'wheel', 'crate', 'barrel', 'balloon', 'rocket',
  'anvil', 'skyballoon', 'glider',
];

function isFiniteNumber(v) {
  return typeof v === 'number' && Number.isFinite(v);
}

// One row is valid when its kind is known and every coordinate it carries
// is a finite number inside the yard (a little slack past the edges, so a
// rig saved mid-drag still loads).
export function isValidBlueprintEntry(entry) {
  if (!entry || typeof entry !== 'object') return false;
  if (!BLUEPRINT_KINDS.includes(entry.kind)) return false;
  const inYard = (v) => isFiniteNumber(v) && v > -80 && v < 1400;
  if (entry.x1 !== undefined) {
    return inYard(entry.x1) && inYard(entry.y1) && inYard(entry.x2) && inYard(entry.y2);
  }
  return inYard(entry.x) && inYard(entry.y);
}

export function cleanBlueprintEntries(entries) {
  if (!Array.isArray(entries)) return [];
  return entries.filter(isValidBlueprintEntry).slice(0, 400);
}

// localStorage can be missing (private mode, file:// in some browsers) —
// fall back to a memory shelf so saving still works for the session.
let memoryShelf = null;

function readShelf() {
  try {
    if (typeof localStorage === 'undefined') return memoryShelf ?? [];
    const raw = localStorage.getItem(STORE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch (err) {
    return memoryShelf ?? [];
  }
}

function writeShelf(rows) {
  try {
    if (typeof localStorage === 'undefined') {
      memoryShelf = rows;
      return true;
    }
    localStorage.setItem(STORE_KEY, JSON.stringify(rows));
    return true;
  } catch (err) {
    memoryShelf = rows;
    return false;
  }
}

// ---- built-in starter rigs ----

// The three rigs the yard ships with, as plain entry data. Each one shows
// off a different trick: the cart drives and flies, the buster is built to
// be smashed, the ferry floats a crate across the yard on balloons.
export const BUILTIN_BLUEPRINTS = [
  {
    name: 'Rocket Cart',
    blurb: 'Two wheels, a rocket, one balloon — drives off the ramp and flies.',
    entries: [
      { kind: 'wood', x1: 300, y1: 660, x2: 470, y2: 660 },
      { kind: 'wood', x1: 300, y1: 660, x2: 300, y2: 590 },
      { kind: 'wood', x1: 470, y1: 660, x2: 470, y2: 590 },
      { kind: 'steel', x1: 300, y1: 590, x2: 470, y2: 590 },
      { kind: 'wheel', x: 330, y: 682 },
      { kind: 'wheel', x: 440, y: 682 },
      { kind: 'rocket', x: 480, y: 630 },
      { kind: 'balloon', x: 385, y: 530 },
      { kind: 'crate', x: 385, y: 565 },
    ],
  },
  {
    name: 'Crane Buster',
    blurb: 'A glass tower on a steel spine with a barrel on top — built to break.',
    entries: [
      { kind: 'steel', x1: 520, y1: 700, x2: 620, y2: 700 },
      { kind: 'glass', x1: 540, y1: 700, x2: 540, y2: 620 },
      { kind: 'glass', x1: 600, y1: 700, x2: 600, y2: 620 },
      { kind: 'glass', x1: 540, y1: 620, x2: 600, y2: 620 },
      { kind: 'crate', x: 570, y: 596 },
      { kind: 'barrel', x: 570, y: 540 },
      { kind: 'anvil', x: 640, y: 680 },
    ],
  },
  {
    name: 'Balloon Ferry',
    blurb: 'A crate slung under three balloons with a glider escort — floats away.',
    entries: [
      { kind: 'crate', x: 700, y: 620 },
      { kind: 'balloon', x: 660, y: 540 },
      { kind: 'balloon', x: 700, y: 520 },
      { kind: 'balloon', x: 740, y: 540 },
      { kind: 'skyballoon', x: 700, y: 470 },
      { kind: 'rope', x1: 660, y1: 540, x2: 700, y2: 600 },
      { kind: 'rope', x1: 740, y1: 540, x2: 700, y2: 600 },
      { kind: 'glider', x: 780, y: 560 },
    ],
  },
];

export function builtinBlueprintByName(name) {
  return BUILTIN_BLUEPRINTS.find((b) => b.name === name) ?? null;
}

// ---- the player's shelf ----

// A store is a thin wrapper over the shelf rows: built-ins first (always
// present, never deletable), then the player's own saves, newest first.
export function createBlueprintStore() {
  return {
    saved: readShelf(),
    selected: null,
  };
}

export function refreshBlueprintStore(store) {
  store.saved = readShelf();
  return store.saved;
}

export function listBlueprints(store) {
  const mine = store.saved.map((row) => ({
    name: row.name,
    blurb: `${row.entries.length} parts · saved ${new Date(row.savedAt).toLocaleDateString()}`,
    entries: row.entries,
    builtin: false,
  }));
  const builtins = BUILTIN_BLUEPRINTS.map((b) => ({
    name: b.name,
    blurb: b.blurb,
    entries: b.entries,
    builtin: true,
  }));
  return [...builtins, ...mine];
}

export function blueprintCount(store) {
  return BUILTIN_BLUEPRINTS.length + store.saved.length;
}

// Save the yard's current snapshot under a name. A name that already exists
// is overwritten (same rig, new version) instead of duplicating, and the
// shelf keeps at most MAX_SAVED player rigs — the oldest save drops off.
export function saveBlueprint(store, name, entries) {
  const cleanName = String(name ?? '').trim().slice(0, 40) || 'Untitled Rig';
  const clean = cleanBlueprintEntries(entries);
  if (clean.length === 0) return { ok: false, reason: 'nothing to save — the yard is empty' };
  const rows = readShelf().filter((row) => row.name !== cleanName);
  rows.unshift({ name: cleanName, entries: clean, savedAt: Date.now() });
  const kept = rows.slice(0, MAX_SAVED);
  const stored = writeShelf(kept);
  store.saved = kept;
  store.selected = cleanName;
  return { ok: true, stored, name: cleanName, parts: clean.length };
}

export function loadBlueprint(store, name) {
  const builtin = builtinBlueprintByName(name);
  if (builtin) {
    store.selected = name;
    return { ok: true, name, entries: cleanBlueprintEntries(builtin.entries) };
  }
  const row = readShelf().find((r) => r.name === name);
  if (!row) return { ok: false, reason: `no blueprint named "${name}"` };
  store.selected = name;
  return { ok: true, name, entries: cleanBlueprintEntries(row.entries) };
}

export function deleteBlueprint(store, name) {
  if (builtinBlueprintByName(name)) {
    return { ok: false, reason: 'built-in rigs cannot be deleted' };
  }
  const rows = readShelf().filter((row) => row.name !== name);
  if (rows.length === readShelf().length) {
    return { ok: false, reason: `no blueprint named "${name}"` };
  }
  writeShelf(rows);
  store.saved = rows;
  if (store.selected === name) store.selected = null;
  return { ok: true, name };
}

// The most recently saved player rig, or the Rocket Cart when the player
// has never saved one — so "load" always has something to load.
export function latestBlueprint(store) {
  if (store.saved.length > 0) return store.saved[0].name;
  return BUILTIN_BLUEPRINTS[0].name;
}

// ---- building a blueprint into the world ----

// Rebuild the yard from blueprint entries: clear the old rig, place every
// row through the same factory the player builds with, pin it (the yard is
// frozen while building), and hand the parts back for the builder's list.
// Returns how many rows placed and how many were skipped as invalid.
export function applyBlueprint(builder, entries) {
  const clean = cleanBlueprintEntries(entries);
  // Clear the old rig the same way CLEAR does: drop every player part.
  for (const part of [...builder.blueprint]) {
    for (const p of part.particles) p.dead = true;
    for (const s of part.sticks) s.dead = true;
  }
  builder.world.particles = builder.world.particles.filter((p) => !p.dead);
  builder.world.sticks = builder.world.sticks.filter((s) => !s.dead);
  builder.blueprint = [];
  let placed = 0;
  for (const entry of clean) {
    const part = buildPartByKind(builder.world, entry);
    if (!part) continue;
    for (const p of part.particles) pinParticle(p, true);
    builder.blueprint.push(part);
    placed += 1;
  }
  return { placed, skipped: entries.length - placed };
}

// A one-line summary of a snapshot, for the panel: how many parts, and of
// which kinds, so the player can tell rigs apart at a glance.
export function describeBlueprint(entries) {
  const clean = cleanBlueprintEntries(entries);
  if (clean.length === 0) return '0 parts — yard empty';
  const kinds = {};
  for (const e of clean) kinds[e.kind] = (kinds[e.kind] ?? 0) + 1;
  const top = Object.entries(kinds)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 3)
    .map(([kind, n]) => `${n} ${kind}`)
    .join(', ');
  return `${clean.length} parts (${top})`;
}
