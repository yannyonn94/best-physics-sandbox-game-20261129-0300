// Salvage Yard — effects.js: dust, sparks, debris and floating score text.
// No image assets: every effect is drawn from the palette, so the game stays
// a handful of flat files and loads nothing over the network.
//
// One generic spawner sits underneath every named effect: a burst is a
// count, a palette, a speed and a gravity, and the named effects are just
// the yard's favourite recipes for it.

export function createEffects() {
  return {
    particles: [],
    texts: [],
    shake: 0,
    shakeX: 0,
    shakeY: 0,
  };
}

// The particle budget: effects are decoration, never a memory leak. When a
// chain explosion floods the yard, the oldest sparks are dropped first.
const MAX_PARTICLES = 600;

function capParticles(effects) {
  if (effects.particles.length > MAX_PARTICLES) {
    effects.particles.splice(0, effects.particles.length - MAX_PARTICLES);
  }
}

// The one spawner: n particles out of a point, in random directions, with
// the given palette, speed, lift and gravity. Every effect below is a call
// to this with different numbers.
export function burst(effects, x, y, opts = {}) {
  const n = opts.count ?? 14;
  const colors = opts.colors ?? ['#ffc53d', '#ff7a1a', '#e5484d', '#8a6b45'];
  const speed = opts.speed ?? 4;
  for (let i = 0; i < n; i++) {
    const a = Math.random() * Math.PI * 2;
    const v = speed * (0.4 + Math.random() * 0.8);
    effects.particles.push({
      x, y,
      vx: Math.cos(a) * v,
      vy: Math.sin(a) * v - (opts.up ?? 1.5),
      life: 1,
      decay: 0.02 + Math.random() * 0.03,
      size: 2 + Math.random() * (opts.size ?? 4),
      color: colors[(Math.random() * colors.length) | 0],
      gravity: opts.gravity ?? 0.25,
    });
  }
  capParticles(effects);
}

// A soft brown puff for a landing or a break — dust, not fire.
export function dustPuff(effects, x, y) {
  burst(effects, x, y, { count: 8, colors: ['#c9b18a', '#a8875e', '#8a6b45'], speed: 2, up: 0.5, size: 5, gravity: 0.05 });
}

// Hot white-yellow sparks for the crusher and for metal on metal.
export function sparkBurst(effects, x, y) {
  burst(effects, x, y, { count: 18, colors: ['#ffc53d', '#ffffff', '#ff7a1a'], speed: 6, up: 2, size: 3, gravity: 0.3 });
}

// A rising ring of dust for a heavy landing — the yard notices weight.
export function thudRing(effects, x, y) {
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * Math.PI * 2;
    effects.particles.push({
      x, y,
      vx: Math.cos(a) * 3.5,
      vy: -0.6,
      life: 1, decay: 0.03, size: 4,
      color: '#c9b18a', gravity: 0.02,
    });
  }
  capParticles(effects);
}

// A green-gold burst for a finished contract — a small celebration, not a boom.
export function cheerBurst(effects, x, y) {
  burst(effects, x, y, { count: 22, colors: ['#4caf6d', '#ffc53d', '#ffffff'], speed: 5, up: 3, size: 4, gravity: 0.18 });
}

export function floatText(effects, x, y, text, color = '#ffc53d') {
  effects.texts.push({ x, y, text, color, life: 1 });
}

// Empty the yard of every effect — used when the player clears the yard,
// so old sparks and score text never outlive the rig that made them.
export function clearEffects(effects) {
  effects.particles = [];
  effects.texts = [];
  effects.shake = 0;
  effects.shakeX = 0;
  effects.shakeY = 0;
}

export function addShake(effects, amount) {
  effects.shake = Math.min(14, effects.shake + amount);
}

export function updateEffects(effects) {
  for (const p of effects.particles) {
    p.x += p.vx;
    p.y += p.vy;
    p.vy += p.gravity;
    p.vx *= 0.98;
    p.life -= p.decay;
  }
  effects.particles = effects.particles.filter((p) => p.life > 0);
  for (const t of effects.texts) {
    t.y -= 1.1;
    t.life -= 0.015;
  }
  effects.texts = effects.texts.filter((t) => t.life > 0);
  if (effects.shake > 0) {
    effects.shake *= 0.86;
    if (effects.shake < 0.3) effects.shake = 0;
    effects.shakeX = (Math.random() - 0.5) * effects.shake;
    effects.shakeY = (Math.random() - 0.5) * effects.shake;
  } else {
    effects.shakeX = 0;
    effects.shakeY = 0;
  }
}

export function drawEffects(ctx, effects) {
  for (const p of effects.particles) {
    ctx.globalAlpha = Math.max(0, p.life);
    ctx.fillStyle = p.color;
    ctx.fillRect(p.x - p.size / 2, p.y - p.size / 2, p.size, p.size);
  }
  ctx.globalAlpha = 1;
  ctx.textAlign = 'center';
  ctx.font = 'bold 20px Verdana, sans-serif';
  for (const t of effects.texts) {
    ctx.globalAlpha = Math.max(0, t.life);
    ctx.fillStyle = t.color;
    ctx.fillText(t.text, t.x, t.y);
  }
  ctx.globalAlpha = 1;
}
