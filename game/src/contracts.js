// Salvage Yard — contracts.js: goals beyond free play. 18 salvage contracts,
// a daily contract, 5 yard ranks, and the combo multiplier that makes every
// chain break pay more than the last.
//
// Checks are a data table, not a chain of ifs: each row names the contract
// and the live value it watches, so the panel, the progress text and the
// completion test can never disagree about what a contract means.

import { CONTRACTS, DAILY_CONTRACTS, RANKS, WORLD, dailyContractFor } from './config.js';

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

// The next rank and how much scrap is still missing for it — the HUD's
// "next rank" line reads this, so the climb always shows a number.
export function nextRank(totalScrap) {
  const r = rankFor(totalScrap);
  if (!r.next) return { rank: null, missing: 0, done: true };
  return { rank: r.next, missing: r.next.at - totalScrap, done: false };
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
  // Stack height: how many part-layers stand between the ground and the top
  // particle, one crate-height (46px) per layer.
  const stackHeight = topY === Infinity ? 0 : Math.max(0, Math.round((WORLD.groundY - topY) / 46));
  return { wheels, steelBeams, stackHeight, parts };
}

// The live value each contract watches, from the run state + the yard.
// This is the single source of truth: the completion test, the progress
// text and the panel all read these numbers.
export function contractValues(progress, game) {
  const counts = countWorld(game);
  const s = game.run;
  return {
    'first-scrap': progress.totalScrap,
    'chain-reaction': s.bestCombo,
    'heavy-haul': s.launchMass,
    'balloonist': s.balloonHigh ? 1 : 0,
    'rocket-science': s.rocketDistance,
    'six-wheels': counts.wheels,
    'barrel-bomb': s.barrelsExploded,
    'glass-house': s.glassScrap,
    'tower-of-scrap': counts.stackHeight,
    'wrecking-crew': s.ballBreaks,
    'steel-giant': counts.steelBeams,
    'scrap-king': progress.totalScrap,
    'break-century': progress.totalBreaks,
    'combo-max': s.bestCombo,
    'fifty-parts': counts.parts,
    'mega-haul': s.launchMass,
    'glass-mountain': s.glassScrap,
    'rocket-far': s.rocketDistance,
  };
}

// The extra conditions a plain number cannot express: a contract that
// needs a moment, not just a value — a heavy rig that actually reached the
// crusher, a tall stack that actually toppled, a six-wheel rig that was
// actually launched.
function contractGates(progress, game) {
  const s = game.run;
  return {
    'heavy-haul': () => game.inCrusher,
    'mega-haul': () => game.inCrusher,
    'six-wheels': () => s.launched,
    'tower-of-scrap': () => s.collapsed,
    'balloonist': () => s.balloonHigh,
  };
}

// Check every contract against the live game state. Returns the contracts
// that were completed by this check, so the game can celebrate them.
// Heavy Haul is judged against its own target (150kg in the crusher), not
// a hidden bigger number — the goal text and the test must match.
export function checkContracts(progress, game) {
  const completed = [];
  const values = contractValues(progress, game);
  const gates = contractGates(progress, game);
  for (const c of CONTRACTS) {
    if (progress.done.has(c.id)) continue;
    const gate = gates[c.id];
    if (gate && !gate()) continue;
    if ((values[c.id] ?? 0) >= c.target) {
      progress.done.add(c.id);
      progress.totalScrap += c.bonus;
      completed.push(c);
    }
  }
  // Daily contract, from today's date.
  const daily = dailyContractFor(new Date());
  if (!progress.dailyDone) {
    const dailyValues = {
      'daily-smash': progress.dailyBreaks,
      'daily-rich': progress.dailyScrap,
      'daily-chain': game.run.bestCombo,
      'daily-air': game.flewOverCrusher ? 1 : 0,
    };
    if ((dailyValues[daily.id] ?? 0) >= daily.target) {
      progress.dailyDone = true;
      progress.totalScrap += daily.bonus;
      completed.push(daily);
    }
  }
  const r = rankFor(progress.totalScrap);
  progress.rankIndex = r.index;
  return completed;
}

// The daily contract for today, with its live progress attached.
export function dailyStatus(progress, game) {
  const daily = dailyContractFor(new Date());
  const made = {
    'daily-smash': progress.dailyBreaks,
    'daily-rich': progress.dailyScrap,
    'daily-chain': game ? game.run.bestCombo : 0,
    'daily-air': game && game.flewOverCrusher ? 1 : 0,
  };
  return { ...daily, made: made[daily.id] ?? 0, done: progress.dailyDone };
}

// One-line progress text for a contract, shown in the contracts panel.
export function contractProgressText(contract, progress, game) {
  const values = contractValues(progress, game);
  const made = values[contract.id] ?? 0;
  return `${Math.min(made, contract.target)} / ${contract.target}`;
}

export function contractList() {
  return CONTRACTS;
}

export function dailyList() {
  return DAILY_CONTRACTS;
}
