// Salvage Yard — main.js: the game loop, the renderer, and all the wiring.
// Build in the yard, launch the rig down the ramp, and sell the scrap the
// crusher and the wrecking ball make of it. 11 materials, 7 powered parts,
// 18 contracts, a daily contract, combo x8, 5 ranks — plus blueprints to
// save a rig, three challenge modes, undo/redo, and a local leaderboard.
//
// Layout: scoring hooks first (the world calls back into the game), then
// modes (build / launch / reset), input, toolbar + buttons, HUD + contracts,
// the renderer (one draw function per kind), and the main loop last.

import { WORLD, COLORS, MATERIALS, CRUSHER_BOX } from './config.js';
import { createWorld, stepWorld } from './physics.js';
import { createBuilder, setTool, builderPointerDown, builderPointerMove, builderPointerUp, freezeYard, releaseYard, clearYard, snapshotBlueprint, rebuildFromBlueprint, TOOLS } from './builder.js';
import { buildYard, swingWreckingBall, createRunState, awardScrap, runFrame, maybeExplodeBarrel } from './simulation.js';
import { createProgress, checkContracts, countWorld, contractProgressText, contractList, dailyStatus, rankFor } from './contracts.js';
import { createEffects, burst, dustPuff, sparkBurst, floatText, addShake, updateEffects, drawEffects, thudRing, cheerBurst } from './effects.js';
import { createAudio, playClick, playClunk, playCrack, playBoom, playCoin, playLaunch, playWin, playGrind, playThud, toggleSound } from './audio.js';
import { SCENES } from './scenes.js';
import { createBlueprintStore, saveBlueprint, loadBlueprint, latestBlueprint, applyBlueprint, blueprintCount, describeBlueprint } from './blueprints.js';
import { createModeState, setMode, nextModeId, startModeRun, endModeRun, tickMode, modeStatusText, modeRunScore, modeVerdictText } from './modes.js';
import { createLeaderboard, recordScore, bestScore, boardLines, isBankableRun, runNoteFor } from './leaderboard.js';
import { createHistory, pushHistory, undoBuild, redoBuild, historyStatusText, checkpointBefore } from './history.js';

const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');

const world = createWorld();
const yard = buildYard(world);
const builder = createBuilder(world);
const run = createRunState();
const progress = createProgress();
const effects = createEffects();
const audio = createAudio();

const game = {
  world, builder, yard, run, progress, effects, audio,
  mode: 'build',
  snapshot: [],
  inCrusher: false,
  collapsed: false,
  flewOverCrusher: false,
  showContracts: false,
  maxStack: 0,
  draggingBall: false,
  lastGrindSound: 0,
  announceSlot: 0, // next free row for a CONTRACT DONE banner, so two ticks never share one
};

// ---- top-up systems: blueprints, challenge modes, undo/redo, leaderboard ----
// All four are plain state objects built once here and closed over by the
// panel + the keyboard below. None of them touches the physics loop.
const blueprintStore = createBlueprintStore();
const modeState = createModeState();
const buildHistory = createHistory();
const leaderboard = createLeaderboard();
game.blueprintStore = blueprintStore;
game.modeState = modeState;
game.buildHistory = buildHistory;
game.leaderboard = leaderboard;

let drumAngle = 0;

// ---- scoring hooks: the world calls back into the game ----

function nearBall(thing) {
  const bx = yard.ball.x, by = yard.ball.y;
  const x = thing.x ?? (thing.a.x + thing.b.x) / 2;
  const y = thing.y ?? (thing.a.y + thing.b.y) / 2;
  return Math.hypot(x - bx, y - by) < 160;
}

// A break pays scrap through the combo, shows the value where it happened,
// and counts toward the wrecking-ball contract when it happened near the ball.
function payForBreak(thing, cause) {
  const value = awardScrap(run, thing);
  progress.totalScrap += value;
  progress.dailyScrap += value;
  const x = thing.x ?? (thing.a.x + thing.b.x) / 2;
  const y = thing.y ?? (thing.a.y + thing.b.y) / 2;
  floatText(effects, x, y - 12, `+$${value}`, '#ffc53d');
  if (nearBall(thing)) run.ballBreaks += 1;
  return value;
}

