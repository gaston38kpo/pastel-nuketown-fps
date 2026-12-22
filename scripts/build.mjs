import { readFile, rename, unlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, 'index.html');

const SHARED_FILES = ['mapspec.js', 'bots.js', 'net-protocol.js'];
const SRC_FILES = [
  'src/10-core.js', 'src/20-world.js', 'src/30-physics.js', 'src/40-weapons.js',
  'src/50-actors.js', 'src/60-fx.js', 'src/70-game.js', 'src/75-network.js',
  'src/80-ui.js', 'src/82-settings.js', 'src/90-main.js'
];

function line(text) {
  return Buffer.from(text + '\n', 'utf8');
}

async function assemble() {
  const read = rel => readFile(path.join(ROOT, rel));
  const parts = [];
  const addLine = text => parts.push(line(text));
  const addFile = async rel => parts.push(await read(rel));

  addLine('<!doctype html>');
  addLine('<html lang="es">');
  await addFile('src/00-head.html');
  addLine('<body>');
  await addFile('src/01-body.html');

  addLine('<script>/* ===== bundled three.js ===== */');
  await addFile('node_modules/three/build/three.min.js');
  addLine('</script>');

  for (const rel of SHARED_FILES) {
    addLine(`<script>/* ===== ${rel} ===== */`);
    await addFile(rel);
    addLine('</script>');
  }

  for (const rel of SRC_FILES) {
    addLine(`<script>/* ===== ${rel} ===== */`);
    await addFile(rel);
    addLine('</script>');
  }

  addLine('</body>');
  addLine('</html>');
  return Buffer.concat(parts);
}

const mode = process.argv[2] || 'build';
if (mode !== 'build' && mode !== '--check') {
  console.error(`usage: ${path.basename(process.argv[1])} [--check]`);
  process.exit(2);
}

const output = await assemble();

if (mode === '--check') {
  let current = null;
  try {
    current = await readFile(OUT);
  } catch {
    // A missing index.html is stale by definition.
  }
  if (current && current.equals(output)) {
    console.log('index.html is current');
  } else {
    console.error('index.html is stale; run npm run build');
    process.exitCode = 1;
  }
} else {
  const tmp = path.join(ROOT, '.build.tmp');
  try {
    await writeFile(tmp, output);
    await rename(tmp, OUT);
  } catch (err) {
    await unlink(tmp).catch(() => {});
    throw err;
  }
  console.log(`built index.html  (${output.length} bytes)`);
}
