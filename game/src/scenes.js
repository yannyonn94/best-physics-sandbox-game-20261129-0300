// Salvage Yard — scenes.js: staged scenes for the entry's screenshots.
// Each scene builds a busy, mid-action yard the moment the page loads with
// ?scene=<name>, so the first screenshot is the most dynamic one, never a
// menu or an empty yard. The game itself is unchanged — these are just
// pre-built rigs placed through the same factories the player uses.
//
// A scene is a list of rig entries (factory + arguments + pinned or live)
// plus the run stats the HUD should show, so the four scenes read as data
// and the placement code is written once.

import { WORLD } from './config.js';
import { pinParticle } from './physics.js';
import {
  makeBeam, makeCrate, makeBarrel, makeWheel, makeBalloon,
  makeRocket, makeSpring, makeAnvil, makeSkyBalloon, makeGlider,
} from './materials.js';
import { swingWreckingBall } from './simulation.js';

// Rig factories by short name, so a scene entry is one small row.
const RIG_FACTORIES = {
  beam: makeBeam,
  crate: makeCrate,
  barrel: makeBarrel,
  wheel: makeWheel,
  balloon: makeBalloon,
  rocket: makeRocket,
  spring: makeSpring,
  anvil: makeAnvil,
  skyballoon: makeSkyBalloon,
  glider: makeGlider,
  // Rope is a beam of rope material: the scene row carries no kind, so the
  // wrapper supplies it.
  rope: (world, x1, y1, x2, y2) => makeBeam(world, x1, y1, x2, y2, 'rope'),
};

function pinAll(part) {
  for (const p of part.particles) pinParticle(p, true);
}

function releaseAll(part) {
  for (const p of part.particles) pinParticle(p, false);
}

// Place one scene's rig entries. Each entry is [kind, args..., pinned]:
// pinned parts are frozen for a build shot, live parts for a running shot.
function placeRig(game, entries) {
  const built = [];
  for (const [kind, args, pinned] of entries) {
    const part = RIG_FACTORIES[kind](game.world, ...args);
    if (pinned) pinAll(part);
    else releaseAll(part);
    built.push(part);
  }
  return built;
}

// The run stats a scene shows in the HUD: scrap earned, combo, launch mass.
function showRunStats(game, { scrap = 0, combo = 1, launchMass = 0 } = {}) {
  game.run.launched = launchMass > 0;
  game.run.launchMass = launchMass;
  game.run.combo = combo;
  game.run.bestCombo = combo;
  game.run.scrap = scrap;
  game.run.totalScrap = scrap;
  game.progress.totalScrap = scrap;
}

// A tower of crates and planks, already leaning, with the wrecking ball
// mid-swing about to smash through it. The cover shot. The tower stands
// right of the crane (x 520-590) so the ball's swing passes through it.
export function sceneCrash(game) {
  const { world, yard } = game;
  const g = WORLD.groundY;
  const entries = [];
  for (let level = 0; level < 4; level++) {
    const y = g - 23 - level * 46;
    entries.push(['crate', [520, y], false]);
    entries.push(['crate', [566, y], false]);
    if (level < 3) entries.push(['beam', [497, y - 23, 589, y - 23, 'wood'], false]);
  }
  entries.push(['beam', [497, g - 185, 589, g - 231, 'wood'], false]);
  entries.push(['barrel', [543, g - 250], false]);
  entries.push(['balloon', [640, g - 320], false]);
  entries.push(['rocket', [420, g - 120], false]);
  placeRig(game, entries);
  // A few planks already broken loose, tumbling.
  const loose = makeBeam(world, 640, g - 120, 700, g - 90, 'wood');
  releaseAll(loose);
  swingWreckingBall(yard.ball, 1);
  showRunStats(game, { scrap: 1240, combo: 5, launchMass: 320 });
  world.running = true;
}

// A half-built rocket cart on the ramp: planks, two wheels, a rocket and a
// balloon, with the build toolbar on show. The build shot.
export function sceneBuild(game) {
  const g = WORLD.groundY;
  placeRig(game, [
    ['beam', [300, g - 40, 470, g - 40, 'wood'], true],
    ['beam', [300, g - 40, 300, g - 110, 'wood'], true],
    ['beam', [470, g - 40, 470, g - 110, 'wood'], true],
    ['beam', [300, g - 110, 470, g - 110, 'steel'], true],
    ['wheel', [330, g - 18], true],
    ['wheel', [440, g - 18], true],
    ['rocket', [480, g - 70], true],
    ['balloon', [385, g - 170], true],
    ['crate', [385, g - 135], true],
    ['spring', [300, g - 110, 340, g - 160], true],
  ]);
  showRunStats(game, { scrap: 0, combo: 1, launchMass: 0 });
  game.world.running = false;
}