world.onBreak = (stick, cause) => {
  payForBreak(stick, cause);
  burst(effects, (stick.a.x + stick.b.x) / 2, (stick.a.y + stick.b.y) / 2, {
    count: 10, colors: ['#b07a3f', '#7d8a96', '#d9c07a'], speed: 3,
  });
  playCrack(audio);
};

world.onDestroy = (p, cause) => {
  payForBreak(p, cause);
  progress.totalBreaks += 1;
  progress.dailyBreaks += 1;
  burst(effects, p.x, p.y, { count: 16, colors: [MATERIALS[p.mat]?.color ?? '#888888', '#ffc53d', '#ffffff'], speed: 4 });
  addShake(effects, 3);
  if (p.kind === 'barrel' && !p.exploded) {
    p.exploded = true;
    maybeExplodeBarrel(world, p, run, (x, y) => {
      burst(effects, x, y, { count: 30, colors: ['#ff7a1a', '#ffc53d', '#e5484d', '#5a5a5a'], speed: 8 });
      addShake(effects, 10);
      playBoom(audio);
    });
  } else if (cause === 'crusher') {
    sparkBurst(effects, p.x, p.y);
    playCoin(audio);
  } else {
    playCrack(audio);
  }
};

world.onImpact = (p, speed) => {
  if (speed < 4) return;
  dustPuff(effects, p.x, p.y + p.r * 0.6);
  if (speed > 7) {
    // One thud per particle per 150ms — substeps would otherwise drum.
    const now = performance.now();
    if (now - (p.lastImpact || 0) < 150) return;
    p.lastImpact = now;
    thudRing(effects, p.x, p.y + p.r);
    addShake(effects, Math.min(6, speed - 6));
    playThud(audio);
  }
};

builder.onBuild = () => playClunk(audio);

// ---- modes: build, launch, reset ----

function worldMassOfParts() {
  let m = 0;
  for (const p of world.particles) if (!p.dead && !p.fixed && !p.structural) m += p.mass;
  return Math.round(m);
}

function launch() {
  if (game.mode === 'run') return;
  game.snapshot = snapshotBlueprint(builder);
  // Mutate the one run object the world hooks already close over.
  Object.assign(run, createRunState(), {
    totalScrap: progress.totalScrap,
    launched: true,
    launchMass: worldMassOfParts(),
  });
  game.inCrusher = false;
  game.collapsed = false;
  game.flewOverCrusher = false;
  game.maxStack = 0;
  releaseYard(builder);
  world.running = true;
  game.mode = 'run';
  startModeRun(modeState, performance.now());
  playLaunch(audio);
  setModeUI();
}

function resetToBuild() {
  world.running = false;
  endModeRun(modeState, performance.now());
  game.mode = 'build';
  rebuildFromBlueprint(builder, game.snapshot);
  freezeYard(builder);
  Object.assign(run, createRunState());
  run.totalScrap = progress.totalScrap;
  setModeUI();
}

function quake() {
  swingWreckingBall(yard.ball, 1);
  addShake(effects, 8);
  playBoom(audio);
}

function setModeUI() {
  document.getElementById('btn-launch').textContent = game.mode === 'run' ? 'RUNNING…' : 'LAUNCH';
  document.getElementById('btn-launch').disabled = game.mode === 'run';
  document.getElementById('mode-label').textContent = game.mode === 'run' ? 'RUNNING — watch it break!' : 'BUILD MODE — drag parts into the yard';
}

// ---- input: canvas pointer ----

function canvasPos(evt) {
  const rect = canvas.getBoundingClientRect();
  return {
    x: (evt.clientX - rect.left) * (canvas.width / rect.width),
    y: (evt.clientY - rect.top) * (canvas.height / rect.height),
  };
}

canvas.addEventListener('pointerdown', (evt) => {
  ensureAudio();
  const { x, y } = canvasPos(evt);
  if (game.mode === 'run') {
    if (Math.hypot(x - yard.ball.x, y - yard.ball.y) < yard.ball.r + 14) {
      game.draggingBall = true;
      canvas.setPointerCapture(evt.pointerId);
    }
    return;
  }
  // Checkpoint BEFORE the build changes the yard, so U can undo this drag
  // or click in one step. A drag's pointerdown fires once per drag.
  checkpointBefore(buildHistory, builder, snapshotBlueprint);
  builderPointerDown(builder, x, y);
});

