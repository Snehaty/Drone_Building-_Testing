import { chromium, type Page } from 'playwright';
import { io } from 'socket.io-client';

const APP = 'http://localhost:5173', API = 'http://localhost:4000/api';
const OUT = process.env.OUT ?? '.';
const setBugs = (active: string[]) => fetch(API + '/control/bugs', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ active }) });
const results: [string, boolean, string][] = [];
const check = (name: string, ok: boolean, detail = '') => { results.push([name, ok, detail]); console.log(ok ? 'PASS' : 'FAIL', name, detail); };
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');

await setBugs([]);
const browser = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const geo = (lat: number, lon: number) => ({ geolocation: { latitude: lat, longitude: lon }, permissions: ['geolocation'] as string[] });
const [oc, rc, mc] = [
  await browser.newContext({ viewport: { width: 1280, height: 900 }, ...geo(18.5613, 73.6944) }),
  await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, ...geo(18.562, 73.695) }),
  await browser.newContext({ viewport: { width: 1280, height: 900 }, ...geo(18.5605, 73.693) }),
];
const [o, r, m] = [await oc.newPage(), await rc.newPage(), await mc.newPage()];
await o.goto(APP); await o.getByLabel('Incident name').fill('Gap check'); await o.getByLabel('Your name').fill('Asha');
await o.getByTestId('start-submit').click(); await o.waitForURL(/\/room\//);
const incidentId = o.url().split('/room/')[1];
await o.getByTestId('invite-btn').click();
const link = await o.getByTestId('invite-link').inputValue();
const joinToken = new URL(link).searchParams.get('t')!;
for (const [p, n] of [[r, 'Ravi'], [m, 'Meena']] as const) { await p.goto(link); await p.getByTestId('join-name').fill(n); await p.getByTestId('join-submit').click(); await p.waitForURL(/\/room\//); }
await o.waitForTimeout(2500);

const tab = (p: Page, t: string) => p.getByTestId(`tab-${t}`).click();
const objs = (p: Page, kind: string) => p.getByTestId('map-objects').locator(`li[data-kind="${kind}"]`).evaluateAll((els) => els.map((e) => ({ text: e.textContent, shape: e.getAttribute('data-shape'), lat: Number(e.getAttribute('data-lat')), lon: Number(e.getAttribute('data-lon')), points: e.getAttribute('data-points') })));

/* 1. pick a place by tapping the map */
await tab(o, 'mark');
await o.getByTestId('mark-label').fill('Picked on map');
await o.getByTestId('mark-pick').click();
const box = (await o.getByTestId('map-canvas').boundingBox())!;
await o.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
const picked = o.getByTestId('mark-points').locator('li');
check('map tap adds a point to the draft', (await picked.count()) === 1);
const pl = Number(await picked.first().getAttribute('data-lat')), plo = Number(await picked.first().getAttribute('data-lon'));
check('tapped point is where the camera was looking (incident site)', Math.abs(pl - 18.5613) < 0.002 && Math.abs(plo - 73.6944) < 0.002, `${pl.toFixed(5)},${plo.toFixed(5)}`);
await o.getByTestId('mark-submit').click();
await o.waitForTimeout(2500);
const seen = await Promise.all([o, r, m].map((p) => objs(p, 'marker')));
check('tapped mark reaches all three at the same spot', seen.every((s) => s.length === 1 && Math.abs(s[0].lat - pl) < 1e-5 && Math.abs(s[0].lon - plo) < 1e-5), JSON.stringify(seen.map((s) => s.length)));

/* 2. attach a photo */
await tab(r, 'mark');
await r.getByTestId('mark-category').selectOption('sighting');
await r.getByTestId('mark-label').fill('Person on roof');
await r.getByTestId('mark-image').setInputFiles({ name: 'roof.png', mimeType: 'image/png', buffer: PNG });
await r.getByTestId('mark-coords').fill('18.5624, 73.6955'); await r.getByTestId('mark-add-coords').click();
await r.getByTestId('mark-submit').click();
await tab(m, 'mark');
await m.locator('[data-testid="mark-item"][data-label="Person on roof"] img').waitFor({ timeout: 10000 }).catch(() => undefined);
const img = m.locator('[data-testid="mark-item"][data-label="Person on roof"] img');
check('photo shared with the mark shows for others', (await img.count()) === 1 && (await img.evaluate((e: HTMLImageElement) => e.naturalWidth)) > 0);

/* 3. edit the shape of an area: the old boundary stops applying */
await tab(o, 'mark');
await o.getByTestId('mark-kind-area').click();
await o.getByTestId('mark-category').selectOption('no-go');
await o.getByTestId('mark-label').fill('No-go zone');
for (const c of ['18.5600, 73.6900', '18.5600, 73.6990', '18.5650, 73.6990']) { await o.getByTestId('mark-coords').fill(c); await o.getByTestId('mark-add-coords').click(); }
await o.getByTestId('mark-submit').click();
await o.waitForTimeout(2000);
await o.locator('[data-testid="mark-item"][data-label="No-go zone"] [data-testid="mark-edit"]').click();
await o.getByTestId('mark-coords').fill('18.5650, 73.6900'); await o.getByTestId('mark-add-coords').click();
await o.getByTestId('mark-submit').click();
await o.waitForTimeout(2500);
const areas = await Promise.all([o, r, m].map(async (p) => (await objs(p, 'marker')).filter((x) => x.shape === 'area')));
check('area grew to 4 corners for everyone, only one area exists', areas.every((a) => a.length === 1 && a[0].points?.split(';').length === 4), JSON.stringify(areas.map((a) => a.map((x) => x.points?.split(';').length))));

/* 4. ask the drone team */
await tab(r, 'overview');
await r.getByText('Ask the drone team').click();
await r.getByTestId('req-text').fill('Check behind building C');
await r.getByTestId('req-send').click();
await tab(o, 'overview');
await o.getByText('Ask the drone team').click();
await o.waitForTimeout(2500);
const reqs = await o.getByTestId('req-item').allInnerTexts();
check('request reaches the drone team with who, what and where', reqs.length === 1 && /Ravi/.test(reqs[0]) && /building C/.test(reqs[0]) && /18\.56200, 73\.69500/.test(reqs[0]), reqs[0] ?? 'none');

/* 5. phone layout screenshots (Ravi is on a 390 px phone) */
await tab(r, 'mark'); await r.screenshot({ path: `${OUT}/phone-mark.png` });
await tab(r, 'chat'); await r.screenshot({ path: `${OUT}/phone-chat.png` });
const noHScroll = await r.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);
check('phone: no sideways scrolling on the Chat tab', noHScroll);
await tab(r, 'mark');
check('phone: no sideways scrolling on the Mark tab', await r.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1));

/* 6. protocol level: a retried action (same clientMsgId) after a reconnect must not be applied twice */
async function protocolRetry() {
  const credsRaw = await r.evaluate((id) => localStorage.getItem(`incident-session:${id}`), incidentId);
  const key = JSON.parse(credsRaw!).key;
  const send = (sock: ReturnType<typeof io>) => new Promise((res) => sock.emit('cmd', { type: 'chat', data: { text: 'retry me' }, clientMsgId: 'same-id-1' }, res));
  for (let i = 0; i < 2; i++) { // two separate connections = a reconnect
    const s = io(`http://localhost:4000/incident`, { auth: { incidentId, participantKey: key, lastSeq: 0 }, transports: ['websocket'] });
    await new Promise((res) => s.on('snapshot', res));
    await send(s);
    s.close();
  }
  await new Promise((res) => setTimeout(res, 800));
  return (await o.getByTestId('chat-msg').evaluateAll((els) => els.filter((e) => e.getAttribute('data-text') === 'retry me').length));
}
await tab(o, 'chat');
check('healthy: retry after reconnect produces one message', (await protocolRetry()) === 1);
await setBugs(['retry-duplicates']);
const dup = await (async () => {
  const credsRaw = await r.evaluate((id) => localStorage.getItem(`incident-session:${id}`), incidentId);
  const key = JSON.parse(credsRaw!).key;
  for (let i = 0; i < 2; i++) {
    const s = io(`http://localhost:4000/incident`, { auth: { incidentId, participantKey: key, lastSeq: 0 }, transports: ['websocket'] });
    await new Promise((res) => s.on('snapshot', res));
    await new Promise((res) => s.emit('cmd', { type: 'chat', data: { text: 'retry 2' }, clientMsgId: 'same-id-2' }, res));
    s.close();
  }
  await new Promise((res) => setTimeout(res, 800));
  return o.getByTestId('chat-msg').evaluateAll((els) => els.filter((e) => e.getAttribute('data-text') === 'retry 2').length);
})();
check('bug retry-duplicates: the same retry now shows twice', dup === 2, `count=${dup}`);

/* 7. chat-leak in a browser */
await setBugs(['chat-leak']);
await tab(o, 'chat');
await o.getByTestId('chat-to-all').click();
await o.locator('[data-testid^="chat-to-p_"][data-name="Ravi"]').click();
await o.getByTestId('chat-input').fill('only for Ravi');
await o.getByTestId('chat-send').click();
await tab(m, 'chat');
await m.waitForTimeout(2500);
const leaked = await m.getByTestId('chat-msg').evaluateAll((els) => els.some((e) => e.getAttribute('data-text') === 'only for Ravi'));
check('bug chat-leak: Meena can read a message addressed to Ravi', leaked);

await setBugs([]);
await browser.close();
const bad = results.filter((x) => !x[1]);
console.log(`\n${results.length - bad.length}/${results.length} checks passed`);
process.exit(bad.length ? 1 : 0);
