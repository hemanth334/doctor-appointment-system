// Checks this computer, repairs the usual problems, starts CareToken and opens the browser.
//   node scripts/launch.js           full check, for any laptop
//   node scripts/launch.js --quick   for a laptop that is already set up
//   --no-open                        don't open the browser
import { execSync, spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createWriteStream, existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const quick = process.argv.includes('--quick');
const say = (text) => console.log(`  ${text}`);
const sleep = (ms) => new Promise((done) => { setTimeout(done, ms); });
const stopWith = (text) => { console.error(`\n  PROBLEM: ${text}\n`); process.exit(1); };
const run = (command) => { try { execSync(command, { cwd: root, stdio: 'inherit' }); return true; } catch { return false; } };

// ---------- 1. Node.js ----------
const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
if (Number(process.versions.node.split('.')[0]) < 22) stopWith(`Node.js ${process.versions.node} is too old. Install version 22 or newer from https://nodejs.org`);
say(`[1/4] Node.js ${process.versions.node}: OK`);

// ---------- 2. Libraries ----------
const stamp = join(root, 'node_modules', '.caretoken');
const wanted = createHash('sha256').update(readFileSync(join(root, 'package-lock.json'))).update(process.platform + process.arch).digest('hex');
const allThere = () => Object.keys({ ...pkg.dependencies, ...pkg.devDependencies }).every((name) => existsSync(join(root, 'node_modules', name, 'package.json')));
const upToDate = () => existsSync(stamp) && readFileSync(stamp, 'utf8') === wanted;

function install() {
  say('      Downloading the libraries. The first time can take a few minutes...');
  const command = 'npm ci --include=dev --no-audit --no-fund';
  if (!run(command)) {
    say('      That failed. Checking the download cache and trying once more...');
    run('npm cache verify');
    if (!run(command)) stopWith('The libraries could not be downloaded. Check the internet connection, close other windows using this folder, and try again.');
  }
  writeFileSync(stamp, wanted);
}
if (!allThere() || (!quick && !upToDate())) install();
say('[2/4] Libraries: OK');

// ---------- 3. Website files ----------
const build = () => run('npm run build --silent -- --logLevel warn');
if (!build()) {
  say('      The website could not be prepared. Downloading the libraries again...');
  install();
  if (!build()) stopWith('The website files could not be prepared. The messages above say why.');
}
say('[3/4] Website files: OK');

// ---------- 4. Start ----------
const isCareToken = async (port) => {
  try {
    const reply = await fetch(`http://127.0.0.1:${port}/api/config`, { signal: AbortSignal.timeout(1500) });
    return 'testPayments' in await reply.json();
  } catch { return false; }
};
const isFree = (port) => new Promise((done) => {
  const probe = createServer().once('error', () => done(false)).once('listening', () => probe.close(() => done(true)));
  probe.listen(port, '127.0.0.1');
});
const openBrowser = (url) => {
  if (process.argv.includes('--no-open')) return;
  const [command, args] = process.platform === 'win32' ? ['cmd', ['/c', 'start', '', url]] : [process.platform === 'darwin' ? 'open' : 'xdg-open', [url]];
  spawn(command, args, { stdio: 'ignore', detached: true }).on('error', () => {}).unref();
};

const ports = Array.from({ length: 10 }, (_, i) => 4000 + i);
let port;
for (const p of ports) {
  if (await isFree(p)) { port ??= p; continue; }
  // Two copies must never share one database folder, so use the one that is running.
  if (await isCareToken(p)) { say(`[4/4] CareToken is already running: http://localhost:${p}`); openBrowser(`http://localhost:${p}`); process.exit(0); }
}
if (!port) stopWith('Ports 4000 to 4009 are all in use. Restart the computer and try again.');
if (port !== 4000) say(`      Port 4000 is used by another program, so port ${port} is used instead.`);

const log = createWriteStream(join(root, 'start.log'));
let child;
let stopping = false;
// On Windows, Ctrl+C already reaches the server itself, and kill() would cut it off before it saves.
const stop = () => { stopping = true; if (process.platform !== 'win32') child?.kill('SIGINT'); };
process.on('SIGINT', stop);
process.on('SIGTERM', stop);

async function start() {
  const env = { ...process.env, PORT: String(port) };
  delete env.NODE_ENV; // sample accounts are for local use only, and are off in production
  child = spawn(process.execPath, ['server/index.js'], { cwd: root, env, stdio: ['ignore', 'pipe', 'pipe'] });
  let ended = false;
  child.once('exit', () => { ended = true; });
  for (const stream of [child.stdout, child.stderr]) stream.on('data', (text) => { log.write(text); if (child.ready) process.stdout.write(text); });
  for (let i = 0; i < 120 && !ended && !stopping; i += 1) {
    if (await isCareToken(port)) { child.ready = true; return true; }
    await sleep(500);
  }
  child.kill();
  return false;
}

const data = process.env.DATA_DIR || join(root, '.data', 'postgres');
let started = await start();
if (!started && !stopping) { say('      It did not start. Trying again...'); await sleep(1500); started = await start(); }
if (!started && !stopping && !process.env.DATABASE_URL && existsSync(data)) {
  // Set the old data aside, never delete it. Put it back if that was not the cause.
  const aside = `${data}-damaged-${Date.now()}`;
  say('      The local data may be damaged. Trying with fresh sample data...');
  await sleep(1500);
  try {
    renameSync(data, aside);
    started = await start();
    if (started) say(`      Fixed. The old data was kept in ${aside}`);
    else if (!existsSync(data)) renameSync(aside, data);
    else { await sleep(1000); renameSync(data, `${data}-unused-${Date.now()}`); renameSync(aside, data); }
  } catch (err) { say(`      The data folder could not be moved: ${err.message}`); }
}
if (stopping) process.exit(0);
if (!started) {
  await new Promise((done) => { log.end(done); });
  console.error(readFileSync(join(root, 'start.log'), 'utf8').split('\n').slice(-25).join('\n'));
  stopWith('CareToken could not start. The messages above are also saved in start.log');
}
child.once('exit', (code) => { if (!stopping) console.error('\n  CareToken stopped unexpectedly. See start.log, then start it again.'); process.exit(stopping ? 0 : code || 1); });
say(`[4/4] CareToken is running: http://localhost:${port}`);
say('');
say('Keep this window open while you use it. Press Ctrl+C to stop.');
openBrowser(`http://localhost:${port}`);
