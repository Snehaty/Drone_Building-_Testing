/**
 * The bench: the ONLY thing that knows which bug is switched on.
 * For each bug it flips the flag from outside, runs the blind tester (run.ts) as a separate process,
 * then records which scenarios failed. A healthy run is included to prove there are no false alarms.
 *   npx tsx bench.ts [--bugs a,b] [--no-healthy]
 */
import { spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { json, post } from './lib/oracle';

const arg = (n: string) => { const i = process.argv.indexOf(`--${n}`); return i > 0 ? process.argv[i + 1] : undefined; };
const available: string[] = (await json('/control/bugs')).body.available;
const bugs = arg('bugs')?.split(',') ?? available;
const out = `reports/bench-${new Date().toISOString().replace(/[:.]/g, '-')}`;
mkdirSync(out, { recursive: true });

const runs: { bug: string; verdict: string; caught: boolean; failedScenarios: string[]; findings: string[] }[] = [];
for (const bug of [...(process.argv.includes('--no-healthy') ? [] : ['(none)']), ...bugs]) {
  await post('/control/bugs', { active: bug === '(none)' ? [] : [bug] });
  const dir = `${out}/${bug.replace(/[^\w-]/g, '_')}`;
  console.log(`\n=== ${bug} ===`);
  spawnSync('npx', ['tsx', 'run.ts', '--out', dir, '--retries', '1', '--skip', 'l3-soak'], { stdio: 'inherit' });
  const rep = existsSync(`${dir}/report.json`) ? JSON.parse(readFileSync(`${dir}/report.json`, 'utf8')) : null;
  const failed = (rep?.results ?? []).filter((r: any) => r.status === 'fail' || r.status === 'error');
  runs.push({ bug, verdict: rep?.summary.verdict ?? 'NO REPORT', caught: failed.length > 0, failedScenarios: failed.map((r: any) => r.id), findings: failed.flatMap((r: any) => r.findings.slice(0, 2).map((f: any) => `${f.check}`)).slice(0, 3) });
  writeFileSync(`${out}/matrix.json`, JSON.stringify(runs, null, 2));
}
await post('/control/bugs', { active: [] });

const healthy = runs.find((r) => r.bug === '(none)');
const md = ['# Bug matrix', '', `Healthy build: ${healthy ? (healthy.caught ? 'FALSE ALARM' : 'reported healthy') : 'not run'}`, '', '| Injected bug | Caught? | By scenario | What the tester said |', '|---|---|---|---|',
  ...runs.filter((r) => r.bug !== '(none)').map((r) => `| ${r.bug} | ${r.caught ? 'YES' : '**MISSED**'} | ${r.failedScenarios.join(', ')} | ${r.findings.join('; ')} |`),
  '', `Caught ${runs.filter((r) => r.bug !== '(none)' && r.caught).length} of ${runs.filter((r) => r.bug !== '(none)').length}.`].join('\n');
writeFileSync(`${out}/matrix.md`, md);
console.log('\n' + md);
