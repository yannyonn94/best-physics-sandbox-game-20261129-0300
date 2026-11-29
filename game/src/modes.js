// Salvage Yard — modes.js: goals beyond free play. Three ways to play the
// same yard, so the sandbox has a reason to build well instead of only a
// reason to build:
//   free       — the open sandbox: no clock, no target, just build and break.
//   timeattack — 90 seconds on the clock: launch, break, and bank as much
//                scrap as you can before the whistle. Beat your best.
//   chain      — the contract chain: contracts must be finished in order,
//                one after another, and the streak is the score. A missed
//                contract ends the run, so every build has to count.
//
// A mode is pure state + pure rules: no DOM, no timers of its own. The game
// loop hands it the clock (performance.now) and the live game each tick, and
// it answers with events ("time up", "chain broken") the game can celebrate.
// That keeps the rules testable in plain Node: feed in a fake game, tick,
// and read the verdict.

import { CONTRACTS } from './config.js';

// ---- definitions ----

export const MODE_DEFS = {
  free: {
    id: 'free',
    name: 'Free Play',
    short: 'FREE',
    goal: 'No clock, no target — build anything, break everything.',
    durationMs: 0,
    target: 0,
  },
  timeattack: {
    id: 'timeattack',
    name: 'Time Attack',
    short: '90 SEC',
    goal: '90 seconds: launch and bank as much scrap as you can.',
    durationMs: 90000,
    target: 500,
  },
  chain: {
    id: 'chain',
    name: 'Contract Chain',
    short: 'CHAIN',
    goal: 'Finish contracts in order — the streak is the score.',
    durationMs: 0,
    target: 5,
  },
};

export const MODE_ORDER = ['free', 'timeattack', 'chain'];

export function modeDef(id) {
  return MODE_DEFS[id] ?? MODE_DEFS.free;
}

export function nextModeId(id) {
  const idx = MODE_ORDER.indexOf(id);
  return MODE_ORDER[(idx + 1) % MODE_ORDER.length];
}

// ---- state ----

export function createModeState() {
  return {
    id: 'free',
    phase: 'idle', // idle | running | won | lost
    startedAtMs: 0,
    deadlineMs: 0,
    lastTickMs: 0,
    chainDone: 0, // contracts finished in order, this run
    chainNext: 0, // index into CONTRACTS the chain is waiting on
    chainBrokenAt: -1,
    bestAttackScrap: 0,
    events: [],
  };
}

export function setMode(state, id, game) {
  const def = modeDef(id);
  state.id = def.id;
  state.phase = 'idle';
  state.startedAtMs = 0;
  state.deadlineMs = 0;
  state.lastTickMs = 0;
  state.chainDone = 0;
  state.chainNext = 0;
  state.chainBrokenAt = -1;
  state.events = [];
  if (game) {
    // A fresh mode means a fresh chain: the contracts the player already
    // finished before switching do not count toward the streak.
    state.chainDone = 0;
    state.chainNext = firstUnfinishedContractIndex(game);
  }
  return state;
}

// The chain starts at the first contract the player has not finished yet,
// so a veteran does not re-earn First Scrap to start a streak.
export function firstUnfinishedContractIndex(game) {
  const done = game?.progress?.done;
  for (let i = 0; i < CONTRACTS.length; i++) {
    if (!done || !done.has(CONTRACTS[i].id)) return i;
  }
  return CONTRACTS.length;
}

// ---- running a mode ----

// The clock starts when the player launches, not when the mode is picked —
// picking Time Attack in the middle of building should not burn the clock.
export function startModeRun(state, nowMs) {
  if (state.phase === 'running') return state;
  state.phase = 'running';
  state.startedAtMs = nowMs;
  state.lastTickMs = nowMs;
  const def = modeDef(state.id);
  state.deadlineMs = def.durationMs > 0 ? nowMs + def.durationMs : 0;
  state.events.push({ type: 'mode-start', mode: state.id, atMs: nowMs });
  return state;
}

export function endModeRun(state, nowMs) {
  if (state.phase !== 'running') return state;
  state.phase = 'idle';
  state.deadlineMs = 0;
  state.events.push({ type: 'mode-end', mode: state.id, atMs: nowMs });
  return state;
}

export function modeTimeLeftMs(state, nowMs) {
  if (state.id !== 'timeattack') return 0;
  if (state.phase !== 'running') return modeDef('timeattack').durationMs;
  return Math.max(0, state.deadlineMs - nowMs);
}

export function modeTimeLeftText(state, nowMs) {
  const left = modeTimeLeftMs(state, nowMs);
  const secs = Math.ceil(left / 1000);
  return `${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, '0')}`;
}

// ---- the tick: one call per game-loop check ----

