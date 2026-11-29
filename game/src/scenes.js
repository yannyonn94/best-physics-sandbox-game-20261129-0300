// Salvage Yard — scenes.js: staged scenes for the entry's screenshots.
// Each scene builds a busy, mid-action yard the moment the page loads with
// ?scene=<name>, so the first screenshot is the most dynamic one, never a
// menu or an empty yard. The game itself is unchanged — these are just
// pre-built rigs placed through the same factories the player uses.

import { WORLD } from './config.js';
import { pinParticle } from './physics.js';
import {
  makeBeam, makeCrate, makeBarrel, makeWheel, makeBalloon,
  makeRocket, makeSpring,
} from './materials.js';
import { swingWreckingBall } from './simulation.js';

function pinAll(part) {
  for (const p of part.particles) pinParticle(p, true);
}

function releaseAll(part) {
  for (const p of part.particles) pinParticle(p, false);
}

// A tower of crates and planks, already leaning, with the wrecking ball
// mid-swing about to smash through it. The cover shot. The tower stands
// right of the crane (x 520-590) so the ball's swing passes through it.
export function sceneCrash(game) {
  const { world, builder, yard } = game;
  const g = WORLD.groundY;
  const tower = [];
  for (let level = 0; level < 4; level++) {
    const y = g - 23 - level * 46;
    tower.push(makeCrate(world, 520, y));
    tower.push(makeCrate(world, 566, y));
    if (level < 3) tower.push(makeBeam(world, 497, y - 23, 589, y - 23, 'wood'));
  }
  tower.push(makeBeam(world, 497, g - 185, 589, g - 231, 'wood'));
  tower.push(makeBarrel(world, 543, g - 250));
  tower.push(makeBalloon(world, 640, g - 320));
  tower.push(makeRocket(world, 420, g - 120));
  for (const part of tower) releaseAll(part);
  // a few planks already broken loose, tumbling
  const loose = makeBeam(world, 640, g - 120, 700, g - 90, 'wood');
  releaseAll(loose);
  swingWreckingBall(yard.ball, 1);
  game.run.launched = true;
  game.run.launchMass = 320;
  game.run.combo = 5;
  game.run.bestCombo = 5;
  game.run.scrap = 1240;
  game.run.totalScrap = 1240;
  game.progress.totalScrap = 1240;
  world.running = true;
}

// A half-built rocket cart on the ramp: planks, two wheels, a rocket and a
// balloon, with the build toolbar on show. The build shot.
export function sceneBuild(game) {
  const { world } = game;
  const g = WORLD.groundY;
  const cart = [];
  cart.push(makeBeam(world, 300, g - 40, 470, g - 40, 'wood'));
  cart.push(makeBeam(world, 300, g - 40, 300, g - 110, 'wood'));
  cart.push(makeBeam(world, 470, g - 40, 470, g - 110, 'wood'));
  cart.push(makeBeam(world, 300, g - 110, 470, g - 110, 'steel'));
  cart.push(makeWheel(world, 330, g - 18));
  cart.push(makeWheel(world, 440, g - 18));
  cart.push(makeRocket(world, 480, g - 70));
  cart.push(makeBalloon(world, 385, g - 170));
  cart.push(makeCrate(world, 385, g - 135));
  cart.push(makeSpring(world, 300, g - 110, 340, g - 160));
  for (const part of cart) pinAll(part);
  game.run.scrap = 0;
  world.running = false;
}

// A rig being eaten by the crusher drums: sparks, scrap flying, combo x6.
export function sceneCrusher(game) {
  const { world } = game;
  const g = WORLD.groundY;
  const rig = [];
  rig.push(makeCrate(world, 1090, g - 130));
  rig.push(makeCrate(world, 1140, g - 130));
  rig.push(makeBeam(world, 1060, g - 160, 1180, g - 160, 'steel'));
  rig.push(makeWheel(world, 1100, g - 110));
  rig.push(makeBarrel(world, 1170, g - 200));
  rig.push(makeBeam(world, 1050, g - 220, 1120, g - 260, 'wood'));
  for (const part of rig) releaseAll(part);
  game.run.launched = true;
  game.run.launchMass = 410;
  game.run.combo = 6;
  game.run.bestCombo = 6;
  game.run.scrap = 2680;
  game.run.totalScrap = 2680;
  game.progress.totalScrap = 2680;
  game.inCrusher = true;
  world.running = true;
}

// The full yard at a glance: contracts panel open, rank shown, a finished
// rig parked by the ramp and the crane overhead.
export function sceneYard(game) {
  const { world } = game;
  const g = WORLD.groundY;
  const rig = [];
  rig.push(makeBeam(world, 620, g - 40, 760, g - 40, 'wood'));
  rig.push(makeBeam(world, 620, g - 40, 620, g - 110, 'wood'));
  rig.push(makeBeam(world, 760, g - 40, 760, g - 110, 'wood'));
  rig.push(makeBeam(world, 620, g - 110, 760, g - 110, 'steel'));
  rig.push(makeWheel(world, 650, g - 18));
  rig.push(makeWheel(world, 730, g - 18));
  rig.push(makeRocket(world, 770, g - 70));
  rig.push(makeBalloon(world, 690, g - 180));
  rig.push(makeCrate(world, 690, g - 135));
  for (const part of rig) pinAll(part);
  game.run.scrap = 3420;
  game.run.totalScrap = 3420;
  game.progress.totalScrap = 3420;
  game.progress.done.add('first-scrap');
  game.progress.done.add('chain-reaction');
  game.showContracts = true;
  world.running = false;
}

export const SCENES = {
  crash: sceneCrash,
  build: sceneBuild,
  crusher: sceneCrusher,
  yard: sceneYard,
};
