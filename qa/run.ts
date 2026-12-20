/**
 * The blind tester. It is told nothing about which defect (if any) is switched on:
 * it opens the product like a user, checks it against the requirements-derived oracle, and reports.
 *   npx tsx run.ts [--only id,id] [--level L1,L2] [--retries 1] [--out reports/x]
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { launch, T, type Scenario, type Finding } from './lib/kit';
import { API, faults, sim, json } from './lib/oracle';
import { renderHtml } from './lib/report';
import { scenarios as l1 } from './scenarios/l1';
import { scenarios as l2 } from './scenarios/l2';
import { scenarios as l3 } from './scenarios/l3';
import { scenarios as video } from './scenarios/video';
import { scenarios as coverage } from './scenarios/coverage';

const arg = (n: string) => { const i = process.argv.indexOf(`--${n}`); return i > 0 ? process.argv[i + 1] : undefined; };
const only = arg('only')?.split(',');
const skip = arg('skip')?.split(',') ?? [];
const levels = arg('level')?.split(',');
const retries = Number(arg('retries') ?? 1);
const stamp = new Date().toISOString().replace(/[:.]/g, '-');
const outDir = arg('out') ?? `reports/${stamp}`;
mkdirSync(outDir, { recursive: true });

const all: Scenario[] = [...l1, ...l2, ...video, ...l3, ...coverage].filter((s) => (!only || only.includes(s.id)) && !skip.includes(s.id) && (!levels || levels.includes(s.level)));

export interface Result { id: string; title: string; level: string; category: string; reqs: string[]; status: 'pass' | 'fail' | 'flaky' | 'skipped' | 'error'; attempts: number; ms: number; findings: Finding[]; note?: string }

const ping = await json('/control/bugs').catch(() => null);
if (!ping || ping.status !== 200) { console.error('The product is not reachable. Start it with `npm run dev` in the repo root.'); process.exit(2); }

// Environment check: a tester must not blame the product for a broken test world.
const world = await sim.state().catch(() => null);
const have = Object.keys(world?.drones ?? {}).sort().join(',');
if (have !== 'drone-1,drone-2,drone-3,drone-4') {
  console.error(`The simulator world is not intact (drones: ${have || 'none'}). Restart \`npm run dev\` and run again.`);
  process.exit(2);
}
const browser = await launch();
const results: Result[] = [];
for (const sc of all) {
  const t0 = Date.now();
  let findings: Finding[] = [], attempts = 0, status: Result['status'] = 'pass', note: string | undefined;
  if (sc.needs === 'video') {
    const v = await fetch(API.replace(/\/api$/, '') + '/api/health').then((r) => r.json()).catch(() => null);
    if (v?.video !== 'up') { results.push({ ...meta(sc), status: 'skipped', attempts: 0, ms: 0, findings: [], note: 'video server not running' }); console.log(`SKIP  ${sc.id}`); continue; }
  }
  const failedAttempts: Finding[][] = [];
  for (let a = 1; a <= retries + 1; a++) {
    attempts = a;
    await faults.clear().catch(() => {});
    const t = new T(browser, sc, a, outDir);
    let threw: Error | undefined;
    try { await Promise.race([sc.run(t), new Promise((_, rej) => setTimeout(() => rej(new Error(`scenario timed out after ${(sc.timeoutMs ?? 150000) / 1000} s`)), sc.timeoutMs ?? 150000))]); }
    catch (e) { threw = e as Error; t.findings.push({ check: 'the scenario could run to the end', expected: 'completes', actual: threw.message.split('\n')[0] }); }
    const failed = await t.finish(false);
    await faults.clear().catch(() => {});
    if (!failed) { status = failedAttempts.length ? 'flaky' : 'pass'; findings = failedAttempts.length ? failedAttempts[0] : []; break; }
    failedAttempts.push(t.findings); findings = t.findings; status = threw ? 'error' : 'fail';
  }
  note = status === 'flaky' ? 'failed once, passed on retry: reported, not counted as a defect' : undefined;
  results.push({ ...meta(sc), status, attempts, ms: Date.now() - t0, findings, note });
  console.log(`${status.toUpperCase().padEnd(5)} ${sc.id} (${attempts} try, ${((Date.now() - t0) / 1000).toFixed(0)}s)`);
  for (const f of findings) console.log(`        - ${f.check}: expected ${f.expected}; got ${f.actual}`);
}
await browser.close();
void sim;

function meta(s: Scenario) { return { id: s.id, title: s.title, level: s.level, category: s.category, reqs: s.reqs }; }
const confirmed = results.filter((r) => r.status === 'fail' || r.status === 'error');
const summary = { at: new Date().toISOString(), total: results.length, passed: results.filter((r) => r.status === 'pass').length, flaky: results.filter((r) => r.status === 'flaky').length, skipped: results.filter((r) => r.status === 'skipped').length, failed: confirmed.length, verdict: confirmed.length ? 'DEFECTS FOUND' : 'HEALTHY' };
writeFileSync(`${outDir}/report.json`, JSON.stringify({ summary, results }, null, 2));
writeFileSync(`${outDir}/report.html`, renderHtml(summary, results));
console.log(`\n${summary.verdict}: ${summary.passed} passed, ${summary.failed} failed, ${summary.flaky} flaky, ${summary.skipped} skipped  ->  ${outDir}/report.html`);
process.exit(confirmed.length ? 1 : 0);