canvas.addEventListener('pointermove', (evt) => {
  const { x, y } = canvasPos(evt);
  if (game.draggingBall) {
    yard.ball.x = x;
    yard.ball.y = y;
    yard.ball.ox = x;
    yard.ball.oy = y;
    return;
  }
  builderPointerMove(builder, x, y);
});

canvas.addEventListener('pointerup', (evt) => {
  if (game.draggingBall) {
    game.draggingBall = false;
    return;
  }
  const { x, y } = canvasPos(evt);
  builderPointerUp(builder, x, y);
});

// Keyboard shortcuts: L launch, R rebuild, Q quake ball, C contracts,
// M sound, 1-9/0 pick a build tool. Same actions as the buttons.
document.addEventListener('keydown', (evt) => {
  const key = evt.key.toLowerCase();
  if (key === 'l') launch();
  else if (key === 'r') resetToBuild();
  else if (key === 'q') quake();
  else if (key === 'c') document.getElementById('btn-contracts').click();
  else if (key === 'm') document.getElementById('btn-sound').click();
  else if (key === 'b') saveCurrentBlueprint();
  else if (key === 'n') loadLatestBlueprint();
  else if (key === 'u') undoBuildStep();
  else if (key === 'y') redoBuildStep();
  else if (key === 't') cycleChallengeMode();
  else if (key === 'p') bankRunScore();
  else if (/^[0-9]$/.test(key)) {
    const idx = key === '0' ? 9 : Number(key) - 1;
    const tool = TOOLS[idx];
    if (tool) document.querySelector(`[data-tool="${tool.id}"]`)?.click();
  }
});

function ensureAudio() {
  // Creating the context on a gesture keeps the browser's autoplay rules happy.
  playClick(audio);
}

// ---- toolbar + buttons ----

const toolbar = document.getElementById('toolbar');
for (const tool of TOOLS) {
  const btn = document.createElement('button');
  btn.className = 'tool';
  btn.textContent = tool.label;
  btn.dataset.tool = tool.id;
  btn.title = tool.hint;
  btn.addEventListener('click', () => {
    setTool(builder, tool.id);
    document.querySelectorAll('.tool').forEach((b) => b.classList.toggle('active', b === btn));
    document.getElementById('hint').textContent = tool.hint;
    playClick(audio);
  });
  toolbar.appendChild(btn);
}
toolbar.querySelector('[data-tool="wood"]').classList.add('active');

document.getElementById('btn-launch').addEventListener('click', launch);
document.getElementById('btn-reset').addEventListener('click', resetToBuild);
document.getElementById('btn-quake').addEventListener('click', quake);
document.getElementById('btn-clear').addEventListener('click', () => { checkpointBefore(buildHistory, builder, snapshotBlueprint); clearYard(builder); playClick(audio); });
document.getElementById('btn-sound').addEventListener('click', (evt) => {
  const on = toggleSound(audio);
  evt.currentTarget.textContent = on ? 'SOUND ON' : 'SOUND OFF';
});
document.getElementById('btn-contracts').addEventListener('click', () => {
  game.showContracts = !game.showContracts;
  document.getElementById('contracts').classList.toggle('open', game.showContracts);
});

// ---- HUD + contracts panel ----

function updateHUD() {
  document.getElementById('hud-scrap').textContent = `$${Math.round(progress.totalScrap)}`;
  document.getElementById('hud-combo').textContent = `x${run.combo}`;
  document.getElementById('hud-combo').classList.toggle('hot', run.combo >= 4);
  const r = rankFor(progress.totalScrap);
  document.getElementById('hud-rank').textContent = r.rank.name;
  document.getElementById('hud-parts').textContent = `${countWorld(game).parts} parts`;
  document.getElementById('hud-run-scrap').textContent = `Run: $${Math.round(run.scrap)}`;
}

function renderContracts() {
  const list = document.getElementById('contract-list');
  list.innerHTML = '';
  const daily = dailyStatus(progress, game);
  const dRow = document.createElement('div');
  dRow.className = 'contract daily' + (daily.done ? ' done' : '');
  dRow.innerHTML = `<b>${daily.name}</b><span>${daily.goal}</span><i>${daily.done ? 'DONE' : `${daily.made} / ${daily.target} · +$${daily.bonus}`}</i>`;
  list.appendChild(dRow);
  for (const c of contractList()) {
    const row = document.createElement('div');
    const done = progress.done.has(c.id);
    row.className = 'contract' + (done ? ' done' : '');
    row.innerHTML = `<b>${c.name}</b><span>${c.goal}</span><i>${done ? 'DONE' : `${contractProgressText(c, progress, game)} · +$${c.bonus}`}</i>`;
    list.appendChild(row);
  }
}

