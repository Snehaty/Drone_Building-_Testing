import { io } from 'socket.io-client';
import type { Scenario } from '../lib/kit';
import { API, faults, inject, json, sim, sleep } from '../lib/kit';
import { metres } from '../lib/oracle';
import { chatSeen, droneCard, mapMarkers, mapPeople, placeMark, roster, sendChat, tab } from './helpers';

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');

async function crew(t: any, name: string, extra: string[] = []) {
  const asha = await t.actor('Asha', 'desktop', [18.5613, 73.6944]);
  const ravi = await t.actor('Ravi', 'phone', [18.562, 73.695]);
  const meena = await t.actor('Meena', 'desktop', [18.5605, 73.693]);
  await t.startIncident(asha, name); await t.join(ravi); await t.join(meena);
  const others: any[] = [];
  for (const n of extra) { const a = await t.actor(n, 'phone', [18.561, 73.694]); await t.join(a); others.push(a); }
  await t.eventually(async () => (await roster(asha.page)).length === 3 + extra.length, 10000);
  return { asha, ravi, meena, others };
}

export const scenarios: Scenario[] = [
  {
    id: 'l3-late-join', title: 'Someone who joins late understands the incident without a briefing', level: 'L3', category: 'state', reqs: ['FR-5.1', '6.7'],
    async run(t) {
      const asha = await t.actor('Asha', 'desktop', [18.5613, 73.6944]);
      const ravi = await t.actor('Ravi', 'phone', [18.562, 73.695]);
      await t.startIncident(asha, 'Late join'); await t.join(ravi);
      await placeMark(ravi, 'point', 'sighting', 'Person on roof', ['18.5624, 73.6955']);
      await placeMark(asha, 'area', 'no-go', 'No-go zone', ['18.5600, 73.6900', '18.5600, 73.6990', '18.5650, 73.6990']);
      await sendChat(asha, 'ALL CREWS PULL BACK', { urgent: true });
      await t.eventually(async () => (await mapMarkers(ravi.page)).length >= 2, 8000);
      const meena = await t.actor('Meena', 'desktop', [18.5605, 73.693]);
      await t.join(meena);
      await t.eventually(async () => (await meena.page.getByTestId('situation').count()) > 0, 8000);
      t.check('the late joiner is told which incident this is', /Late join/.test(await meena.page.getByTestId('situation-headline').innerText()));
      t.check('and is told how much they missed', (await meena.page.getByTestId('situation-missed').count()) === 1);
      t.check('they see the person on the roof, from before they arrived', /Person on roof/.test(await meena.page.getByTestId('situation-hazards').innerText()));
      t.check('they see the urgent order', /PULL BACK/.test(await meena.page.getByTestId('situation-urgent').innerText()));
      const marks = (await mapMarkers(meena.page)).map((m) => m.label).sort();
      const both = await t.eventually(async () => { const ms = (await mapMarkers(meena.page)).map((m) => m.label); return ms.some((m) => m.includes('Person on roof')) && ms.some((m) => m.includes('No-go')); }, 8000);
      t.check('their map already shows what everyone else sees', !!both, 'roof sighting and no-go area', JSON.stringify(marks));
      const names = (await roster(meena.page)).map((r) => r.name).sort();
      t.eq('and everyone who is here', names, ['Asha', 'Meena', 'Ravi']);
    },
  },
  {
    id: 'l1-leave', title: 'When someone leaves, everyone can tell', level: 'L1', category: 'functional', reqs: ['FR-1.4', '6.7'],
    async run(t) {
      const { asha, ravi, meena } = await crew(t, 'Leave');
      await ravi.page.getByTestId('leave-incident').click();
      await ravi.page.waitForURL((u: URL) => !/\/room\//.test(u.pathname), { timeout: 8000 }).catch(() => {});
      const flipped = await t.eventually(async () => (await roster(asha.page)).find((r) => r.name === 'Ravi')?.state === 'left', 8000);
      t.check('the owner sees Ravi as Left', !!flipped, 'left', JSON.stringify(await roster(asha.page)));
      t.check('Meena sees it too', (await roster(meena.page)).find((r) => r.name === 'Ravi')?.state === 'left');
      t.check('Ravi himself is taken out of the room', !/\/room\//.test(ravi.page.url()), 'not in the room', ravi.page.url());
      t.check('the record says he left', (await t.truth())!.events.some((e: any) => e.type === 'participant.left' && e.actorName === 'Ravi'));
    },
  },
  {
    id: 'l3-participant-movement-silence', title: 'People move on the map, and a silent phone is shown as not live', level: 'L3', category: 'map', reqs: ['FR-2.2', '8.1', '6.1'],
    async run(t) {
      const { asha, ravi } = await crew(t, 'Movement and silence');
      await ravi.ctx.setGeolocation({ latitude: 18.5630, longitude: 73.6970 });
      const moved = await t.eventually(async () => {
        const r = (await mapPeople(asha.page)).find((p) => p.name.includes('Ravi'));
        return !!r && metres(r.lat, r.lon, 18.563, 73.697) < 25;
      }, 20000, 500);
      t.check('when Ravi walks, his dot follows within 20 s', !!moved, 'near 18.5630,73.6970', JSON.stringify((await mapPeople(asha.page)).find((p) => p.name.includes('Ravi'))));
      // his phone dies
      await ravi.ctx.close();
      await t.eventually(async () => (await roster(asha.page)).find((r) => r.name === 'Ravi')?.state === 'disconnected', 15000);
      t.eq('the roster says Ravi is disconnected', (await roster(asha.page)).find((r) => r.name === 'Ravi')?.state, 'disconnected');
      const row = asha.page.locator('[data-testid="roster-row"][data-name="Ravi"] [data-testid="freshness"]');
      t.check('his location is not labelled Live', (await row.getAttribute('data-state')) !== 'live', 'not live', String(await row.getAttribute('data-state')));
      const last = (await mapPeople(asha.page)).find((p) => p.name.includes('Ravi'));
      t.check('his last known position stays on the map', !!last && metres(last.lat, last.lon, 18.563, 73.697) < 25, 'near the last position', JSON.stringify(last));
      t.check('and is not drawn as live', !!last && last.state !== 'live', 'not live', String(last?.state));
    },
  },
  {
    id: 'l3-marks-line-and-edit', title: 'A line can be drawn, and a changed area replaces the old one for everyone', level: 'L3', category: 'realtime', reqs: ['FR-4.3', '6.2'],
    async run(t) {
      const { asha, ravi, meena } = await crew(t, 'Line and edit');
      await placeMark(asha, 'line', 'no-go', 'Nobody past this road', ['18.5640, 73.6900', '18.5640, 73.6990']);
      await placeMark(asha, 'area', 'no-go', 'Fire area', ['18.5600, 73.6900', '18.5600, 73.6990', '18.5650, 73.6990']);
      const pts = (p: any, label: string) => mapMarkers(p).then((ms) => ms.find((m: any) => m.label.includes(label)));
      await t.eventually(async () => !!(await pts(meena.page, 'Nobody past')) && !!(await pts(ravi.page, 'Fire area')), 10000);
      t.eq('the line reaches everyone as a line', (await pts(meena.page, 'Nobody past'))?.shape, 'line');
      const before = ((await pts(ravi.page, 'Fire area'))?.points ?? '').split(';').filter(Boolean).length;
      // the fire spreads: the owner grows the area
      await tab(asha, 'mark');
      await asha.page.locator('[data-testid="mark-item"]', { hasText: 'Fire area' }).getByTestId('mark-edit').click();
      await asha.page.getByTestId('mark-coords').fill('18.5660, 73.6950'); await asha.page.getByTestId('mark-add-coords').click();
      await asha.page.getByTestId('mark-submit').click();
      const grown = await t.eventually(async () => ((await pts(ravi.page, 'Fire area'))?.points ?? '').split(';').filter(Boolean).length > before, 10000);
      t.check('the grown area shows on Ravi\'s map', !!grown, `more than ${before} corners`, String((await pts(ravi.page, 'Fire area'))?.points));
      t.eq('and Meena sees the same boundary', (await pts(meena.page, 'Fire area'))?.points, (await pts(ravi.page, 'Fire area'))?.points);
      t.eq('there is still only one "Fire area" (the old boundary no longer applies)', (await mapMarkers(meena.page)).filter((m) => m.label.includes('Fire area')).length, 1);
    },
  },
  {
    id: 'l3-photo-share', title: 'A photo shared with a mark reaches everyone', level: 'L3', category: 'realtime', reqs: ['FR-4.1', '6.3'],
    async run(t) {
      const { asha, ravi } = await crew(t, 'Photo');
      await tab(ravi, 'mark');
      await ravi.page.getByTestId('mark-category').selectOption('hazard');
      await ravi.page.getByTestId('mark-label').fill('Smoke at the gate');
      await ravi.page.getByTestId('mark-coords').fill('18.5622, 73.6951'); await ravi.page.getByTestId('mark-add-coords').click();
      await ravi.page.getByTestId('mark-image').setInputFiles({ name: 'gate.png', mimeType: 'image/png', buffer: PNG });
      await ravi.page.getByTestId('mark-submit').click();
      await t.eventually(async () => (await mapMarkers(asha.page)).some((m) => m.label.includes('Smoke at the gate')), 10000);
      const added = (await t.truth())!.events.find((e: any) => e.type === 'marker.added' && JSON.stringify(e.data).includes('Smoke at the gate'));
      t.check('the server stored the photo with the mark', typeof added?.data?.image === 'string' && added.data.image.startsWith('data:image'), 'an image', String(added?.data?.image).slice(0, 30));
      await tab(asha, 'mark');
      t.check('the commander sees the photo next to the mark', (await asha.page.locator('[data-testid="mark-item"]', { hasText: 'Smoke at the gate' }).locator('img').count()) === 1);
    },
  },
  {
    id: 'l3-group-and-quick-messages', title: 'A message to two people reaches only them; one-tap messages work', level: 'L3', category: 'realtime', reqs: ['FR-4.2', '6.4'],
    async run(t) {
      const { asha, ravi, meena, others } = await crew(t, 'Group chat', ['Noor']);
      const noor = others[0];
      await tab(asha, 'chat');
      await asha.page.getByTestId('chat-to-all').click();
      await asha.page.locator('[data-testid^="chat-to-p_"][data-name="Ravi"]').click();
      await asha.page.locator('[data-testid^="chat-to-p_"][data-name="Meena"]').click();
      await asha.page.getByTestId('chat-input').fill('Hazmat team: gas valve is east of tank 3');
      await asha.page.getByTestId('chat-send').click();
      for (const a of [ravi, meena, noor]) await tab(a, 'chat');
      await t.eventually(async () => (await chatSeen(meena.page)).some((m) => m.text.includes('gas valve')), 8000);
      t.check('both chosen people get it', (await chatSeen(ravi.page)).some((m) => m.text.includes('gas valve')) && (await chatSeen(meena.page)).some((m) => m.text.includes('gas valve')));
      t.check('the person who was not chosen does not', !(await chatSeen(noor.page)).some((m) => m.text.includes('gas valve')));
      t.check('and the sender is told it went to 2 people', /2 of 2/.test((await asha.page.getByTestId('chat-status').allInnerTexts()).join(' ')), 'Delivered to 2 of 2', (await asha.page.getByTestId('chat-status').allInnerTexts()).join(' / '));
      // one-tap messages for hands-full responders
      await ravi.page.getByTestId('chat-to-all').click();
      await ravi.page.locator('[data-testid="chat-quick"]', { hasText: 'Need a medic' }).click();
      await t.eventually(async () => (await chatSeen(asha.page)).some((m) => /medic/i.test(m.text)), 8000);
      t.check('a one-tap "Need a medic" reaches the commander', (await chatSeen(asha.page)).some((m) => /medic/i.test(m.text) && m.from === 'Ravi'));
    },
  },
  {
    id: 'l2-ask-the-drone-team', title: 'A request to the drone team arrives with its context', level: 'L2', category: 'functional', reqs: ['6.5', 'FR-4.4'],
    async run(t) {
      const { asha, ravi } = await crew(t, 'Ask the drone team');
      await tab(ravi, 'overview');
      await ravi.page.getByTestId('ask-drone').locator('summary').click();
      await ravi.page.getByTestId('req-look').click();
      await ravi.page.getByTestId('req-text').fill('Check behind building C');
      await ravi.page.getByTestId('req-send').click();
      await tab(asha, 'overview'); // note: the request must be visible without opening the "Ask the drone team" form
      const got = await t.eventually(async () => (await asha.page.getByTestId('req-item').count()) > 0, 10000);
      t.check('the drone operator receives the request', !!got);
      t.check('and can see it without opening anything', !!got && await asha.page.getByTestId('req-list').isVisible(), 'visible', 'hidden');
      t.check('it says what was asked', /building C/.test(await asha.page.getByTestId('req-list').innerText().catch(() => '')));
      const ev = (await t.truth())!.events.find((e: any) => e.type === 'drone.request');
      t.eq('and who asked', ev?.actorName, 'Ravi');
      t.eq('and what kind of request it was', ev?.data?.kind, 'look');
    },
  },
  {
    id: 'l2-drone-warning', title: 'A drone warning appears with the drone and in the record', level: 'L2', category: 'telemetry', reqs: ['FR-3.2', '6.6'],
    async run(t) {
      await sim.reset(); await sim.start();
      const asha = await t.actor('Asha', 'desktop', [18.5613, 73.6944]);
      await t.startIncident(asha, 'Drone warning');
      await t.eventually(async () => (await droneCard(asha.page)).rows.battery, 15000);
      await inject('flytbase/drone-1/telemetry/alerts', { level: 'warning', code: 'LOW_BATTERY', message: 'Drone 1 battery at 19%' });
      const shown = await t.eventually(async () => (await asha.page.getByTestId('drone-warnings').count()) > 0 && /19%/.test(await asha.page.getByTestId('drone-warnings').innerText()), 8000);
      t.check('the warning is shown in the drone\'s panel', !!shown, 'Drone 1 battery at 19%', 'missing');
      const ev = (await t.truth())!.events.find((e: any) => e.type === 'drone.alert' && JSON.stringify(e.data).includes('LOW_BATTERY'));
      await tab(asha, 'chat'); // the person is reading chat, not the drone panel
      t.check('the warning also shows in the header, whichever tab is open', (await asha.page.getByTestId('drone-alert-notice').count()) === 1 && /19%/.test(await asha.page.getByTestId('drone-alert-notice').innerText()), 'a header notice with the message', String(await asha.page.getByTestId('drone-alert-notice').count()));
      await asha.page.getByTestId('drone-alert-dismiss').click();
      t.eq('and it can be dismissed', await asha.page.getByTestId('drone-alert-notice').count(), 0);
      t.check('and it is in the incident record', !!ev);
      t.eq('attributed to the right drone', ev?.data?.deviceId, 'drone-1');
    },
  },
  {
    id: 'l3-review-who-knew-and-replay', title: 'A reviewer can find the moment, replay it and see who knew', level: 'L3', category: 'audit', reqs: ['FR-5.2', '6.8'],
    async run(t) {
      const asha = await t.actor('Asha', 'desktop', [18.5613, 73.6944]);
      const ravi = await t.actor('Ravi', 'desktop', [18.562, 73.695]);
      await t.startIncident(asha, 'Who knew'); await t.join(ravi);
      await t.eventually(async () => (await roster(asha.page)).length === 2, 8000);
      await placeMark(ravi, 'point', 'sighting', 'Person on roof', ['18.5624, 73.6955']);
      await t.eventually(async () => (await mapMarkers(asha.page)).length === 1, 8000);
      await ravi.ctx.close(); // Ravi's phone dies
      await t.eventually(async () => (await roster(asha.page)).find((r) => r.name === 'Ravi')?.state === 'disconnected', 12000);
      await sendChat(asha, 'ALL CREWS PULL BACK', { urgent: true });
      const meena = await t.actor('Meena', 'desktop', [18.5605, 73.693]);
      await t.join(meena); await sleep(1500);
      await asha.page.getByTestId('end-incident').click(); await asha.page.getByTestId('end-confirm').click();
      await asha.page.getByTestId('open-record').waitFor(); await asha.page.getByTestId('open-record').click();
      await asha.page.getByTestId('review').waitFor(); await sleep(2500);

      await asha.page.getByTestId('review-search').fill('roof');
      t.eq('searching finds exactly the roof sighting', await asha.page.getByTestId('review-event').count(), 1);
      await asha.page.getByTestId('review-event').first().locator('button').click();
      await sleep(1200);
      const marks = () => asha.page.getByTestId('map-objects').locator('li[data-kind="marker"]').count();
      t.eq('replay shows the mark at that moment', await marks(), 1);
      await asha.page.getByTestId('review-slider').fill('1'); await sleep(1000);
      t.eq('dragging back to the start takes it away again', await marks(), 0);

      await asha.page.getByTestId('review-search').fill('');
      await asha.page.locator('[data-testid="review-event"][data-type="marker.added"] button').click();
      await asha.page.getByTestId('review-tab-people').click();
      const knew = async () => Object.fromEntries(await asha.page.getByTestId('review-knew-row').evaluateAll((els) => els.map((e) => [e.getAttribute('data-name'), e.getAttribute('data-state')])));
      const k1 = await knew();
      t.check('who knew about the roof sighting: Asha and Ravi at the time, Meena only later', k1.Asha === 'present' && k1.Ravi === 'present' && k1.Meena === 'joined-later', 'Asha/Ravi present, Meena joined-later', JSON.stringify(k1));
      await asha.page.getByTestId('review-tab-timeline').click();
      await asha.page.locator('[data-testid="review-event"][data-type="chat.message"] button').click();
      await asha.page.getByTestId('review-tab-people').click();
      const k2 = await knew();
      t.check('who knew the pull-back order: Ravi was offline when it was given', k2.Ravi === 'offline' && k2.Asha === 'present', 'Ravi offline, Asha present', JSON.stringify(k2));
    },
  },

  {
    id: 'l3-incident-move', title: 'When the owner moves the incident, everyone\'s map follows; others cannot', level: 'L3', category: 'map', reqs: ['FR-2.4', '6.2'],
    async run(t) {
      const { asha, ravi, meena } = await crew(t, 'Incident moves');
      const where = (p: any) => p.getByTestId('map-objects').locator('li[data-kind="incident"]').evaluateAll((els: Element[]) => els.map((e) => ({ lat: Number(e.getAttribute('data-lat')), lon: Number(e.getAttribute('data-lon')) }))).then((r: any[]) => r[0]);
      const start = await where(ravi.page);
      t.check('the incident starts where it was opened', !!start && metres(start.lat, start.lon, 18.5613, 73.6944) < 30, '~18.5613,73.6944', JSON.stringify(start));
      await tab(asha, 'mark');
      await asha.page.getByTestId('incident-move-coords').fill('18.5650, 73.6990');
      await asha.page.getByTestId('incident-move-submit').click();
      const followed = async (p: any) => !!(await t.eventually(async () => { const w = await where(p); return !!w && metres(w.lat, w.lon, 18.565, 73.699) < 30; }, 10000));
      t.check('Ravi\'s map shows the incident at its new place', await followed(ravi.page));
      t.check('Meena\'s map does too', await followed(meena.page));
      t.check('the owner\'s own map as well', await followed(asha.page));
      t.check('the record has the move, attributed to the owner', (await t.truth())!.events.some((e: any) => e.type === 'incident.moved' && e.actorName === 'Asha'));
      t.eq('only the owner is offered the control', await ravi.page.getByTestId('incident-move-submit').count(), 0);
      // and the server refuses anyone else, whatever the screen offers
      const sock = io(`${API.replace('/api', '')}/incident`, { auth: { incidentId: t.incident!.id, participantKey: ravi.key, lastSeq: 0 }, transports: ['websocket'] });
      await new Promise<void>((res) => sock.once('snapshot', () => res()));
      const ack: any = await new Promise((res) => { sock.emit('cmd', { clientMsgId: `qa-${Date.now()}`, type: 'incident.move', data: { latitude: 1, longitude: 1 } }, res); setTimeout(() => res({ ok: 'timeout' }), 4000); });
      sock.close();
      t.check('a non-owner cannot move it', ack.ok === false, 'refused', JSON.stringify(ack));
    },
  },
  {
    id: 'l2-drone-heading', title: 'The map shows which way a flying drone is looking', level: 'L2', category: 'map', reqs: ['FR-2.3', '6.1'],
    async run(t) {
      await sim.reset(); await sim.start(); await sim.command('drone-1', 'takeoff');
      const asha = await t.actor('Asha', 'desktop', [18.5613, 73.6944]);
      await t.startIncident(asha, 'Heading');
      await asha.page.waitForTimeout(16000);
      const view = async () => asha.page.getByTestId('map-objects').locator('li[data-kind="view"][data-id="obj:view:drone-1"]').evaluateAll((els: Element[]) => els.map((e) => e.getAttribute('data-points') || ''));
      const v = (await t.eventually(async () => { const r = await view(); return r[0] ? r : undefined; }, 8000)) as string[] | undefined;
      t.check('a viewing direction is drawn for the flying drone', !!v, 'a line from the drone', 'none');
      if (v) {
        const [a, b] = v[0].split(';').map((p) => p.split(',').map(Number));
        const brg = (Math.atan2((b[1] - a[1]) * Math.cos((a[0] * Math.PI) / 180), b[0] - a[0]) * 180) / Math.PI;
        const truth = (await sim.state()).drones['drone-1'];
        const diff = Math.abs((((brg - truth.heading) % 360) + 540) % 360 - 180);
        t.check('it points the way the drone is heading (within 15 degrees)', diff < 15, `~${truth.heading}`, `${((brg + 360) % 360).toFixed(0)}`);
      }
    },
  },
  {
    id: 'l3-soak', title: 'A few minutes of busy use leaves the room healthy', level: 'L3', category: 'long-running', reqs: ['8.3', '8.1'], timeoutMs: 330000,
    async run(t) {
      await sim.reset(); await sim.start(); await sim.command('drone-1', 'takeoff'); await sim.command('drone-2', 'takeoff');
      const { asha, ravi, meena } = await crew(t, 'Soak');
      const dom0 = await asha.page.evaluate(() => document.querySelectorAll('*').length);
      const heap0 = await asha.page.evaluate(() => (performance as any).memory?.usedJSHeapSize ?? 0);
      for (let i = 0; i < 24; i++) {
        await sendChat(i % 2 ? ravi : meena, `update ${i}`);
        if (i % 6 === 0) await placeMark(ravi, 'point', 'note', `note ${i}`, [`18.56${20 + i}, 73.6951`]);
        await sleep(7500);
      }
      await tab(asha, 'chat');
      const sockets = t.ambient.sockets.get('Asha') ?? 0;
      t.check('three minutes later the owner still has the original live connection (at most 2 opened)', sockets <= 2, '<= 2', String(sockets));
      const dom1 = await asha.page.evaluate(() => document.querySelectorAll('*').length);
      t.check('the page grew only with its content (no runaway DOM)', dom1 < dom0 + 900, `< ${dom0 + 900}`, String(dom1));
      const heap1 = await asha.page.evaluate(() => (performance as any).memory?.usedJSHeapSize ?? 0);
      if (heap0) t.check('memory did not balloon (< 4x)', heap1 < heap0 * 4, `< ${(heap0 * 4 / 1e6).toFixed(0)} MB`, `${(heap1 / 1e6).toFixed(0)} MB`);
      const chats = (await t.truth())!.events.filter((e: any) => e.type === 'chat.message').map((e: any) => e.data.text);
      t.eq('all 24 messages arrived exactly once and in order', chats, Array.from({ length: 24 }, (_, i) => `update ${i}`));
      t.check('everyone is still shown as connected', (await roster(asha.page)).every((r) => r.state === 'connected'), 'all connected', JSON.stringify(await roster(asha.page)));
      await tab(asha, 'overview');
      await t.eventually(async () => (await droneCard(asha.page)).rows.global_position, 8000);
      const card = await droneCard(asha.page);
      t.eq('and the drone data is still Live after minutes', card.rows.global_position?.state, 'live');
    },
  },
];
void faults; void json;
