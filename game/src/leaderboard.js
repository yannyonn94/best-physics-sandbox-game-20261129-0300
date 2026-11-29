// Salvage Yard — leaderboard.js: the yard's own hall of fame. The best runs
// stay on the player's machine, in localStorage, so a great launch is still
// there next week to beat — no account, no network, no server to trust.
//
// One entry is a run's score plus the story of how it was made: which mode,
// how much scrap the run banked, the best combo, how many contracts were
// done, and when. The table keeps the top 10 by score, ties broken by the
// earlier run (first come, first served — the yard rewards the pioneer).
// Everything is guarded: a missing or corrupt store reads as empty, and a
// browser with no localStorage keeps the table in memory for the session.

const BOARD_KEY = 'salvage-yard-leaderboard-v1';
const MAX_ROWS = 10;

let memoryBoard = null;

function readBoard() {
  try {
    if (typeof localStorage === 'undefined') return memoryBoard ?? [];
    const raw = localStorage.getItem(BOARD_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(isValidRow);
  } catch (err) {
    return memoryBoard ?? [];
  }
}

function writeBoard(rows) {
  try {
    if (typeof localStorage === 'undefined') {
      memoryBoard = rows;
      return true;
    }
    localStorage.setItem(BOARD_KEY, JSON.stringify(rows));
    return true;
  } catch (err) {
    memoryBoard = rows;
    return false;
  }
}

function isValidRow(row) {
  return (
    row &&
    typeof row === 'object' &&
    typeof row.score === 'number' &&
    Number.isFinite(row.score) &&
    typeof row.mode === 'string' &&
    typeof row.at === 'number'
  );
}

// A row is built from a finished run: the score is the mode's score (see
// modes.js), and the rest is the run's story, kept small on purpose — the
// table is a trophy shelf, not a save file.
export function buildScoreRow({ score, mode, runScrap = 0, bestCombo = 1, contractsDone = 0, note = '' } = {}) {
  return {
    score: Math.max(0, Math.round(score ?? 0)),
    mode: String(mode ?? 'free'),
    runScrap: Math.max(0, Math.round(runScrap)),
    bestCombo: Math.max(1, Math.round(bestCombo)),
    contractsDone: Math.max(0, Math.round(contractsDone)),
    note: String(note ?? '').slice(0, 60),
    at: Date.now(),
  };
}

// Rows sort by score, best first; an exact tie goes to the earlier run.
export function sortBoard(rows) {
  return [...rows].sort((a, b) => b.score - a.score || a.at - b.at);
}

export function createLeaderboard() {
  return { rows: sortBoard(readBoard()) };
}

export function refreshLeaderboard(board) {
  board.rows = sortBoard(readBoard());
  return board.rows;
}

export function topScores(board, n = MAX_ROWS) {
  return board.rows.slice(0, n);
}

export function bestScore(board) {
  return board.rows.length > 0 ? board.rows[0] : null;
}

export function boardCount(board) {
  return board.rows.length;
}

// Where would this score land, before it is recorded? 1-based, or null
// when it would not make the top 10 at all.
export function rankOfScore(board, score) {
  const probe = { score: Math.round(score), mode: 'free', runScrap: 0, bestCombo: 1, contractsDone: 0, note: '', at: -1 };
  const sorted = sortBoard([...board.rows, probe]);
  const idx = sorted.indexOf(probe);
  if (idx === -1 || idx >= MAX_ROWS) return null;
  return idx + 1;
}

// Record a finished run. Returns the rank it earned (1-based) or null when
// it did not make the table — and the table itself, so the panel can redraw
// from the return value alone.
export function recordScore(board, row) {
  const clean = isValidRow(row) ? row : buildScoreRow(row);
  const rows = sortBoard([...readBoard(), clean]).slice(0, MAX_ROWS);
  writeBoard(rows);
  board.rows = rows;
  const rank = rows.indexOf(clean) + 1;
  return { rank: rank > 0 ? rank : null, rows };
}

// The best run in a given mode, or null when the player has never banked a
// run in that mode — the panel shows "no runs yet" instead of a zero.
export function bestScoreInMode(board, mode) {
  const rows = board.rows.filter((row) => row.mode === mode);
  return rows.length > 0 ? rows[0] : null;
}

// How the panel lists one row: rank, score, mode, and the run's story in
// one short line. Dates stay short (day + month) — the year is obvious.
export function formatScoreRow(row, rank) {
  const when = new Date(row.at);
  const day = `${when.getDate()} ${['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][when.getMonth()]}`;
  const modeName = { free: 'Free', timeattack: '90s', chain: 'Chain' }[row.mode] ?? row.mode;
  const bits = [`$${row.runScrap} scrap`, `combo x${row.bestCombo}`];
  if (row.contractsDone > 0) bits.push(`${row.contractsDone} contracts`);
  return `#${rank}  ${row.score} pts · ${modeName} · ${bits.join(' · ')} · ${day}`;
}

// The whole table as short lines, best first, for the panel + the dossier's
// own record. Empty table, one honest line — never a fake zero row.
export function boardLines(board) {
  if (board.rows.length === 0) return ['No runs banked yet — launch a rig and save the score.'];
  return board.rows.map((row, i) => formatScoreRow(row, i + 1));
}

// Wipe the table. The yard forgets nothing else — blueprints and progress
// live in their own stores and are untouched.
export function clearLeaderboard(board) {
  writeBoard([]);
  board.rows = [];
  return board.rows;
}

// A run is worth banking when it actually did something: positive score in
// a scored mode, or a free-play run that banked real scrap. A zero run is
// not a trophy.
export function isBankableRun(mode, score, runScrap) {
  if (mode === 'free') return (runScrap ?? 0) > 0;
  return (score ?? 0) > 0;
}

// The note a run carries: one line that says how it was made, so the table
// reads like a yard log instead of a spreadsheet.
export function runNoteFor(mode, game) {
  if (mode === 'timeattack') return '90 seconds, banked fast';
  if (mode === 'chain') return 'contracts in order';
  const parts = game ? game.builder?.blueprint?.length ?? 0 : 0;
  return parts > 0 ? `${parts}-part rig` : 'free play';
}
