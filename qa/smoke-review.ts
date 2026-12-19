import { chromium, type Page, type Browser } from 'playwright';

const APP = 'http://localhost:5173', API = 'http://localhost:4000/api';
const OUT = process.env.OUT ?? '.';
const setBugs = (active: string[]) => fetch(API + '/control/bugs', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ active }) });
const results: [string, boolean][] = [];
const check = (name: string, ok: boolean, detail = '') => { results.push([name, ok]); console.log(ok ? 'PASS' : 'FAIL', name, detail); };
const browser = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const geo = (lat: number, lon: number) => ({ geolocation: { latitude: lat, longitude: lon }, permissions: ['geolocation'] as string[] });
const wait = (p: Page, ms: number) => p.waitForTimeout(ms);

/** Runs one whole incident and returns what a reviewer needs. */
async function runIncident(b: Browser, name: string) {
  const oc = await b.newContext({ viewport: { width: 1280, height: 900 }, ...geo(18.5613, 73.6944) });
  const rc = await b.newContext({ viewport: { width: 1280, height: 900 }, ...geo(18.562, 73.695) });
  const o = await oc.newPage(); const r = await rc.newPage();
  await o.goto(APP); await o.getByLabel('Incident name').fill(name); await o.getByLabel('Your name').fill('Asha');
  await o.getByTestId('start-submit').click(); await o.waitForURL(/\/room\//);
  const id = o.url().split('/room/')[1];
  await o.getByTestId('invite-btn').click();
  const link = await o.getByTestId('invite-link').inputValue();
  await r.goto(link); await r.getByTestId('join-name').fill('Ravi'); await r.getByTestId('join-submit').click(); await r.waitForURL(/\/room\//);
  await wait(o, 2500);
  // Ravi reports a person on the roof
  await r.getByTestId('tab-mark').click();
  await r.getByTestId('mark-category').selectOption('sighting'); await r.getByTestId('mark-label').fill('Person on roof');
  await r.getByTestId('mark-coords').fill('18.5624, 73.6955'); await r.getByTestId('mark-add-coords').click(); await r.getByTestId('mark-submit').click();
  await wait(o, 2000);
  // Ravi's phone dies, then the commander orders a pull-back
  await r.close();
  await wait(o, 1500);
  await o.getByTestId('tab-chat').click();
  await o.getByTestId('chat-input').fill('ALL CREWS PULL BACK'); await o.getByTestId('chat-urgent').check(); await o.getByTestId('chat-send').click();
  await wait(o, 1500);
  // Meena joins late
  const mc = await b.newContext({ viewport: { width: 1280, height: 900 }, ...geo(18.5605, 73.693) });
  const m = await mc.newPage();
  await m.goto(link); await m.getByTestId('join-name').fill('Meena'); await m.getByTestId('join-submit').click(); await m.waitForURL(/\/room\//);
  await wait(m, 2500);
  return { o, m, id, link, oc, mc, rc };
}

await setBugs([]);
const { o, m, id, oc, mc, rc } = await runIncident(browser, 'Review check');

/* --- late joiner understands the incident without a briefing (FR-5.1) */
const sit = m.getByTestId('situation');
check('late joiner: headline names the incident', /Review check/.test(await m.getByTestId('situation-headline').innerText()));
check('late joiner is told how much they missed', (await m.getByTestId('situation-missed').count()) === 1);
check('late joiner sees the roof sighting', /Person on roof/.test(await m.getByTestId('situation-hazards').innerText()));
check('late joiner sees the urgent order', /PULL BACK/.test(await m.getByTestId('situation-urgent').innerText()));
await m.screenshot({ path: `${OUT}/late-joiner.png` });

/* --- end it, open the record */
await o.getByTestId('end-incident').click(); await o.getByTestId('end-confirm').click();
await o.getByTestId('open-record').waitFor();
await o.getByTestId('open-record').click();
await o.getByTestId('review').waitFor();
await wait(o, 3000);
check('review: closed record, sealed and unchanged', (await o.getByTestId('review-seal').getAttribute('data-state')) === 'ok');
check('review: no integrity problems on a healthy build', (await o.getByTestId('review-issues').count()) === 0);

const evs = await o.getByTestId('review-event').evaluateAll((els) => els.map((e) => ({ seq: Number(e.getAttribute('data-seq')), type: e.getAttribute('data-type'), ts: Number(e.getAttribute('data-ts')), actor: e.getAttribute('data-actor') })));
check('review: seq is gap-free in order (movement hidden by default)', evs.every((e, i) => i === 0 || e.seq > evs[i - 1].seq));
check('review: timestamps never go backwards', evs.every((e, i) => i === 0 || e.ts >= evs[i - 1].ts));
const types = evs.map((e) => e.type);
for (const t of ['incident.started', 'participant.joined', 'participant.connected', 'participant.disconnected', 'marker.added', 'chat.message', 'incident.ended']) check(`review: record contains ${t}`, types.includes(t as string));
check('review: attributed to the right people', evs.find((e) => e.type === 'marker.added')!.actor === 'Ravi' && evs.find((e) => e.type === 'chat.message')!.actor === 'Asha');

/* --- find the one moment */
await o.getByTestId('review-search').fill('roof');
check('review: search narrows to the roof sighting', (await o.getByTestId('review-event').count()) === 1);
await o.getByTestId('review-event').first().locator('button').click();
const cursorSeq = Number(await o.getByTestId('review-cursor').getAttribute('data-seq'));
check('review: clicking an event moves the replay to it', cursorSeq === evs.find((e) => e.type === 'marker.added')!.seq);
await wait(o, 1500);
const marksAt = (p: Page) => p.getByTestId('map-objects').locator('li[data-kind="marker"]').count();
check('replay: the roof mark is on the map at that moment', (await marksAt(o)) === 1);
await o.getByTestId('review-slider').fill('1');
await wait(o, 1200);
check('replay: dragging back to the start removes it', (await marksAt(o)) === 0);

/* --- who knew */
await o.getByTestId('review-search').fill('');
await o.getByTestId('review-event').filter({ has: o.locator('[data-type]') }).first();
await o.locator('[data-testid="review-event"][data-type="marker.added"] button').click();
await o.getByTestId('review-tab-people').click();
const knew = Object.fromEntries(await o.getByTestId('review-knew-row').evaluateAll((els) => els.map((e) => [e.getAttribute('data-name'), e.getAttribute('data-state')])));
check('who knew the roof sighting: Asha+Ravi live, Meena later', knew.Asha === 'present' && knew.Ravi === 'present' && knew.Meena === 'joined-later', JSON.stringify(knew));
await o.getByTestId('review-tab-timeline').click();
await o.locator('[data-testid="review-event"][data-type="chat.message"] button').click();
await o.getByTestId('review-tab-people').click();
const knew2 = Object.fromEntries(await o.getByTestId('review-knew-row').evaluateAll((els) => els.map((e) => [e.getAttribute('data-name'), e.getAttribute('data-state')])));
check('who knew the pull-back order: Ravi was disconnected', knew2.Ravi === 'offline' && knew2.Asha === 'present', JSON.stringify(knew2));
await o.screenshot({ path: `${OUT}/review.png` });

/* --- read-only and access */
const asha = await o.evaluate((i) => JSON.parse(localStorage.getItem(`incident-session:${i}`)!), id);
const w = await fetch(`${API}/incidents/${id}/leave`, { method: 'POST', headers: { 'x-participant-key': asha.key } });
check('after the end every write is refused (409)', w.status === 409);
const outsider = await (await browser.newContext()).newPage();
await outsider.goto(`${APP}/review/${id}`);
await outsider.getByTestId('review-error').waitFor();
check('an outsider without the review link cannot read the record', /not allowed/i.test(await outsider.getByTestId('review-error').innerText()));
await outsider.goto(`${APP}/review/${id}?k=guess`);
await outsider.getByTestId('review-error').waitFor();
check('a guessed key does not work either', /not allowed/i.test(await outsider.getByTestId('review-error').innerText()) && (await outsider.getByTestId('review').count()) === 0);
const direct = await fetch(`${API}/incidents/${id}/record`, { headers: { 'x-review-token': 'guess' } });
check('the record API itself answers 401 to a wrong key', direct.status === 401, String(direct.status));
await oc.close(); await mc.close(); await rc.close();

/* --- injected defects on the record */
for (const [bug, want] of [['record-drops-events', 'partial'], ['event-order', 'issues']] as const) {
  await setBugs([bug]);
  const x = await runIncident(browser, `Bug ${bug}`);
  await x.o.getByTestId('end-incident').click(); await x.o.getByTestId('end-confirm').click();
  await x.o.getByTestId('open-record').click(); await x.o.getByTestId('review').waitFor(); await wait(x.o, 3000);
  if (want === 'partial') check(`bug ${bug}: the review itself notices the record is incomplete (seal check)`, (await x.o.getByTestId('review-seal').getAttribute('data-state')) === 'partial');
  else check(`bug ${bug}: the review shows an integrity warning`, (await x.o.getByTestId('review-issues').count()) === 1);
  await x.oc.close(); await x.mc.close(); await x.rc.close();
}
await setBugs(['record-open']);
const open = await (await browser.newContext()).newPage();
await open.goto(`${APP}/review/${id}`);
await open.getByTestId('review').waitFor({ timeout: 10000 }).catch(() => undefined);
check('bug record-open: an outsider can now read the record', (await open.getByTestId('review').count()) === 1);
await setBugs([]);
await browser.close();
const bad = results.filter((x) => !x[1]);
console.log(`\n${results.length - bad.length}/${results.length} checks passed`);
process.exit(bad.length ? 1 : 0);
