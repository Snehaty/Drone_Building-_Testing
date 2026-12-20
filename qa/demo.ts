/**
 * One-command demo for the video:
 *   npx tsx demo.ts chat-leak [more-bugs...]    turn bugs on, run the blind tester on a quick panel, open the report, turn bugs off
 *   npx tsx demo.ts                            healthy run: the tester should say HEALTHY
 * The tester itself is not told which bug is on; it only gets a list of scenarios to run (the quick panel below).
 */
import { spawnSync } from 'node:child_process';
import { post, json } from './lib/oracle';

const bugs = process.argv.slice(2);
const PANEL = ['l1-start-join', 'l1-end-incident', 'l3-chat-privacy', 'l3-shared-picture', 'l3-network-recovery', 'l2-video-frozen', 'l2-freshness'];
const out = `reports/demo-${Date.now()}`;

const available: string[] = (await json('/control/bugs')).body.available;
for (const b of bugs) if (!available.includes(b)) { console.error(`unknown bug "${b}". Available: ${available.join(', ')}`); process.exit(2); }

await post('/control/bugs', { active: bugs });
console.log(bugs.length ? `\n(Bugs switched on out of sight: ${bugs.length}. The tester is not told which.)\n` : '\n(No bug switched on.)\n');
try {
  const r = spawnSync('npx', ['tsx', 'run.ts', '--only', PANEL.join(','), '--retries', '1', '--out', out], { stdio: 'inherit' });
  spawnSync('open', [`${out}/report.html`]);
  console.log(`\nReport: ${out}/report.html  (tester exit code ${r.status})`);
} finally {
  await post('/control/bugs', { active: [] });
  console.log('Bugs switched off again.');
}
