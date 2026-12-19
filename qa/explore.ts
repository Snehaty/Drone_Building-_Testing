/**
 * Exploration harness for the qa-explore skill: walks the six "moments that matter" as a stressed
 * responder (phone) and a commander (desktop) and saves a screenshot plus the visible text at each one.
 * It judges nothing itself: an agent reads the output (screens + text) and decides by meaning.
 *   npx tsx explore.ts [outDir]
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { launch, T, faults, sim, sleep, type Scenario } from './lib/kit';
import { placeMark, sendChat, tab } from './scenarios/helpers';

const out = process.argv[2] ?? `explore-out/${new Date().toISOString().replace(/[:.]/g, '-')}`;
mkdirSync(out, { recursive: true });
const browser = await launch();
const t = new T(browser, { id: 'explore', title: 'explore', level: 'L3', category: 'usability', reqs: [], run: async () => {} } as Scenario, 1, out);
const notes: string[] = [];
const shot = async (a: { name: string; page: import('playwright').Page }, moment: string) => {
  const file = `${moment}-${a.name}.png`;
  await a.page.screenshot({ path: `${out}/${file}` });
  const text = (await a.page.evaluate(() => document.body.innerText)).replace(/\n{2,}/g, '\n').slice(0, 1800);
  notes.push(`## ${moment} (${a.name})\n![](${file})\n\n\`\`\`\n${text}\n\`\`\`\n`);
};

await faults.clear(); await sim.reset(); await sim.start();
await sim.command('drone-2', 'takeoff');
const asha = await t.actor('Asha', 'desktop', [18.5613, 73.6944]);
const ravi = await t.actor('Ravi', 'phone', [18.562, 73.695]);
const meena = await t.actor('Meena', 'phone', [18.5605, 73.693]);

// 1. someone opens the invite link cold
await t.startIncident(asha, 'Chemical plant fire');
await ravi.page.goto(t.incident!.link);
await ravi.page.waitForTimeout(800);
await shot(ravi, '1-cold-invite');
await ravi.page.getByTestId('join-name').fill('Ravi'); await ravi.page.getByTestId('join-submit').click(); await ravi.page.waitForURL(/\/room\//);
await sleep(2500);

// 2. a late joiner enters mid-incident
await placeMark(ravi, 'point', 'hazard', 'Gas cylinder venting', ['18.5622, 73.6951']);
await placeMark(asha, 'area', 'no-go', 'No-go zone', ['18.5600, 73.6900', '18.5600, 73.6990', '18.5650, 73.6990']);
await sendChat(asha, 'ALL CREWS PULL BACK from the east side', { urgent: true });
await sendChat(asha, 'Ravi, hold at the gate', { to: 'Ravi' });
await sleep(20000);
await meena.page.goto(t.incident!.link);
await meena.page.getByTestId('join-name').fill('Meena'); await meena.page.getByTestId('join-submit').click(); await meena.page.waitForURL(/\/room\//);
await sleep(3000);
await shot(meena, '2-late-joiner');
await shot(asha, '2-commander-view');

// 3. a drone feed goes quiet
await faults.set('sim-offline', { seconds: 40 });
await sleep(14000);
await shot(asha, '3-drone-feed-offline');
await faults.clear(); await sim.start();

// 4. private message beside a broadcast
await tab(ravi, 'chat'); await sleep(1500);
await shot(ravi, '4-private-and-broadcast');
await tab(meena, 'chat'); await sleep(800);
await shot(meena, '4-bystander-chat');

// 5. connection drops while typing
await faults.set('socket-refuse'); await faults.set('socket-kick');
await sleep(2000);
await ravi.page.getByTestId('chat-input').fill('Heavy smoke at the gate, need medics');
await ravi.page.getByTestId('chat-send').click();
await sleep(1500);
await shot(ravi, '5-offline-send');
await faults.clear();
await sleep(9000);
await shot(ravi, '5-after-reconnect');

// 6. the incident ends
await asha.page.getByTestId('end-incident').click(); await asha.page.getByTestId('end-confirm').click();
await sleep(3000);
await shot(ravi, '6-ended-phone');
await shot(asha, '6-ended-commander');

writeFileSync(`${out}/observations.md`, `# Exploration capture\n\n${notes.join('\n')}`);
await t.finish(false);
await browser.close();
console.log(`captured ${notes.length} screens -> ${out}`);
