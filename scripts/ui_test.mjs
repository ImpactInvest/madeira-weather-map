#!/usr/bin/env node
// Every UI check, Chrome and the Safari engine, phone and laptop, side by side on the sandbox's cores.
//   node scripts/ui_test.mjs                 everything (npm run test:all runs this after npm test)
//   node scripts/ui_test.mjs --chrome        the Chrome files only (npm run test:ui)
//   node scripts/ui_test.mjs --safari        the Safari engine only
//   node scripts/ui_test.mjs --changed       only what the branch's changes can affect (a quick pass
//                                            while working; run everything before a pull request)
//   node scripts/ui_test.mjs trails polish   these jobs by name
//   --jobs N    jobs at a time (default 4)   --shots DIR   Safari screenshots to DIR   --list   name the jobs, run nothing
// Each job's output is printed whole when it ends (lines start with PASS or FAIL), then a summary.
// smooth.e2e.cjs (dropped frames) and markers.e2e.cjs (how evenly markers glide, frame by frame) measure
// frame timing, so they run last and alone, on a quiet machine.
import { spawn, execSync } from 'node:child_process';
import { mkdirSync, createWriteStream, readFileSync } from 'node:fs';
import { cpus } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const args = process.argv.slice(2);
const opt = (k) => { const i = args.indexOf(k); return i < 0 ? null : args.splice(i, 2)[1]; };
const flag = (k) => { const i = args.indexOf(k); return i >= 0 && !!args.splice(i, 1); };
const jobsAtOnce = +(opt('--jobs') || Math.min(4, cpus().length));
const shots = opt('--shots');
const list = flag('--list'), onlyChrome = flag('--chrome'), onlySafari = flag('--safari'), changed = flag('--changed');
const logs = join('/tmp', 'ui-test-logs'); mkdirSync(logs, { recursive: true });

const node = (f) => ['node', [`test/ui/${f}.e2e.cjs`]];
const safari = (...a) => ['bash', ['scripts/safari_test.sh', ...a, ...(shots ? ['--shots', shots] : [])]];
// name, engine, command, rough minutes (longest first keeps the cores busy to the end)
const ALL = [
  ['trails', 'chrome', node('trails'), 2.4], ['safari-phone', 'safari', safari('--only', 'phone'), 2.2],
  ['safari-laptop', 'safari', safari('--only', 'laptop'), 3.2], ['gestures', 'chrome', node('gestures'), 2.1],
  ['trackpad', 'chrome', node('trackpad'), 1.6], ['devices', 'chrome', node('devices'), 1.3],
  ['safari-gestures', 'safari', safari('--gestures'), 1], ['polish', 'chrome', node('polish'), 0.9],
  ['starts', 'chrome', node('starts'), 3.5], ['rainy', 'chrome', node('rainy'), 2.8], ['keys', 'chrome', node('keys'), 2], ['sos', 'chrome', node('sos'), 3], ['consent', 'chrome', node('consent'), 3], ['hikes', 'chrome', node('hikes'), 0.6],
  ['timeline', 'chrome', node('timeline'), 0.5], ['icons', 'chrome', node('icons'), 0.2], ['sky', 'chrome', node('sky'), 0.5], ['welcome', 'chrome', node('welcome'), 0.2], ['layout', 'chrome', node('layout'), 0.6], ['text', 'chrome', node('text'), 0.2],
  ['markers', 'chrome', node('markers'), 0.2, 'alone'], ['startup', 'chrome', node('startup'), 0.1],
  ['smooth', 'chrome', node('smooth'), 0.6, 'alone'],
  ['brand', 'chrome', node('brand'), 4], ['safari-brand', 'safari', safari('--query', 'brand=savoy'), 4],
];

