// Salvage Yard — history.js: undo and redo for the builder. Every build
// action pushes the yard's blueprint snapshot (the same small entries the
// blueprints module saves) onto a stack, so Ctrl+Z steps back through the
// rig exactly as it was built — one part at a time — and Ctrl+Y steps
// forward again.
//
// Snapshots are plain JSON-safe data, deep-copied on push, so later edits
// can never rewrite the past. The stacks are capped (50 steps) — an endless
// afternoon of building should not grow an endless stack. Undo and redo
// rebuild through rebuildFromBlueprint, the same path REBUILD uses, so the
// yard after an undo is exactly the yard as it was: same parts, same pins,
// no ghost sticks left behind.

// ---- state ----

export const HISTORY_LIMIT = 50;

export function createHistory(limit = HISTORY_LIMIT) {
  return {
    past: [], // snapshots, oldest first; the last one is "one step back"
    future: [], // snapshots undone, newest first for redo
    limit,
  };
}

export function historySize(history) {
  return { past: history.past.length, future: history.future.length };
}

export function canUndo(history) {
  return history.past.length > 0;
}

export function canRedo(history) {
  return history.future.length > 0;
}

// A snapshot is JSON-safe already (kind + numbers), but copy it anyway: the
// builder mutates its own snapshot entries never, yet a caller holding the
// same array reference could — and the past must be immutable.
export function copySnapshot(snapshot) {
  return (snapshot ?? []).map((entry) => ({ ...entry }));
}

// Two snapshots are the same rig when they hold the same rows in the same
// order — compared row by row, so pushing an unchanged yard (a click that
// built nothing) never pollutes the stack with a duplicate step.
export function snapshotsEqual(a, b) {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    const x = a[i];
    const y = b[i];
    if (x.kind !== y.kind) return false;
    if (x.x !== y.x || x.y !== y.y) return false;
    if (x.x1 !== y.x1 || x.y1 !== y.y1 || x.x2 !== y.x2 || x.y2 !== y.y2) return false;
    if (x.size !== y.size) return false;
  }
  return true;
}

// ---- recording ----

// Push the yard's state BEFORE the next action: call this with the current
// snapshot right before a build, a clear, a load or a delete. A new action
// always clears the redo stack — you cannot redo into a future that a new
// build just rewrote.
export function pushHistory(history, snapshot) {
  const clean = copySnapshot(snapshot);
  const top = history.past[history.past.length - 1];
  if (top && snapshotsEqual(top, clean)) return false;
  history.past.push(clean);
  if (history.past.length > history.limit) {
    history.past.splice(0, history.past.length - history.limit);
  }
  history.future = [];
  return true;
}

export function clearHistory(history) {
  history.past = [];
  history.future = [];
}

// ---- stepping ----

// Undo one step: the current yard goes on the redo stack, the last past
// snapshot becomes the yard. Returns the snapshot now live, or null when
// there is nothing to undo.
export function undoHistory(history, builder, takeSnapshot, rebuild) {
  if (history.past.length === 0) return null;
  const current = copySnapshot(takeSnapshot(builder));
  const previous = history.past.pop();
  history.future.push(current);
  rebuild(builder, copySnapshot(previous));
  return previous;
}

// Redo one step: the mirror of undo. Returns the snapshot now live, or
// null when there is nothing to redo.
export function redoHistory(history, builder, takeSnapshot, rebuild) {
  if (history.future.length === 0) return null;
  const current = copySnapshot(takeSnapshot(builder));
  const next = history.future.pop();
  history.past.push(current);
  rebuild(builder, copySnapshot(next));
  return next;
}

// The yard's own take/rebuild pair, wired to the real builder functions —
// so main.js passes two names and gets undo/redo without knowing how a
// snapshot is taken or rebuilt.
export function undoBuild(history, builder, snapshotBlueprint, rebuildFromBlueprint) {
  return undoHistory(history, builder, snapshotBlueprint, rebuildFromBlueprint);
}

export function redoBuild(history, builder, snapshotBlueprint, rebuildFromBlueprint) {
  return redoHistory(history, builder, snapshotBlueprint, rebuildFromBlueprint);
}

// One line for the panel: how far back the player can step, and whether a
// redo is waiting. "Undo 3 · Redo 1" tells the player the stack is alive.
export function historyStatusText(history) {
  const undo = history.past.length;
  const redo = history.future.length;
  if (undo === 0 && redo === 0) return 'Undo: nothing to undo yet — build something first.';
  const bits = [];
  if (undo > 0) bits.push(`Undo ${undo} step${undo === 1 ? '' : 's'}`);
  if (redo > 0) bits.push(`Redo ${redo} step${redo === 1 ? '' : 's'}`);
  return bits.join(' · ') + ' (U undo, Y redo)';
}

// Record the yard before a destructive action (clear, load, delete): one
// push, and the whole rig is recoverable with a single U.
export function checkpointBefore(history, builder, snapshotBlueprint) {
  return pushHistory(history, snapshotBlueprint(builder));
}
