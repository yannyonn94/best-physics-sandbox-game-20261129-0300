// Salvage Yard — main.js: the game loop, the renderer, and all the wiring.
// Build in the yard, launch the rig down the ramp, and sell the scrap the
// crusher and the wrecking ball make of it. 8 materials, 5 powered parts,
// 12 contracts, a daily contract, combo x8, 5 ranks.

import { WORLD, COLORS, MATERIALS } from './config.js';
import { createWorld, stepWorld, pinParticle, nearestParticle, particleSpeed } from './physics.js';
import { createBuilder, setTool, builderPointerDown, builderPointerMove, builderPointerUp, freezeYard, releaseYard, clearYard, snapshotBlueprint, rebuildFromBlueprint, TOOLS } from './builder.js';
import { buildYard, swingWreckingBall, createRunState, awardScrap, runFrame, maybeExplodeBarrel, grindCrusher } from './simulation.js';
import { createProgress, checkContracts, countWorld, contractProgressText, contractList, dailyStatus, rankFor } from './contracts.js';
import { createEffects, burst, dustPuff, sparkBurst, floatText, addShake, updateEffects, drawEffects, thudRing } from './effects.js';
import { createAudio, playClick, playClunk, playCrack, playBoom, playCoin, playLaunch, playWin, playGrind, toggleSound } from './audio.js';
import { SCENES } from './scenes.js';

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
};

let drumAngle = 0;

// ---- scoring hooks: the world calls back into the game ----

world.onBreak = (stick, cause) => {
  const value = awardScrap(run, stick);
  progress.totalScrap += value;
  progress.dailyScrap += value;
  burst(effects, (stick.a.x + stick.b.x) / 2, (stick.a.y + stick.b.y) / 2, {
    count: 10, colors: ['#b07a3f', '#7d8a96', '#d9c07a'], speed: 3,
  });
  floatText(effects, (stick.a.x + stick.b.x) / 2, (stick.a.y + stick.b.y) / 2 - 10, `+$${value}`, '#ffc53d');
  playCrack(audio);
  if (nearBall(stick)) run.ballBreaks += 1;
};

world.onDestroy = (p, cause) => {
  const value = awardScrap(run, p);
  progress.totalScrap += value;
  progress.totalBreaks += 1;
  progress.dailyBreaks += 1;
  progress.dailyScrap += value;
  burst(effects, p.x, p.y, { count: 16, colors: [MATERIALS[p.mat]?.color ?? '#888888', '#ffc53d', '#ffffff'], speed: 4 });
  floatText(effects, p.x, p.y - 14, `+$${value}`, '#ffc53d');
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
  } else {
    playCrack(audio);
  }
  if (nearBall(p)) run.ballBreaks += 1;
  if (cause === 'crusher') playCoin(audio);
};

function nearBall(thing) {
  const bx = yard.ball.x, by = yard.ball.y;
  const x = thing.x ?? (thing.a.x + thing.b.x) / 2;
  const y = thing.y ?? (thing.a.y + thing.b.y) / 2;
  return Math.hypot(x - bx, y - by) < 160;
}

world.onImpact = (p, speed) => {
  if (speed < 4) return;
  dustPuff(effects, p.x, p.y + p.r * 0.6);
  if (speed > 7) {
    // one thud per particle per 150ms — substeps would otherwise drum
    const now = performance.now();
    if (now - (p.lastImpact || 0) < 150) return;
    p.lastImpact = now;
    thudRing(effects, p.x, p.y + p.r);
    addShake(effects, Math.min(6, speed - 6));
    playClunk(audio);
  }
};

builder.onBuild = () => playClunk(audio);

// ---- modes: build, launch, reset ----

function launch() {
  if (game.mode === 'run') return;
  game.snapshot = snapshotBlueprint(builder);
  // mutate the one run object the world hooks already close over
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
  playLaunch(audio);
  setModeUI();
}

function worldMassOfParts() {
  let m = 0;
  for (const p of world.particles) if (!p.dead && !p.fixed && !p.structural) m += p.mass;
  return Math.round(m);
}

