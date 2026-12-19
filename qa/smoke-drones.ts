import { chromium, type Page } from 'playwright';

const APP = 'http://localhost:5173';
const API = 'http://localhost:4000/api';
const OUT = process.env.OUT ?? '.';
const post = (p: string, body: unknown) => fetch(API + p, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });

await post('/control/sim', { action: 'reset' });
await post('/control/sim', { action: 'start' });
await post('/control/command', { deviceId: 'drone-1', type: 'takeoff' });

const browser = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, geolocation: { latitude: 18.5613, longitude: 73.6944 }, permissions: ['geolocation'] });
const page = await ctx.newPage();
await page.goto(APP);
await page.getByLabel('Incident name').fill('Drone check');
await page.getByLabel('Your name').fill('Asha');
await page.getByTestId('start-submit').click();
await page.waitForURL(/\/room\//);
await page.waitForTimeout(22000); // let it climb and start flying

async function read(p: Page) {
  const card = p.getByTestId('drone-card');
  const rows = await card.getByTestId('drone-row').evaluateAll((els) =>
    els.map((e) => ({ attr: e.getAttribute('data-attr'), state: e.getAttribute('data-state'), fields: Object.fromEntries([...e.querySelectorAll('[data-field]')].map((f) => [f.getAttribute('data-field'), f.getAttribute('data-value')])) })));
  const map = await p.getByTestId('map-objects').locator('li[data-kind="drone"]').evaluateAll((els) => els.map((e) => ({ id: e.getAttribute('data-id'), lat: Number(e.getAttribute('data-lat')), lon: Number(e.getAttribute('data-lon')), state: e.getAttribute('data-state') })));
  return { rows, map, link: await p.getByTestId('drone-link').innerText() };
}
const truth = async () => (await (await fetch(API + '/control/state')).json()).drones['drone-1'];

let ui = await read(page);
let t = await truth();
const pos = ui.rows.find((r) => r.attr === 'global_position')!;
const mapDrone = ui.map.find((m) => m.id === 'obj:drone:drone-1')!;
console.log('truth   ', t.status, t.latitude, t.longitude, 'h', t.height);
console.log('panel   ', pos.fields['global_position.position.latitude'], pos.fields['global_position.position.longitude'], 'h', pos.fields['global_position.position.height']);
console.log('map     ', mapDrone.lat, mapDrone.lon);
const near = (a: number, b: number) => Math.abs(a - b) < 1e-4; // ~10 m: the drone moves between our two reads
console.log('map == panel:', near(mapDrone.lat, Number(pos.fields['global_position.position.latitude'])) && near(mapDrone.lon, Number(pos.fields['global_position.position.longitude'])), '| map == simulator truth:', near(mapDrone.lat, t.latitude) && near(mapDrone.lon, t.longitude));
console.log('states  ', ui.rows.map((r) => `${r.attr}:${r.state}`).join(' '), '| link', ui.link);
console.log('flight  ', ui.rows.find((r) => r.attr === 'flight_status')!.fields);
await page.screenshot({ path: `${OUT}/drones-live.png` });

console.log('\n-- inject socket-delay 6000ms');
await post('/control/fault', { kind: 'socket-delay', value: 6000 });
await page.waitForTimeout(9000);
ui = await read(page);
console.log('states  ', ui.rows.map((r) => `${r.attr}:${r.state}`).join(' '), '| link', ui.link);
await fetch(API + '/control/fault', { method: 'DELETE' });

console.log('\n-- inject sim-offline 12s');
await post('/control/fault', { kind: 'sim-offline', seconds: 12 });
await page.waitForTimeout(5000);
ui = await read(page);
console.log('states  ', ui.rows.map((r) => `${r.attr}:${r.state}`).join(' '), '| link', ui.link);
await page.screenshot({ path: `${OUT}/drones-offline.png` });
await page.waitForTimeout(14000);
ui = await read(page);
console.log('recovered', ui.rows.map((r) => `${r.attr}:${r.state}`).join(' '), '| link', ui.link);
await post('/control/command', { deviceId: 'drone-1', type: 'land' });
await browser.close();
