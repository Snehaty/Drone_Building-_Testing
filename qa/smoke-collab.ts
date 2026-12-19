import { chromium, type Page } from 'playwright';

const APP = 'http://localhost:5173';
const OUT = process.env.OUT ?? '.';
const browser = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const geo = (lat: number, lon: number) => ({ geolocation: { latitude: lat, longitude: lon }, permissions: ['geolocation'] as string[] });

const ownerCtx = await browser.newContext({ viewport: { width: 1280, height: 900 }, ...geo(18.5613, 73.6944) });
const raviCtx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, ...geo(18.562, 73.695) });
const meenaCtx = await browser.newContext({ viewport: { width: 1280, height: 900 }, ...geo(18.5605, 73.693) });
const [o, r, m] = await Promise.all([ownerCtx.newPage(), raviCtx.newPage(), meenaCtx.newPage()]);

await o.goto(APP);
await o.getByLabel('Incident name').fill('Collab check');
await o.getByLabel('Your name').fill('Asha');
await o.getByTestId('start-submit').click();
await o.waitForURL(/\/room\//);
await o.getByTestId('invite-btn').click();
const link = await o.getByTestId('invite-link').inputValue();
for (const [page, name] of [[r, 'Ravi'], [m, 'Meena']] as const) {
  await page.goto(link);
  await page.getByTestId('join-name').fill(name);
  await page.getByTestId('join-submit').click();
  await page.waitForURL(/\/room\//);
}
await o.waitForTimeout(2500);

const tab = (p: Page, t: string) => p.getByTestId(`tab-${t}`).click();
async function place(p: Page, kind: 'point' | 'line' | 'area', category: string, label: string, coords: string[]) {
  await tab(p, 'mark');
  await p.getByTestId(`mark-kind-${kind}`).click();
  await p.getByTestId('mark-category').selectOption(category);
  await p.getByTestId('mark-label').fill(label);
  for (const c of coords) { await p.getByTestId('mark-coords').fill(c); await p.getByTestId('mark-add-coords').click(); }
  await p.getByTestId('mark-submit').click();
}
const mapMarks = (p: Page) => p.getByTestId('map-objects').locator('li[data-kind="marker"]').evaluateAll((els) => els.map((e) => `${e.getAttribute('data-shape')}|${e.getAttribute('data-category')}|${e.textContent}|${e.getAttribute('data-points') ?? e.getAttribute('data-lat') + ',' + e.getAttribute('data-lon')}`));
const chatLog = (p: Page) => p.getByTestId('chat-msg').evaluateAll((els) => els.map((e) => `${e.getAttribute('data-from')}[${e.getAttribute('data-scope')}]:${e.getAttribute('data-text')}`));

console.log('== 1. Ravi places a hazard, Asha draws a no-go area');
await place(r, 'point', 'hazard', 'Gas cylinder venting', ['18.5622, 73.6951']);
await place(o, 'area', 'no-go', 'No-go zone', ['18.5600, 73.6900', '18.5600, 73.6990', '18.5650, 73.6990']);
await o.waitForTimeout(2500);
for (const [n, p] of [['owner', o], ['ravi ', r], ['meena', m]] as const) console.log(n, await mapMarks(p));

console.log('\n== 2. direct message to Ravi only; urgent message to all');
await tab(o, 'chat');
await o.getByTestId('chat-to-all').click();
await o.getByTestId('chat-input').waitFor();
await o.locator('[data-testid^="chat-to-p_"][data-name="Ravi"]').click();
await o.getByTestId('chat-input').fill('Ravi, move the drone closer?');
await o.getByTestId('chat-send').click();
await o.getByTestId('chat-to-all').click();
await o.getByTestId('chat-input').fill('ALL CREWS PULL BACK');
await o.getByTestId('chat-urgent').check();
await o.getByTestId('chat-send').click();
await o.waitForTimeout(2500);
await tab(r, 'chat'); await tab(m, 'chat');
await o.waitForTimeout(1500);
console.log('ravi  sees', await chatLog(r));
console.log('meena sees', await chatLog(m));
console.log('owner sees', await chatLog(o));
console.log('owner statuses', await o.getByTestId('chat-status').allInnerTexts());
console.log('urgent banner on meena:', await m.getByTestId('urgent-banner').isVisible());
await m.screenshot({ path: `${OUT}/collab-meena.png` });

console.log('\n== 3. Ravi goes offline, sends a message and a mark, comes back');
await raviCtx.setOffline(true);
await r.waitForTimeout(500);
await r.getByTestId('chat-input').fill('Lost signal, will repeat');
await r.getByTestId('chat-send').click();
await place(r, 'point', 'sighting', 'Person on roof', ['18.5624, 73.6955']);
await r.waitForTimeout(1500);
console.log('ravi pending while offline:', await r.getByTestId('mark-pending').count(), 'marks pending; others see roof mark?', (await mapMarks(o)).some((x) => x.includes('Person on roof')));
await raviCtx.setOffline(false);
await r.waitForTimeout(9000);
console.log('after reconnect, owner sees roof marks:', (await mapMarks(o)).filter((x) => x.includes('Person on roof')).length, '| "Lost signal" messages at owner:', (await chatLog(o)).filter((x) => x.includes('Lost signal')).length);
console.log('ravi pending left:', await r.getByTestId('mark-pending').count());

console.log('\n== 4. Asha removes the hazard');
await tab(o, 'mark');
await o.locator('[data-testid="mark-item"][data-label="Gas cylinder venting"] [data-testid="mark-remove"]').click();
await o.waitForTimeout(2500);
for (const [n, p] of [['owner', o], ['ravi ', r], ['meena', m]] as const) console.log(n, (await mapMarks(p)).map((x) => x.split('|')[2]));
await o.screenshot({ path: `${OUT}/collab-owner.png` });
await browser.close();