function resetToBuild() {
  world.running = false;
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

function ensureAudio() {
  // creating the context on a gesture keeps the browser's autoplay rules happy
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
document.getElementById('btn-clear').addEventListener('click', () => { clearYard(builder); playClick(audio); });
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
  const daily = dailyStatus(progress);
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

function drawParticle(p) {
  const mat = MATERIALS[p.mat] || MATERIALS.wood;
  if (p.kind === 'wheel') {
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
    return;
  }
  if (p.kind === 'balloon') {
    ctx.fillStyle = mat.color;
    ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.5)';
    ctx.beginPath(); ctx.arc(p.x - 7, p.y - 8, 6, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = mat.edge;
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(p.x, p.y + p.r); ctx.lineTo(p.x, p.y + p.r + 16); ctx.stroke();
    return;
  }
  if (p.kind === 'barrel') {
    ctx.fillStyle = mat.color;
    ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#ffc53d';
    ctx.fillRect(p.x - p.r, p.y - 4, p.r * 2, 8);
    ctx.fillStyle = '#1f2a33';
    ctx.font = 'bold 11px Verdana, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('TNT', p.x, p.y + 4);
    return;
  }
  if (p.kind === 'rocket') {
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
    return;
  }
  if (p.kind === 'ball') {
    ctx.fillStyle = '#3a3a3a';
    ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#5a5a5a';
    ctx.beginPath(); ctx.arc(p.x - 8, p.y - 9, 9, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = '#ffc53d';
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(p.x, p.y, p.r - 4, 0, Math.PI * 2); ctx.stroke();
    return;
  }
  if (p.kind === 'drum') {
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
    return;
  }
  if (p.kind === 'anchor') return;
  // plain joint / crate corner
  ctx.fillStyle = mat.edge;
  ctx.fillRect(p.x - 5, p.y - 5, 10, 10);
  ctx.fillStyle = mat.color;
  ctx.fillRect(p.x - 3, p.y - 3, 6, 6);
}

function render() {
  ctx.save();
  ctx.translate(effects.shakeX, effects.shakeY);
  // sky + ground, flat colours
  ctx.fillStyle = COLORS.sky;
  ctx.fillRect(-20, -20, WORLD.width + 40, WORLD.height + 40);
  // distant yard silhouettes: warehouse blocks with lit windows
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
  // zone labels on the ground
  ctx.font = 'bold 22px Verdana, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillStyle = 'rgba(93,69,38,0.55)';
  ctx.fillText('BUILD YARD', 395, WORLD.groundY + 34);
  ctx.fillText('LAUNCH RAMP', 880, WORLD.groundY + 34);
  // kicker wedge that throws rigs airborne into the crusher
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
  // ground, full width so the crusher sits on the same yard floor
  ctx.fillStyle = COLORS.groundTop;
  ctx.fillRect(0, WORLD.groundY, WORLD.width, 60);
  ctx.fillStyle = COLORS.ground;
  ctx.fillRect(0, WORLD.groundY + 18, WORLD.width, 42);
  ctx.fillStyle = '#5d4526';
  ctx.fillRect(0, WORLD.groundY, WORLD.width, 4);
  // crusher housing bar above the drums
  ctx.fillStyle = '#3a4750';
  ctx.fillRect(1020, WORLD.groundY - 140, 230, 26);
  ctx.fillStyle = '#ffc53d';
  ctx.font = 'bold 16px Verdana, sans-serif';
  ctx.fillText('CRUSHER', 1135, WORLD.groundY - 122);
  // crane mast + jib (the anchor hangs at 430,130)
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
  // rope from crane to ball
  ctx.strokeStyle = '#a68f4e';
  ctx.lineWidth = 3;
  ctx.beginPath(); ctx.moveTo(yard.anchor.x, yard.anchor.y); ctx.lineTo(yard.ball.x, yard.ball.y); ctx.stroke();
  // sticks then particles
  for (const s of world.sticks) if (!s.dead) drawStick(s);
  for (const p of world.particles) if (!p.dead) drawParticle(p);
  // drag preview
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
  drawEffects(ctx, effects);
  ctx.restore();
}

// ---- main loop ----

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
      onBoom: (x, y) => {},
      onFrame: () => {
        drumAngle += 0.12;
        // flags the contracts read
        const counts = countWorld(game);
        game.maxStack = Math.max(game.maxStack, counts.stackHeight);
        if (game.maxStack >= 10 && counts.stackHeight <= game.maxStack - 4) game.collapsed = true;
        game.inCrusher = world.particles.some((p) => !p.dead && !p.fixed && p.x > 1030 && p.x < 1240 && p.y > WORLD.groundY - 260);
        game.flewOverCrusher = game.flewOverCrusher || world.particles.some((p) => !p.dead && !p.fixed && p.x > 1000 && p.x < 1250 && p.y < WORLD.groundY - 260);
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
    const done = checkContracts(progress, game);
    done.forEach((c, i) => {
      floatText(effects, 640, 180 + i * 30, `CONTRACT DONE: ${c.name} +$${c.bonus}`, '#4caf6d');
      playWin(audio);
    });
    renderContracts();
  }
  requestAnimationFrame(frame);
}

// ---- staged screenshot scenes (?scene=crash|build|crusher|yard) ----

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
updateHUD();
renderContracts();
requestAnimationFrame(frame);