// --changed: the jobs a file can affect. Anything not listed here (most of src/, index.html) can affect
// every job, so it selects them all.
const SAFARI_ALL = ['safari-phone', 'safari-laptop', 'safari-gestures', 'safari-brand'];
const AFFECTS = [
  [/^test\/ui\/(\w+)\.e2e\.cjs$/, (m) => [m[1]]],
  [/^test\/ui\/lib\/harness\.cjs$/, () => ALL.filter((j) => j[1] === 'chrome').map((j) => j[0])],
  [/^test\/ui\/lib\/trailchecks\.js$/, () => ['trails', 'safari-phone', 'safari-laptop']],
  [/^test\/ui\/lib\/polishchecks\.js$/, () => ['polish', 'safari-phone', 'safari-laptop']],
  [/^test\/ui\/lib\/soschecks\.js$/, () => ['sos', 'safari-phone', 'safari-laptop']],
  [/^(test\/ui\/lib\/consentchecks\.js|test\/ui\/consent\.e2e\.cjs|src\/usage\.js)$/, () => ['consent', 'safari-phone', 'safari-laptop']],
  [/^test\/ui\/lib\/rainychecks\.js$/, () => ['rainy', 'safari-phone', 'safari-laptop']],
  [/^test\/ui\/lib\/keychecks\.js$/, () => ['keys', 'safari-phone', 'safari-laptop']],
  [/^src\/temps\.js$/, () => ['keys', 'safari-phone', 'safari-laptop']],
  [/^test\/ui\/lib\/startchecks\.js$/, () => ['starts', 'safari-phone', 'safari-laptop']],
  [/^test\/ui\/lib\/hikechecks\.js$/, () => ['hikes', 'safari-phone', 'safari-laptop']],
  [/^test\/ui\/lib\/iconchecks\.js$/, () => ['icons', 'safari-phone', 'safari-laptop', 'safari-brand']],
  [/^test\/ui\/lib\/textchecks\.js$/, () => ['text', 'safari-phone', 'safari-laptop']],
  [/^test\/ui\/lib\/welcomechecks\.js$/, () => ['welcome', 'safari-phone', 'safari-laptop', 'safari-brand']],
  [/^assets\/welcome\//, () => ['welcome', 'safari-phone', 'safari-laptop']],
  [/^test\/ui\/lib\/skychecks\.js$/, () => ['sky', 'safari-phone', 'safari-laptop']],
  [/^(src\/(sky|starcat)\.js)$/, () => ['sky', 'smooth', 'devices', 'safari-phone', 'safari-laptop']],
  [/^test\/ui\/lib\/timelinechecks\.js$/, () => ['timeline', 'safari-phone', 'safari-laptop']],
  [/^test\/ui\/lib\/trackpadchecks\.js$/, () => ['trackpad', 'safari-phone', 'safari-laptop']],
  [/^test\/ui\/lib\/(app|gesture)checks\.js$/, () => SAFARI_ALL],
  [/^(test\/ui\/lib\/brandchecks\.js|brands\/)/, () => ['brand', 'safari-brand', 'safari-phone', 'safari-laptop']],
  [/^(test\/ui\/webkit\/|scripts\/safari_test\.sh$)/, () => SAFARI_ALL],
  [/^(src\/(trails|contours)\.js|data\/trails\.json)$/, () => ['trails', 'text', 'layout', 'devices', 'safari-phone', 'safari-laptop']],
  [/^src\/camera\.js$/, () => ['gestures', 'trackpad', 'markers', 'devices', ...SAFARI_ALL]],
  [/^src\/governor\.js$/, () => ['smooth', 'startup', 'trails', 'polish']],
  [/^(README\.md|CLAUDE\.md|docs\/|\.claude\/|api\/|server\/|scripts\/(?!safari_test\.sh|ui_test\.mjs)|test\/[^/]+\.test\.mjs$|test\/ui\/shots\/)/, () => []],
];
function changedJobs() {
  const git = (c) => execSync(`git ${c}`, { cwd: root, encoding: 'utf8' }).split('\n').filter(Boolean);
  let base; try { base = git('merge-base HEAD origin/main')[0]; } catch { base = 'HEAD'; }
  const files = [...new Set([...git(`diff --name-only ${base}`), ...git('ls-files --others --exclude-standard')])];
  const want = new Set();
  for (const f of files) {
    const rule = AFFECTS.find(([re]) => re.test(f));
    if (!rule) { console.log(`${f} can affect every check: running them all`); return ALL.map((j) => j[0]); }
    rule[1](f.match(rule[0])).forEach((n) => want.add(n));
  }
  console.log(`changed: ${files.join(', ') || 'nothing'}`);
  return [...want];
}

let names = args.length ? args : changed ? changedJobs() : ALL.map((j) => j[0]);
let jobs = ALL.filter((j) => names.includes(j[0]) && !(onlyChrome && j[1] !== 'chrome') && !(onlySafari && j[1] !== 'safari'));
for (const n of names) if (!ALL.some((j) => j[0] === n)) { console.error(`no job "${n}"; jobs: ${ALL.map((j) => j[0]).join(' ')}`); process.exit(2); }
jobs.sort((a, b) => b[3] - a[3]); // longest first
if (!jobs.length) { console.log('no UI job is affected'); process.exit(0); }
if (list) { console.log(jobs.map((j) => j[0]).join(' ')); process.exit(0); }
if (jobs.some((j) => j[1] === 'safari')) execSync('bash scripts/safari_test.sh --setup', { cwd: root, stdio: 'inherit' }); // install once, before jobs share it

const results = [], t0 = Date.now();
const fmt = (ms) => `${(ms / 1000).toFixed(0)} s`;
function run([name, , [cmd, argv]]) {
  return new Promise((done) => {
    const start = Date.now(), file = join(logs, `${name}.log`), out = createWriteStream(file);
    const ch = spawn(cmd, argv, { cwd: root, stdio: ['ignore', 'pipe', 'pipe'] });
    ch.stdout.pipe(out, { end: false }); ch.stderr.pipe(out, { end: false });
    ch.on('close', (code) => {
      out.end(() => {
        const text = readFileSync(file, 'utf8'), ms = Date.now() - start;
        const fails = text.split('\n').filter((l) => /^FAIL/.test(l)).length, ok = code === 0;
        console.log(`\n===== ${name}: ${ok ? 'passed' : 'FAILED'} in ${fmt(ms)} (log ${file})`);
        process.stdout.write(text.split('\n').filter((l) => !/^\[agent-proxy\]|^- \S+:443 |^If you need a host|^Use the Read tool|^npm notice/.test(l)).join('\n'));
        results.push({ name, ok, ms, fails });
        done();
      });
    });
  });
}
async function pool(list, n) {
  const queue = [...list]; let launched = 0;
  await Promise.all(Array.from({ length: Math.min(n, queue.length) }, async () => {
    while (queue.length) {
      const j = queue.shift();
      // start a few seconds apart: two xvfb-run -a starting at once can pick the same display
      const wait = launched++ * 3000 - (Date.now() - t0); if (wait > 0) await new Promise((r) => setTimeout(r, wait));
      await run(j);
    }
  }));
}
await pool(jobs.filter((j) => j[4] !== 'alone'), jobsAtOnce);
for (const j of jobs.filter((j) => j[4] === 'alone')) await run(j);

console.log(`\n===== summary (${jobs.length} jobs, ${jobsAtOnce} at a time, ${fmt(Date.now() - t0)} in all)`);
for (const r of results) console.log(`${r.ok ? 'PASS' : 'FAIL'} ${r.name.padEnd(16)} ${fmt(r.ms).padStart(6)}${r.fails ? `  ${r.fails} failed checks` : ''}`);
const bad = results.filter((r) => !r.ok);
console.log(bad.length ? `${bad.length} FAILED: ${bad.map((r) => r.name).join(' ')}` : 'ALL PASS');
process.exitCode = bad.length ? 1 : 0;
