// Salvage Yard — contracts.js: goals beyond free play. 12 salvage contracts,
// a daily contract, 5 yard ranks, and the combo multiplier that makes every
// chain break pay more than the last.

import { CONTRACTS, DAILY_CONTRACTS, RANKS, dailyContractFor } from './config.js';

export function createProgress() {
  return {
    done: new Set(),
    dailyDone: false,
    totalScrap: 0,
    totalBreaks: 0,
    dailyBreaks: 0,
    dailyScrap: 0,
    rankIndex: 0,
  };
}

export function rankFor(totalScrap) {
  let idx = 0;
  for (let i = 0; i < RANKS.length; i++) {
    if (totalScrap >= RANKS[i].at) idx = i;
  }
  return { index: idx, rank: RANKS[idx], next: RANKS[idx + 1] ?? null };
}

// Check every contract against the live game state. Returns the contracts
// that were completed by this check, so the game can celebrate them.
export function checkContracts(progress, game) {
  const completed = [];
  const s = game.run;
  const world = game.world;
  const counts = countWorld(game);
  const checks = {
    'first-scrap': () => progress.totalScrap >= 100,
    'chain-reaction': () => s.bestCombo >= 4,
    'heavy-haul': () => s.launchMass >= 400 && game.inCrusher,
    'balloonist': () => s.balloonHigh,
    'rocket-science': () => s.rocketDistance >= 500,
    'six-wheels': () => counts.wheels >= 6 && s.launched,
    'barrel-bomb': () => s.barrelsExploded >= 3,
    'glass-house': () => s.glassScrap >= 200,
    'tower-of-scrap': () => counts.stackHeight >= 10 && s.collapsed,
    'wrecking-crew': () => s.ballBreaks >= 8,
    'steel-giant': () => counts.steelBeams >= 20,
    'scrap-king': () => progress.totalScrap >= 5000,
  };
  for (const c of CONTRACTS) {
    if (progress.done.has(c.id)) continue;
    if (checks[c.id] && checks[c.id]()) {
      progress.done.add(c.id);
      progress.totalScrap += c.bonus;
      completed.push(c);
    }
  }
  // Daily contract, from today's date.
  const daily = dailyContractFor(new Date());
  if (!progress.dailyDone) {
    const dailyChecks = {
      'daily-smash': () => progress.dailyBreaks >= 30,
      'daily-rich': () => progress.dailyScrap >= 800,
      'daily-chain': () => s.bestCombo >= 6,
      'daily-air': () => game.flewOverCrusher,
    };
    if (dailyChecks[daily.id] && dailyChecks[daily.id]()) {
      progress.dailyDone = true;
      progress.totalScrap += daily.bonus;
      completed.push(daily);
    }
  }
  const r = rankFor(progress.totalScrap);
  progress.rankIndex = r.index;
  return completed;
}

// Count what the yard holds right now: wheels, steel beams, stack height.
// Parts counts every player part, pinned or running; the wrecking ball,
// drums and crane anchor are yard structures and never count.
export function countWorld(game) {
  const world = game.world;
  let wheels = 0;
  let steelBeams = 0;
  let topY = Infinity;
  let parts = 0;
  for (const p of world.particles) {
    if (p.dead || p.structural) continue;
    parts++;
    if (p.kind === 'wheel') wheels++;
    if (p.y < topY) topY = p.y;
  }
  for (const s of world.sticks) {
    if (!s.dead && s.mat === 'steel') steelBeams++;
  }
  // stack height: how many part-layers stand between the ground and the top
  const stackHeight = topY === Infinity ? 0 : Math.max(0, Math.round((740 - topY) / 46));
  return { wheels, steelBeams, stackHeight, parts };
}

// The daily contract for today, with its live progress attached.
export function dailyStatus(progress) {
  const daily = dailyContractFor(new Date());
  const made = {
    'daily-smash': progress.dailyBreaks,
    'daily-rich': progress.dailyScrap,
    'daily-chain': 0,
    'daily-air': 0,
  };
  return { ...daily, made: made[daily.id] ?? 0, done: progress.dailyDone };
}

// One-line progress text for a contract, shown in the contracts panel.
export function contractProgressText(contract, progress, game) {
  const counts = countWorld(game);
  const s = game.run;
  const values = {
    'first-scrap': progress.totalScrap,
    'chain-reaction': s.bestCombo,
    'heavy-haul': Math.round(s.launchMass),
    'balloonist': s.balloonHigh ? 1 : 0,
    'rocket-science': Math.round(s.rocketDistance),
    'six-wheels': counts.wheels,
    'barrel-bomb': s.barrelsExploded,
    'glass-house': Math.round(s.glassScrap),
    'tower-of-scrap': counts.stackHeight,
    'wrecking-crew': s.ballBreaks,
    'steel-giant': counts.steelBeams,
    'scrap-king': progress.totalScrap,
  };
  const made = values[contract.id] ?? 0;
  return `${Math.min(made, contract.target)} / ${contract.target}`;
}

export function contractList() {
  return CONTRACTS;
}

export function dailyList() {
  return DAILY_CONTRACTS;
}