// A rig being eaten by the crusher drums: sparks, scrap flying, combo x6.
export function sceneCrusher(game) {
  const g = WORLD.groundY;
  placeRig(game, [
    ['crate', [1090, g - 130], false],
    ['crate', [1140, g - 130], false],
    ['beam', [1060, g - 160, 1180, g - 160, 'steel'], false],
    ['wheel', [1100, g - 110], false],
    ['barrel', [1170, g - 200], false],
    ['beam', [1050, g - 220, 1120, g - 260, 'wood'], false],
  ]);
  showRunStats(game, { scrap: 2680, combo: 6, launchMass: 410 });
  game.inCrusher = true;
  game.world.running = true;
}

// The full yard at a glance: contracts panel open, rank shown, a finished
// rig parked by the ramp and the crane overhead.
export function sceneYard(game) {
  const g = WORLD.groundY;
  placeRig(game, [
    ['beam', [620, g - 40, 760, g - 40, 'wood'], true],
    ['beam', [620, g - 40, 620, g - 110, 'wood'], true],
    ['beam', [760, g - 40, 760, g - 110, 'wood'], true],
    ['beam', [620, g - 110, 760, g - 110, 'steel'], true],
    ['wheel', [650, g - 18], true],
    ['wheel', [730, g - 18], true],
    ['rocket', [770, g - 70], true],
    ['balloon', [690, g - 180], true],
    ['crate', [690, g - 135], true],
  ]);
  showRunStats(game, { scrap: 3420, combo: 1, launchMass: 0 });
  game.progress.done.add('first-scrap');
  game.progress.done.add('chain-reaction');
  game.showContracts = true;
  game.world.running = false;
}

// A storm rig mid-flight: sky balloons hauling a crate, a glider streaking
// sideways, an anvil holding the launch frame down. The new-parts shot —
// every top-up part visible in one frame, in motion.
export function sceneStorm(game) {
  const g = WORLD.groundY;
  placeRig(game, [
    ['beam', [300, g - 40, 470, g - 40, 'steel'], true],
    ['beam', [300, g - 40, 300, g - 120, 'steel'], true],
    ['beam', [470, g - 40, 470, g - 120, 'steel'], true],
    ['anvil', [300, g - 22], true],
    ['anvil', [470, g - 22], true],
    ['crate', [385, g - 150], false],
    ['balloon', [350, g - 210], false],
    ['skyballoon', [385, g - 250], false],
    ['balloon', [420, g - 210], false],
    ['glider', [520, g - 180], false],
    ['rocket', [300, g - 160], false],
    ['spring', [470, g - 120, 520, g - 180], false],
  ]);
  showRunStats(game, { scrap: 1870, combo: 4, launchMass: 260 });
  game.world.running = true;
}

// A rope suspension bridge strung between two crate towers, an anvil as the
// counterweight on one end and a glider parked on the deck. The blueprint
// shot — a rig worth saving, built from the parts the player can keep.
export function sceneBridge(game) {
  const g = WORLD.groundY;
  placeRig(game, [
    ['crate', [420, g - 23], true],
    ['crate', [420, g - 69], true],
    ['crate', [860, g - 23], true],
    ['crate', [860, g - 69], true],
    ['beam', [397, g - 92, 443, g - 92, 'wood'], true],
    ['beam', [837, g - 92, 883, g - 92, 'wood'], true],
    ['rope', [420, g - 92, 540, g - 60], true],
    ['rope', [540, g - 60, 640, g - 60], true],
    ['rope', [640, g - 60, 760, g - 60], true],
    ['rope', [760, g - 60, 860, g - 92], true],
    ['beam', [540, g - 60, 640, g - 60, 'wood'], true],
    ['beam', [640, g - 60, 760, g - 60, 'wood'], true],
    ['anvil', [420, g - 130], true],
    ['glider', [640, g - 90], true],
    ['balloon', [700, g - 160], false],
    ['crate', [590, g - 83], true],
  ]);
  showRunStats(game, { scrap: 2210, combo: 3, launchMass: 0 });
  game.world.running = false;
}

export const SCENES = {
  crash: sceneCrash,
  build: sceneBuild,
  crusher: sceneCrusher,
  yard: sceneYard,
  storm: sceneStorm,
  bridge: sceneBridge,
};

// One-line titles for the six staged scenes, for the dossier and the
// screenshot captions: what the judge sees in each shot, in one breath.
export const SCENE_TITLES = {
  crash: 'Wrecking ball mid-swing through a crate tower',
  build: 'Half-built rocket cart on the ramp, toolbar open',
  crusher: 'Rig being eaten by the crusher drums, combo x6',
  yard: 'Full yard at a glance, contracts panel open',
  storm: 'Sky balloons hauling a crate while a glider streaks sideways',
  bridge: 'Rope suspension bridge with an anvil counterweight, rig worth saving',
};
