import { chromium } from 'playwright';

const APP = 'http://localhost:5173';
const OUT = process.env.OUT ?? '.';
const browser = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });

const owner = await browser.newContext({ viewport: { width: 1280, height: 800 }, geolocation: { latitude: 18.5613, longitude: 73.6944 }, permissions: ['geolocation'] });
const op = await owner.newPage();
op.on('console', (m) => m.type() === 'error' && console.log('[owner console]', m.text()));
await op.goto(APP);
await op.getByLabel('Incident name').fill('Warehouse fire');
await op.getByLabel('Your name').fill('Asha');
await op.getByTestId('start-submit').click();
await op.waitForURL(/\/room\//);
await op.getByTestId('invite-btn').click();
const link = await op.getByTestId('invite-link').inputValue();
console.log('invite link:', link);

const field = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, geolocation: { latitude: 18.5622, longitude: 73.6955 }, permissions: ['geolocation'] });
const fp = await field.newPage();
fp.on('console', (m) => m.type() === 'error' && console.log('[field console]', m.text()));
await fp.goto(link);
await fp.getByTestId('join-name').fill('Chief Rao');
await fp.getByTestId('join-submit').click();
await fp.waitForURL(/\/room\//);

await op.waitForTimeout(7000);
for (const [who, page] of [['owner', op], ['field', fp]] as const) {
  const rows = await page.getByTestId('roster-row').evaluateAll((els) => els.map((e) => `${e.getAttribute('data-name')}:${e.getAttribute('data-state')}`));
  const objs = await page.getByTestId('map-objects').locator('li').evaluateAll((els) => els.map((e) => `${e.getAttribute('data-id')}@${e.getAttribute('data-lat')},${e.getAttribute('data-lon')}[${e.getAttribute('data-state') ?? ''}]`));
  console.log(who, 'roster', rows, '\n  map', objs, '\n  timer', await page.getByTestId('room-timer').innerText());
}
await op.screenshot({ path: `${OUT}/owner.png` });
await fp.screenshot({ path: `${OUT}/field.png` });
await browser.close();