// ---- renderer ----

function drawStick(s) {
  const mat = MATERIALS[s.mat] || MATERIALS.wood;
  ctx.strokeStyle = mat.edge;
  ctx.lineWidth = s.thickness + 2;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(s.a.x, s.a.y);
  ctx.lineTo(s.b.x, s.b.y);
  ctx.stroke();
  ctx.strokeStyle = mat.color;
  ctx.lineWidth = s.thickness;
  ctx.beginPath();
  ctx.moveTo(s.a.x, s.a.y);
  ctx.lineTo(s.b.x, s.b.y);
  ctx.stroke();
  if (s.kind === 'spring') {
    // A pale zig-zag down the spring's middle, so it reads as a coil.
    ctx.strokeStyle = '#fff3c4';
    ctx.lineWidth = 1.5;
    const mx = (s.a.x + s.b.x) / 2, my = (s.a.y + s.b.y) / 2;
    ctx.beginPath();
    ctx.moveTo(s.a.x, s.a.y);
    ctx.lineTo(mx, my);
    ctx.lineTo(s.b.x, s.b.y);
    ctx.stroke();
  }
  if (s.mat === 'glass') {
    // Glass catches the light: a faint white core over the pale pane.
    ctx.globalAlpha = 0.35;
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(s.a.x, s.a.y);
    ctx.lineTo(s.b.x, s.b.y);
    ctx.stroke();
    ctx.globalAlpha = 1;
  }
}

// One draw function per particle kind — the switch below is the only place
// that decides which one a particle gets.