// Tick the mode against the live game. Returns the events that fired on
// this tick (possibly none) — the game loop turns each one into a banner,
// a sound and a score entry. Time Attack ends at the whistle; the Chain
// advances when the next contract in order is done, and breaks the moment
// the player finishes a contract out of order.
export function tickMode(state, game, nowMs) {
  const fired = [];
  if (state.phase !== 'running') return fired;
  state.lastTickMs = nowMs;

  if (state.id === 'timeattack') {
    if (nowMs >= state.deadlineMs) {
      state.phase = 'won';
      const scrap = game?.run?.scrap ?? 0;
      state.bestAttackScrap = Math.max(state.bestAttackScrap, scrap);
      const ev = { type: 'attack-done', scrap, target: modeDef('timeattack').target, atMs: nowMs };
      state.events.push(ev);
      fired.push(ev);
    }
    return fired;
  }

  if (state.id === 'chain') {
    const done = game?.progress?.done;
    if (!done) return fired;
    // Advance through every in-order contract finished since the last tick.
    while (state.chainNext < CONTRACTS.length && done.has(CONTRACTS[state.chainNext].id)) {
      state.chainDone += 1;
      state.chainNext += 1;
      const ev = {
        type: 'chain-link',
        streak: state.chainDone,
        contract: CONTRACTS[state.chainNext - 1].name,
        atMs: nowMs,
      };
      state.events.push(ev);
      fired.push(ev);
    }
    // A contract finished out of order breaks the chain: the streak is the
    // score, and the run ends the moment the order is broken.
    for (let i = state.chainNext + 1; i < CONTRACTS.length; i++) {
      if (done.has(CONTRACTS[i].id)) {
        state.phase = 'lost';
        state.chainBrokenAt = nowMs;
        const ev = {
          type: 'chain-broken',
          streak: state.chainDone,
          skipped: CONTRACTS[state.chainNext]?.name ?? '—',
          jumpedTo: CONTRACTS[i].name,
          atMs: nowMs,
        };
        state.events.push(ev);
        fired.push(ev);
        break;
      }
    }
    // Finishing the whole list in order wins the chain outright.
    if (state.phase === 'running' && state.chainNext >= CONTRACTS.length) {
      state.phase = 'won';
      const ev = { type: 'chain-won', streak: state.chainDone, atMs: nowMs };
      state.events.push(ev);
      fired.push(ev);
    }
    return fired;
  }

  return fired;
}

// ---- reading the mode for the HUD ----

// One line for the panel: what mode, what state, what number matters now.
export function modeStatusText(state, game, nowMs) {
  const def = modeDef(state.id);
  if (state.id === 'free') return 'FREE PLAY — no clock, no target';
  if (state.id === 'timeattack') {
    if (state.phase === 'running') {
      return `TIME ATTACK ${modeTimeLeftText(state, nowMs)} — run $${Math.round(game?.run?.scrap ?? 0)} / $${def.target}`;
    }
    if (state.phase === 'won') {
      return `TIME ATTACK done — best $${Math.round(state.bestAttackScrap)} this session`;
    }
    return `TIME ATTACK — 90 seconds, bank $${def.target}+ to beat the yard`;
  }
  // chain
  const next = CONTRACTS[state.chainNext];
  if (state.phase === 'won') return `CHAIN COMPLETE — ${state.chainDone} contracts in order!`;
  if (state.phase === 'lost') {
    return `CHAIN BROKEN at ${state.chainDone} — next was ${next ? next.name : '—'}`;
  }
  if (state.phase === 'running') {
    return `CHAIN x${state.chainDone} — next: ${next ? next.name : '—'}`;
  }
  return `CONTRACT CHAIN — streak ${state.chainDone}, next: ${next ? next.name : '—'}`;
}

// The score a mode run is worth on the leaderboard: Time Attack banks its
// run scrap, the Chain banks 500 per link, Free Play banks nothing — a free
// afternoon is its own reward.
export function modeRunScore(state, game) {
  if (state.id === 'timeattack') return Math.round(game?.run?.scrap ?? 0);
  if (state.id === 'chain') return state.chainDone * 500;
  return 0;
}

// A short verdict line when a mode run ends, for the banner + the panel.
export function modeVerdictText(state, game) {
  if (state.id === 'timeattack' && state.phase === 'won') {
    const scrap = Math.round(game?.run?.scrap ?? 0);
    const target = modeDef('timeattack').target;
    return scrap >= target
      ? `TIME ATTACK: $${scrap} — target beaten!`
      : `TIME ATTACK: $${scrap} — target was $${target}, rebuild and go again.`;
  }
  if (state.id === 'chain' && state.phase === 'won') {
    return `CHAIN COMPLETE — all ${CONTRACTS.length} contracts, in order!`;
  }
  if (state.id === 'chain' && state.phase === 'lost') {
    return `CHAIN BROKEN at ${state.chainDone} — order matters, rebuild the streak.`;
  }
  return '';
}
