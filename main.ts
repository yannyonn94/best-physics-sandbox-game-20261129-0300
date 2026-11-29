// Salvage Yard — main.ts: the program that hands the game in (Node 22,
// standard library only). It copies game/ and screenshots/ from beside this
// file to /output (or MAKEFUN_OUTPUT_DIR outside the grader) and writes
// /output/dossier.json with the vendored make.fun library, exactly as the
// kit's buildDossier writes it. Both grader runs must write the same bytes,
// so this program does nothing time- or random-dependent.
//
//   mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts

import { cpSync, existsSync, mkdirSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  buildDossier,
  DossierError,
  type DossierCaps,
} from './vendor/makefun-game.ts';

const repoRoot = fileURLToPath(new URL('.', import.meta.url));
const outDir = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

// The scorer's caps, from the kit's gate: dossier text, screenshots, game
// files and paths. Anything over a cap refuses the entry, so refuse loudly
// here, locally, where the message can be read.
const caps: DossierCaps = {
  text_max_bytes: 163840,
  screenshots: { max: 4, max_bytes: 262144 },
  game_max_files: 993,
  game_max_bytes: 50331648,
  game_path_max_bytes: 1000,
};

// The game must be present and have its entry page, or the hand-in is
// pointless: fail fast with the missing path named.
function checkInputs() {
  const required = ['game/index.html', 'game/src/main.js', 'screenshots'];
  const missing = required.filter((rel) => !existsSync(join(repoRoot, rel)));
  if (missing.length > 0) {
    console.error(`main.ts: missing in the repository: ${missing.join(', ')}`);
    process.exitCode = 1;
    return false;
  }
  return true;
}

// Copy one tree, whole, into the output directory.
function copyTree(rel: string) {
  cpSync(join(repoRoot, rel), join(outDir, rel), { recursive: true });
}

function handIn() {
  mkdirSync(outDir, { recursive: true });
  copyTree('game');
  mkdirSync(join(outDir, 'screenshots'), { recursive: true });
  if (existsSync(join(repoRoot, 'screenshots'))) {
    copyTree('screenshots');
  }
  try {
    writeFileSync(join(outDir, 'dossier.json'), buildDossier(outDir, caps));
  } catch (err) {
    if (!(err instanceof DossierError)) throw err;
    console.error(`main.ts: no dossier.json written: ${err.message}`);
    console.error('main.ts: fix the file the message names, then run main.ts again.');
    process.exitCode = 1;
    return;
  }
  const shots = readdirSync(join(outDir, 'screenshots')).filter((f) => !f.startsWith('.'));
  const gameFiles = readdirSync(join(outDir, 'game'), { recursive: true });
  console.log(`main.ts: wrote ${outDir}/dossier.json (game/ ${gameFiles.length} entries + ${shots.length} screenshots copied)`);
}

if (checkInputs()) handIn();