function drawWheel(p) {
  ctx.fillStyle = '#2b2b2b';
  ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#ffc53d';
  ctx.beginPath(); ctx.arc(p.x, p.y, 6, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = '#f5f1e6';
  ctx.lineWidth = 3;
  ctx.beginPath();
  for (let i = 0; i < 3; i++) {
    const a = (world.time * 0.05 + (i * Math.PI * 2) / 3);
    ctx.moveTo(p.x, p.y);
    ctx.lineTo(p.x + Math.cos(a) * (p.r - 3), p.y + Math.sin(a) * (p.r - 3));
  }
  ctx.stroke();
}

function drawBalloon(p) {
  const mat = MATERIALS[p.mat] || MATERIALS.balloon;
  ctx.fillStyle = mat.color;
  ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,0.5)';
  ctx.beginPath(); ctx.arc(p.x - 7, p.y - 8, 6, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = mat.edge;
  ctx.lineWidth = 2;
  ctx.beginPath(); ctx.moveTo(p.x, p.y + p.r); ctx.lineTo(p.x, p.y + p.r + 16); ctx.stroke();
}

function drawBarrel(p) {
  const mat = MATERIALS[p.mat] || MATERIALS.barrel;
  ctx.fillStyle = mat.color;
  ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#ffc53d';
  ctx.fillRect(p.x - p.r, p.y - 4, p.r * 2, 8);
  ctx.fillStyle = '#1f2a33';
  ctx.font = 'bold 11px Verdana, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('TNT', p.x, p.y + 4);
}

function drawRocket(p) {
  const a = p.thrustAngle;
  ctx.save();
  ctx.translate(p.x, p.y);
  ctx.rotate(a + Math.PI / 2);
  ctx.fillStyle = '#e8e4da';
  ctx.beginPath();
  ctx.moveTo(0, -14); ctx.lineTo(9, 8); ctx.lineTo(-9, 8); ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#e5484d';
  ctx.beginPath(); ctx.moveTo(0, -14); ctx.lineTo(5, -4); ctx.lineTo(-5, -4); ctx.closePath(); ctx.fill();
  if (world.running && p.thrust) {
    ctx.fillStyle = '#ff7a1a';
    ctx.beginPath();
    ctx.moveTo(-5, 8); ctx.lineTo(0, 8 + 12 + Math.random() * 10); ctx.lineTo(5, 8); ctx.closePath(); ctx.fill();
  }
  ctx.restore();
}

function drawBall(p) {
  ctx.fillStyle = '#3a3a3a';
  ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#5a5a5a';
  ctx.beginPath(); ctx.arc(p.x - 8, p.y - 9, 9, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = '#ffc53d';
  ctx.lineWidth = 2;
  ctx.beginPath(); ctx.arc(p.x, p.y, p.r - 4, 0, Math.PI * 2); ctx.stroke();
}

function drawDrum(p) {
  ctx.fillStyle = '#4c5a66';
  ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#7d8a96';
  for (let i = 0; i < 8; i++) {
    const a = drumAngle + (i * Math.PI * 2) / 8;
    ctx.beginPath();
    ctx.moveTo(p.x + Math.cos(a) * (p.r - 6), p.y + Math.sin(a) * (p.r - 6));
    ctx.lineTo(p.x + Math.cos(a) * (p.r + 8), p.y + Math.sin(a) * (p.r + 8));
    ctx.lineTo(p.x + Math.cos(a + 0.3) * (p.r - 6), p.y + Math.sin(a + 0.3) * (p.r - 6));
    ctx.closePath(); ctx.fill();
  }
  ctx.fillStyle = '#1f2a33';
  ctx.beginPath(); ctx.arc(p.x, p.y, 10, 0, Math.PI * 2); ctx.fill();
}

function drawJoint(p) {
  // A plain joint / crate corner: a dark bolt with a coloured centre.
  const mat = MATERIALS[p.mat] || MATERIALS.wood;
  ctx.fillStyle = mat.edge;
  ctx.fillRect(p.x - 5, p.y - 5, 10, 10);
  ctx.fillStyle = mat.color;
  ctx.fillRect(p.x - 3, p.y - 3, 6, 6);
}

function drawParticle(p) {
  if (p.kind === 'wheel') return drawWheel(p);
  if (p.kind === 'balloon') return drawBalloon(p);
  if (p.kind === 'barrel') return drawBarrel(p);
  if (p.kind === 'rocket') return drawRocket(p);
  if (p.kind === 'skyballoon') return drawBalloon(p);
  if (p.kind === 'glider') return drawRocket(p);
  if (p.kind === 'ball') return drawBall(p);
  if (p.kind === 'drum') return drawDrum(p);
  if (p.kind === 'anchor') return; // the crane mast is drawn in the scenery
  return drawJoint(p);
}

// The yard itself: sky, distant warehouse silhouettes, zone labels, the
// kicker wedge, the ground, the crusher housing and the crane mast + jib.
function drawScenery() {
  ctx.fillStyle = COLORS.sky;
  ctx.fillRect(-20, -20, WORLD.width + 40, WORLD.height + 40);
  // Distant yard silhouettes: warehouse blocks with lit windows.
  ctx.fillStyle = '#e8d3a8';
  ctx.fillRect(60, 560, 180, 180);
  ctx.fillRect(300, 600, 120, 140);
  ctx.fillStyle = '#d9bf8f';
  ctx.fillRect(60, 560, 180, 14);
  ctx.fillRect(300, 600, 120, 12);
  ctx.fillStyle = '#8a6b45';
  for (const [wx, wy] of [[90, 600], [140, 600], [190, 600], [90, 650], [140, 650], [330, 630], [370, 630]]) {
    ctx.fillRect(wx, wy, 16, 20);
  }
  // Zone labels on the ground.
  ctx.font = 'bold 22px Verdana, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillStyle = 'rgba(93,69,38,0.55)';
  ctx.fillText('BUILD YARD', 395, WORLD.groundY + 34);
  ctx.fillText('LAUNCH RAMP', 880, WORLD.groundY + 34);
  // Kicker wedge that throws rigs airborne into the crusher.
  ctx.fillStyle = COLORS.groundTop;
  ctx.beginPath();
  ctx.moveTo(940, WORLD.groundY);
  ctx.lineTo(1000, WORLD.groundY - 42);
  ctx.lineTo(1000, WORLD.groundY);
  ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#5d4526';
  ctx.beginPath();
  ctx.moveTo(940, WORLD.groundY);
  ctx.lineTo(1000, WORLD.groundY - 42);
  ctx.lineTo(1000, WORLD.groundY - 36);
  ctx.lineTo(946, WORLD.groundY);
  ctx.closePath(); ctx.fill();
  // Ground, full width so the crusher sits on the same yard floor.
  ctx.fillStyle = COLORS.groundTop;
  ctx.fillRect(0, WORLD.groundY, WORLD.width, 60);
  ctx.fillStyle = COLORS.ground;
  ctx.fillRect(0, WORLD.groundY + 18, WORLD.width, 42);
  ctx.fillStyle = '#5d4526';
  ctx.fillRect(0, WORLD.groundY, WORLD.width, 4);
  // Crusher housing bar above the drums.
  ctx.fillStyle = '#3a4750';
  ctx.fillRect(1020, WORLD.groundY - 140, 230, 26);
  ctx.fillStyle = '#ffc53d';
  ctx.font = 'bold 16px Verdana, sans-serif';
  ctx.fillText('CRUSHER', 1135, WORLD.groundY - 122);
  // Crane mast + jib (the anchor hangs at 430,130).
  ctx.strokeStyle = '#3a4750';
  ctx.lineWidth = 10;
  ctx.beginPath(); ctx.moveTo(430, 130); ctx.lineTo(430, 16); ctx.stroke();
  ctx.lineWidth = 8;
  ctx.beginPath(); ctx.moveTo(380, 16); ctx.lineTo(560, 16); ctx.stroke();
  ctx.fillStyle = '#3a4750';
  ctx.font = 'bold 13px Verdana, sans-serif';
  ctx.textAlign = 'left';
  ctx.fillText('CRANE', 500, 36);
  ctx.textAlign = 'center';
  // Rope from crane to ball.
  ctx.strokeStyle = '#a68f4e';
  ctx.lineWidth = 3;
  ctx.beginPath(); ctx.moveTo(yard.anchor.x, yard.anchor.y); ctx.lineTo(yard.ball.x, yard.ball.y); ctx.stroke();
}

function drawDragPreview() {
  if (builder.dragStart && builder.dragNow) {
    ctx.strokeStyle = 'rgba(255,122,26,0.9)';
    ctx.lineWidth = 5;
    ctx.setLineDash([8, 6]);
    ctx.beginPath();
    ctx.moveTo(builder.dragStart.x, builder.dragStart.y);
    ctx.lineTo(builder.dragNow.x, builder.dragNow.y);
    ctx.stroke();
    ctx.setLineDash([]);
  }
  if (builder.weldFirst) {
    ctx.strokeStyle = '#ff7a1a';
    ctx.lineWidth = 3;
    ctx.beginPath(); ctx.arc(builder.weldFirst.x, builder.weldFirst.y, 14, 0, Math.PI * 2); ctx.stroke();
  }
}

function render() {
  ctx.save();
  ctx.translate(effects.shakeX, effects.shakeY);
  drawScenery();
  // Sticks then particles, so joints sit on top of their beams.
  for (const s of world.sticks) if (!s.dead) drawStick(s);
  for (const p of world.particles) if (!p.dead) drawParticle(p);
  drawDragPreview();
  drawEffects(ctx, effects);
  ctx.restore();
}

// ---- main loop ----

// The contract flags the run frame reads: a tall stack that toppled, a rig
// inside the crusher, a rig that flew over it. The collapse flag lives on
// the RUN state — that is what the contracts read — and on the game object
// for the scenes.
function checkRunFlags() {
  const counts = countWorld(game);
  game.maxStack = Math.max(game.maxStack, counts.stackHeight);
  if (game.maxStack >= 10 && counts.stackHeight <= game.maxStack - 4) {
    game.collapsed = true;
    run.collapsed = true;
  }
  game.inCrusher = world.particles.some((p) => !p.dead && !p.fixed && p.x > CRUSHER_BOX.x0 && p.x < CRUSHER_BOX.x1 && p.y > WORLD.groundY - CRUSHER_BOX.drop);
  game.flewOverCrusher = game.flewOverCrusher || world.particles.some((p) => !p.dead && !p.fixed && p.x > 1000 && p.x < 1250 && p.y < WORLD.groundY - CRUSHER_BOX.drop);
}

let lastHud = 0;
let lastContracts = 0;

function frame(now) {
  if (world.running) {
    runFrame(world, yard, run, {
      onGrind: (p) => {
        sparkBurst(effects, p.x, p.y);
        if (now - game.lastGrindSound > 400) {
          game.lastGrindSound = now;
          playGrind(audio);
        }
      },
      onFrame: () => {
        drumAngle += 0.12;
        checkRunFlags();
      },
    });
  }
  updateEffects(effects);
  render();
  if (now - lastHud > 120) {
    lastHud = now;
    updateHUD();
  }
  if (now - lastContracts > 500) {
    lastContracts = now;
    const modeEvents = tickMode(modeState, game, now);
    for (const ev of modeEvents) {
      if (ev.type === 'attack-done') {
        floatText(effects, 640, 150, modeVerdictText(modeState, game), '#4caf6d');
        cheerBurst(effects, 640, 150);
        playWin(audio);
        bankRunScore();
      } else if (ev.type === 'chain-link') {
        floatText(effects, 640, 150, `CHAIN x${ev.streak}: ${ev.contract}`, '#4caf6d');
        playCoin(audio);
      } else if (ev.type === 'chain-broken') {
        floatText(effects, 640, 150, `CHAIN BROKEN AT x${ev.streak}`, '#e5484d');
        playCrack(audio);
      } else if (ev.type === 'chain-won') {
        floatText(effects, 640, 150, 'CHAIN COMPLETE!', '#4caf6d');
        cheerBurst(effects, 640, 150);
        playWin(audio);
        bankRunScore();
      }
    }
    refreshTopUpPanel();
    const done = checkContracts(progress, game);
    done.forEach((c) => {
      // Each completion takes the next free banner row — a later tick never
      // reuses a row an earlier tick already filled.
      const bannerY = 150 + game.announceSlot * 28;
      game.announceSlot += 1;
      floatText(effects, 640, bannerY, `CONTRACT DONE: ${c.name} +$${c.bonus}`, '#4caf6d');
      cheerBurst(effects, 640, 150);
      playWin(audio);
    });
    renderContracts();
  }
  requestAnimationFrame(frame);
}

// ---- top-up actions: blueprints, undo/redo, modes, leaderboard ----
// Each one is a small verb the keyboard and the panel both call, so a key
// and a button can never disagree about what an action does.

function saveCurrentBlueprint() {
  if (game.mode === 'run') return;
  const snap = snapshotBlueprint(builder);
  if (snap.length === 0) {
    floatText(effects, 640, 120, 'NOTHING TO SAVE — BUILD A RIG FIRST', '#e5484d');
    return;
  }
  const name = window.prompt('Name this rig:', `Rig ${blueprintStore.saved.length + 1}`);
  if (name === null) return;
  const res = saveBlueprint(blueprintStore, name, snap);
  if (res.ok) {
    floatText(effects, 640, 120, `RIG SAVED: ${res.name} (${res.parts} parts)`, '#4caf6d');
    playCoin(audio);
  }
  refreshTopUpPanel();
}

function loadLatestBlueprint() {
  if (game.mode === 'run') return;
  checkpointBefore(buildHistory, builder, snapshotBlueprint);
  const name = latestBlueprint(blueprintStore);
  const res = loadBlueprint(blueprintStore, name);
  if (!res.ok) {
    floatText(effects, 640, 120, res.reason.toUpperCase(), '#e5484d');
    return;
  }
  const placed = applyBlueprint(builder, res.entries);
  floatText(effects, 640, 120, `LOADED ${res.name} — ${placed.placed} parts`, '#4caf6d');
  playClick(audio);
  refreshTopUpPanel();
}

function undoBuildStep() {
  if (game.mode === 'run') return;
  const snap = undoBuild(buildHistory, builder, snapshotBlueprint, rebuildFromBlueprint);
  if (snap === null) {
    floatText(effects, 640, 120, 'NOTHING TO UNDO', '#e5484d');
    return;
  }
  playClick(audio);
  refreshTopUpPanel();
}

function redoBuildStep() {
  if (game.mode === 'run') return;
  const snap = redoBuild(buildHistory, builder, snapshotBlueprint, rebuildFromBlueprint);
  if (snap === null) {
    floatText(effects, 640, 120, 'NOTHING TO REDO', '#e5484d');
    return;
  }
  playClick(audio);
  refreshTopUpPanel();
}

function cycleChallengeMode() {
  const next = nextModeId(modeState.id);
  setMode(modeState, next, game);
  floatText(effects, 640, 120, `MODE: ${modeState.id.toUpperCase()}`, '#ffc53d');
  playClick(audio);
  refreshTopUpPanel();
}

// Bank the run just finished on the local leaderboard. Free Play banks its
// run scrap; Time Attack and Chain bank their mode score. A run that did
// nothing banks nothing — the table is a trophy shelf, not a log.
function bankRunScore() {
  const score = modeState.id === 'free' ? Math.round(run.scrap) : modeRunScore(modeState, game);
  if (!isBankableRun(modeState.id, score, run.scrap)) {
    floatText(effects, 640, 120, 'NOTHING TO BANK — LAUNCH A RIG FIRST', '#e5484d');
    return;
  }
  const res = recordScore(leaderboard, {
    score,
    mode: modeState.id,
    runScrap: Math.round(run.scrap),
    bestCombo: run.bestCombo,
    contractsDone: progress.done.size,
    note: runNoteFor(modeState.id, game),
  });
  if (res.rank !== null) {
    floatText(effects, 640, 120, `BANKED #${res.rank} — ${score} PTS`, '#4caf6d');
    cheerBurst(effects, 640, 150);
    playWin(audio);
  } else {
    floatText(effects, 640, 120, `${score} PTS — NOT IN THE TOP 10`, '#ffc53d');
  }
  refreshTopUpPanel();
}

// ---- top-up panel: mode, blueprints, undo, best score, in one place ----
// The panel is built by JavaScript (no index.html change): a small overlay
// in the stage's corner with four live lines and six buttons, so the new
// systems are visible in every screenshot and reachable by mouse as well
// as by keyboard.

function mountTopUpPanel() {
  const stage = document.getElementById('stage');
  if (!stage || document.getElementById('topup-panel')) return;
  const panel = document.createElement('div');
  panel.id = 'topup-panel';
  panel.innerHTML =
    '<div class="topup-title">YARD EXTRAS</div>' +
    '<div class="topup-line" id="topup-mode">FREE PLAY</div>' +
    '<div class="topup-line" id="topup-history">Undo: nothing to undo yet</div>' +
    '<div class="topup-line" id="topup-blueprints">Blueprints: 3 rigs</div>' +
    '<div class="topup-line" id="topup-best">Best run: —</div>' +
    '<div class="topup-buttons">' +
    '<button type="button" id="topup-save">SAVE RIG</button>' +
    '<button type="button" id="topup-load">LOAD RIG</button>' +
    '<button type="button" id="topup-undo">UNDO</button>' +
    '<button type="button" id="topup-redo">REDO</button>' +
    '<button type="button" id="topup-mode-btn">MODE</button>' +
    '<button type="button" id="topup-bank">BANK SCORE</button>' +
    '</div>';
  stage.appendChild(panel);
  document.getElementById('topup-save').addEventListener('click', saveCurrentBlueprint);
  document.getElementById('topup-load').addEventListener('click', loadLatestBlueprint);
  document.getElementById('topup-undo').addEventListener('click', undoBuildStep);
  document.getElementById('topup-redo').addEventListener('click', redoBuildStep);
  document.getElementById('topup-mode-btn').addEventListener('click', cycleChallengeMode);
  document.getElementById('topup-bank').addEventListener('click', bankRunScore);
  refreshTopUpPanel();
}

function refreshTopUpPanel() {
  const modeEl = document.getElementById('topup-mode');
  if (!modeEl) return;
  modeEl.textContent = modeStatusText(modeState, game, performance.now());
  document.getElementById('topup-history').textContent = historyStatusText(buildHistory);
  const snap = snapshotBlueprint(builder);
  const rigs = blueprintCount(blueprintStore);
  document.getElementById('topup-blueprints').textContent =
    `Blueprints: ${rigs} rigs · yard now: ${describeBlueprint(snap)}`;
  const best = bestScore(leaderboard);
  document.getElementById('topup-best').textContent = best
    ? `Best run: ${best.score} pts (${best.mode}, $${best.runScrap} scrap)`
    : 'Best run: — launch a rig, then BANK SCORE';
}

// ---- staged screenshot scenes (?scene=crash|build|crusher|yard|storm|bridge) ----

const params = new URLSearchParams(window.location.search);
const sceneName = params.get('scene');
if (sceneName && SCENES[sceneName]) {
  SCENES[sceneName](game);
  run.comboTimer = performance.now();
  game.mode = world.running ? 'run' : 'build';
  document.getElementById('contracts').classList.toggle('open', game.showContracts);
  setModeUI();
}

setModeUI();
mountTopUpPanel();
updateHUD();
renderContracts();
requestAnimationFrame(frame);
