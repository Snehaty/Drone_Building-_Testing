import { chromium, type Page } from 'playwright';
const APP = 'http://localhost:5173', API = 'http://localhost:4000/api';
const setBugs = (active: string[]) => fetch(API + '/control/bugs', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ active }) });
const browser = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });

async function room(bugs: string[]) {
  await setBugs(bugs);
  const geo = { geolocation: { latitude: 18.5613, longitude: 73.6944 }, permissions: ['geolocation'] as string[] };
  const oc = await browser.newContext({ viewport: { width: 1280, height: 900 }, ...geo });
  const rc = await browser.newContext({ viewport: { width: 1280, height: 900 }, ...geo });
  const [o, r] = [await oc.newPage(), await rc.newPage()];
  await o.goto(APP); await o.getByLabel('Incident name').fill('B'); await o.getByLabel('Your name').fill('Asha');
  await o.getByTestId('start-submit').click(); await o.waitForURL(/room/);
  await o.getByTestId('invite-btn').click();
  await r.goto(await o.getByTestId('invite-link').inputValue());
  await r.getByTestId('join-name').fill('Ravi'); await r.getByTestId('join-submit').click(); await r.waitForURL(/room/);
  await o.waitForTimeout(2000);
  return { o, r, rc };
}
const marks = (p: Page) => p.getByTestId('map-objects').locator('li[data-kind="marker"]').count();
async function mark(p: Page, label: string) {
  await p.getByTestId('tab-mark').click(); await p.getByTestId('mark-label').fill(label);
  await p.getByTestId('mark-coords').fill('18.562, 73.695'); await p.getByTestId('mark-add-coords').click(); await p.getByTestId('mark-submit').click();
}

const fault = (body: unknown) => fetch(API + '/control/fault', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
for (const bugs of [[], ['outbox-drop']]) {
  console.log(`--- connection dropped for real (server fault), bugs=${JSON.stringify(bugs)}`);
  const { o, r, rc } = await room(bugs);
  await fault({ kind: 'socket-refuse', seconds: 8 });
  await fault({ kind: 'socket-kick' });
  await r.getByTestId('link-banner').waitFor({ timeout: 15000 });
  await mark(r, 'Made while disconnected');
  await r.waitForTimeout(12000);
  console.log('owner sees marks:', await marks(o), '| ravi pending left:', await r.getByTestId('mark-pending').count(), '| ravi banner gone:', (await r.getByTestId('link-banner').count()) === 0);
  await o.context().close(); await rc.close();
}
console.log('--- marker-remove-local: owner removes a mark Ravi placed');
{ const { o, r, rc } = await room(['marker-remove-local']);
  await mark(r, 'Hazard'); await o.waitForTimeout(2000);
  await o.getByTestId('tab-mark').click();
  await o.locator('[data-testid="mark-item"] [data-testid="mark-remove"]').click(); await o.waitForTimeout(2000);
  console.log('owner sees:', await marks(o), '| ravi sees:', await marks(r), '(healthy build: both 0)');
  await o.context().close(); await rc.close(); }
await setBugs([]);
await browser.close();
