import { io } from 'socket.io-client';
import type { Scenario } from '../lib/kit';
import { API, APP, faults, json, post, sleep } from '../lib/kit';
import { metres } from '../lib/oracle';
import { chatSeen, mapMarkers, mapPeople, placeMark, roster, sendChat, tab } from './helpers';

const HAZ = [18.5622, 73.6951] as const;

async function threeActors(t: any, name: string) {
  const asha = await t.actor('Asha', 'desktop', [18.5613, 73.6944]);
  const ravi = await t.actor('Ravi', 'phone', [18.562, 73.695]);
  const meena = await t.actor('Meena', 'desktop', [18.5605, 73.693]);
  await t.startIncident(asha, name); await t.join(ravi); await t.join(meena);
  await t.eventually(async () => (await roster(asha.page)).length === 3, 10000);
  return { asha, ravi, meena };
}

export const scenarios: Scenario[] = [
  {
    id: 'l3-shared-picture', title: 'Three people see the same marks, once, at the same place, quickly', level: 'L3', category: 'realtime', reqs: ['FR-2.1', 'FR-2.2', 'FR-4.2', 'FR-4.3', 'NFR-8.3'],
    async run(t) {
      const { asha, ravi, meena } = await threeActors(t, 'Shared picture');
      const t0 = Date.now();
      await placeMark(ravi, 'point', 'hazard', 'Gas cylinder venting', [`${HAZ[0]}, ${HAZ[1]}`]);
      const seen = await t.eventually(async () => (await mapMarkers(asha.page)).some((m) => m.label.includes('Gas cylinder')), 12000);
      const latency = Date.now() - t0;
      t.check('the commander sees the mark', !!seen);
      t.check('it reaches the commander in under 3 s', latency < 3000, '< 3000 ms', `${latency} ms`);
      await t.eventually(async () => (await mapMarkers(meena.page)).some((m) => m.label.includes('Gas cylinder')), 6000);
      await placeMark(asha, 'area', 'no-go', 'No-go zone', ['18.5600, 73.6900', '18.5600, 73.6990', '18.5650, 73.6990']);
      await t.eventually(async () => (await mapMarkers(ravi.page)).some((m) => m.shape === 'area'), 8000);
      await sleep(1000);
      const views = await Promise.all([asha, ravi, meena].map(async (a) => (await mapMarkers(a.page)).map((m) => `${m.shape}|${m.category}|${m.label}|${m.points || `${m.lat.toFixed(5)},${m.lon.toFixed(5)}`}`).sort()));
      t.eq('all three screens draw identical marks', views[1], views[0]);
      t.eq('Meena sees the same as Asha', views[2], views[0]);
      t.eq('the hazard appears exactly once per screen', views[0].filter((v) => v.includes('Gas cylinder')).length, 1);
      const hz = (await mapMarkers(meena.page)).find((m) => m.label.includes('Gas cylinder'));
      t.check('the hazard is drawn where Ravi put it', !!hz && metres(hz.lat, hz.lon, HAZ[0], HAZ[1]) < 5, '< 5 m', hz ? `${metres(hz.lat, hz.lon, HAZ[0], HAZ[1]).toFixed(0)} m` : 'missing');
      const who = (await t.truth())!.events.find((e: any) => e.type === 'marker.added' && JSON.stringify(e.data).includes('Gas cylinder'));
      t.eq('the record attributes the hazard to Ravi, not whoever else', who?.actorName, 'Ravi');

      // removing it removes it for everyone
      await tab(asha, 'mark');
      await asha.page.locator('[data-testid="mark-item"]', { hasText: 'Gas cylinder' }).getByTestId('mark-remove').click();
      const gone = await t.eventually(async () => !(await mapMarkers(ravi.page)).some((m) => m.label.includes('Gas cylinder')) && !(await mapMarkers(meena.page)).some((m) => m.label.includes('Gas cylinder')), 8000);
      t.check('removing a mark removes it from everyone else\'s map', !!gone);
      t.check('and from the owner\'s own map', !!(await t.eventually(async () => !(await mapMarkers(asha.page)).some((m) => m.label.includes('Gas cylinder')), 5000)));

      // people on the map are where their phones say
      const people = await mapPeople(asha.page);
      const r = people.find((p) => p.name.includes('Ravi'));
      t.check('Ravi is drawn at his phone location', !!r && metres(r.lat, r.lon, 18.562, 73.695) < 30, '< 30 m', r ? `${metres(r.lat, r.lon, 18.562, 73.695).toFixed(0)} m` : 'not drawn');
    },
  },
  {
    id: 'l3-chat-privacy', title: 'Private messages stay private; urgent ones reach everyone', level: 'L3', category: 'realtime', reqs: ['FR-4.1', 'FR-4.4', 'FR-8.4'],
    async run(t) {
      const { asha, ravi, meena } = await threeActors(t, 'Chat privacy');
      await sendChat(asha, 'Ravi, move the drone closer?', { to: 'Ravi' });
      await sendChat(asha, 'ALL CREWS PULL BACK', { urgent: true });
      await t.eventually(async () => (await chatSeen(meena.page)).some((m) => m.text.includes('PULL BACK')), 8000);
      await tab(ravi, 'chat'); await tab(meena, 'chat');
      await t.eventually(async () => (await chatSeen(ravi.page)).some((m) => m.text.includes('closer')), 6000);
      const seenMeena = (await chatSeen(meena.page)).map((m) => m.text);
      t.check('the addressed person sees the private message', (await chatSeen(ravi.page)).some((m) => m.text.includes('closer')));
      t.check('a bystander does NOT see it', !seenMeena.some((x) => x.includes('closer')), 'not present', JSON.stringify(seenMeena));
      t.check('everyone sees the urgent broadcast', seenMeena.some((x) => x.includes('PULL BACK')));
      t.check('an urgent message raises a banner on every screen', (await meena.page.getByTestId('urgent-banner').isVisible()) && (await ravi.page.getByTestId('urgent-banner').isVisible()));
      t.check('the sender is told how many people received it', /\d+ of \d+/.test((await asha.page.getByTestId('chat-status').allInnerTexts()).join(' ')), '"Delivered to N of M"', (await asha.page.getByTestId('chat-status').allInnerTexts()).join(' / '));
      const rec = await json(`/incidents/${t.incident!.id}/record`, { headers: { 'x-participant-key': meena.key } });
      t.check('and Meena cannot fetch the private message through the API either', !JSON.stringify(rec.body).includes('closer'));
      const owner = await t.truth();
      t.check('the owner\'s review record still has the private message (for review)', JSON.stringify(owner).includes('closer'));
    },
  },
  {
    id: 'l3-network-recovery', title: 'A dropped connection loses nothing and duplicates nothing', level: 'L3', category: 'network', reqs: ['NFR-8.3', 'FR-4.5'],
    async run(t) {
      const { asha, ravi } = await threeActors(t, 'Network recovery');
      await tab(ravi, 'chat'); await tab(asha, 'chat');
      // everyone is cut off and blocked from reconnecting
      await faults.set('socket-refuse'); await faults.set('socket-kick');
      await ravi.page.waitForTimeout(1500);
      await sendChat(ravi, 'Lost signal, will repeat');
      await placeMark(ravi, 'point', 'sighting', 'Person on roof', ['18.5624, 73.6955']);
      await ravi.page.waitForTimeout(1500);
      t.check('while offline, Ravi\'s message is held and shown as waiting (not silently lost)', (await ravi.page.getByTestId('chat-pending').count()) + (await ravi.page.getByTestId('mark-pending').count()) >= 1, '>= 1 pending', 'none');
      t.check('while offline, others do not see it yet', !(await mapMarkers(asha.page)).some((m) => m.label.includes('Person on roof')));
      await faults.clear();
      const ok = await t.eventually(async () => (await mapMarkers(asha.page)).some((m) => m.label.includes('Person on roof')), 25000, 500);
      t.check('after the connection returns the mark arrives', !!ok);
      await t.eventually(async () => (await chatSeen(asha.page)).some((m) => m.text.includes('Lost signal')), 10000);
      await sleep(3000);
      t.eq('the message arrived exactly once', (await chatSeen(asha.page)).filter((m) => m.text.includes('Lost signal')).length, 1);
      t.eq('the mark arrived exactly once', (await mapMarkers(asha.page)).filter((m) => m.label.includes('Person on roof')).length, 1);
      t.eq('nothing is left waiting on Ravi\'s phone', (await ravi.page.getByTestId('chat-pending').count()) + (await ravi.page.getByTestId('mark-pending').count()), 0);
      const s = await t.truth();
      t.eq('the server record has the chat once', s!.events.filter((e: any) => e.type === 'chat.message' && JSON.stringify(e.data).includes('Lost signal')).length, 1);
      t.check('everyone shows connected again', (await roster(asha.page)).every((r) => r.state === 'connected'), 'all connected', JSON.stringify(await roster(asha.page)));
    },
  },
  {
    id: 'l3-retry-protocol', title: 'The same message sent twice (a retry) is stored once', level: 'L3', category: 'network', reqs: ['FR-4.5', 'NFR-8.5'],
    async run(t) {
      const asha = await t.actor('Asha', 'desktop', [18.5613, 73.6944]);
      await t.startIncident(asha, 'Retry');
      const sock = io(`${APP.replace(/:\d+$/, ':4000')}/incident`, { auth: { incidentId: t.incident!.id, participantKey: asha.key, lastSeq: 0 }, transports: ['websocket'] });
      await new Promise<void>((res) => sock.once('snapshot', () => res()));
      const cmd = { clientMsgId: `qa-${Date.now()}`, type: 'chat', data: { text: 'retry me', scope: 'all' } };
      for (let i = 0; i < 3; i++) { sock.emit('cmd', cmd); await sleep(200); }
      await sleep(1000); sock.close();
      const s = await t.truth();
      t.eq('three identical sends make one chat message', s!.events.filter((e: any) => e.type === 'chat.message' && e.data.text === 'retry me').length, 1);
    },
  },
  {
    id: 'l3-record-integrity', title: 'The finished record is complete, ordered, attributed and sealed', level: 'L3', category: 'record', reqs: ['FR-5.1', 'FR-5.2', 'FR-5.3', 'FR-5.4', 'NFR-8.5'],
    async run(t) {
      const { asha, ravi } = await threeActors(t, 'Record integrity');
      await placeMark(ravi, 'point', 'sighting', 'Person on roof', ['18.5624, 73.6955']);
      await t.eventually(async () => (await mapMarkers(asha.page)).length >= 1, 8000);
      await sendChat(asha, 'Hold position', {});
      await t.eventually(async () => (await chatSeen(ravi.page)).length >= 1, 6000);
      // Ravi's phone dies mid-incident: the record must still show that he dropped off.
      await ravi.ctx.close();
      await t.eventually(async () => (await roster(asha.page)).some((r) => r.name === 'Ravi' && r.state === 'disconnected'), 10000);
      await asha.page.getByTestId('end-incident').click(); await asha.page.getByTestId('end-confirm').click();
      await t.eventually(async () => (await asha.page.getByTestId('room-status').getAttribute('data-status')) === 'ended', 8000);

      const s = (await t.truth())!;
      const seqs = s.events.map((e: any) => e.seq);
      t.eq('sequence numbers are 1..N with no gaps', seqs, seqs.map((_: number, i: number) => i + 1));
      t.check('timestamps never go backwards', s.events.every((e: any, i: number) => i === 0 || e.ts >= s.events[i - 1].ts), 'monotonic', 'out of order');
      const types = new Set(s.events.map((e: any) => e.type));
      for (const ty of ['incident.started', 'participant.joined', 'participant.disconnected', 'marker.added', 'chat.message', 'incident.ended']) t.check(`record contains ${ty}`, types.has(ty), ty, 'missing');
      const chat = s.events.find((e: any) => e.type === 'chat.message' && e.data.text === 'Hold position');
      t.eq('the message is attributed to its sender', chat?.actorName, 'Asha');
      const write = await post(`/incidents/${t.incident!.id}/end`, {}, { 'x-participant-key': asha.key });
      t.check('an ended incident cannot be edited afterwards', write.status >= 400 || (await t.truth())!.lastSeq === s.lastSeq, 'unchanged record', `status ${write.status}`);

      // the review screen
      await asha.page.getByTestId('open-record').click();
      await asha.page.getByTestId('review').waitFor();
      const seal = await t.eventually(async () => await asha.page.getByTestId('review-seal').getAttribute('data-state'), 8000);
      t.eq('the review page verifies the record is sealed and unchanged', seal, 'ok');
      const issues = await asha.page.getByTestId('review-issues').count();
      t.eq('the review page reports no integrity problems', issues, 0);
      t.check('the review lists the roof sighting', (await asha.page.getByTestId('review-timeline').innerText()).includes('Person on roof'));
    },
  },
  {
    id: 'l3-access-control', title: 'Only the right people can get in, read, or change things', level: 'L3', category: 'security', reqs: ['NFR-8.4'],
    async run(t) {
      const { asha, ravi } = await threeActors(t, 'Access control');
      const id = t.incident!.id;
      t.check('review link is a long random token', t.incident!.reviewToken.length >= 32, '>= 32', String(t.incident!.reviewToken.length));
      const other = await post('/incidents', { name: 'Other incident', ownerName: 'Zed', location: { latitude: 18.5, longitude: 73.6 } });
      const otherId = other.body.incident.id as string;
      t.check('an incident id alone, with no token, shows nothing', (await json(`/incidents/${id}/preview`)).status >= 400);
      t.check('another incident\'s join token does not open this incident', (await post(`/incidents/${id}/join`, { token: other.body.joinToken, name: 'Mallory' })).status >= 400);
      t.eq('the record is closed to someone with no key', (await json(`/incidents/${id}/record`)).status, 401);
      t.eq('the record is closed to a guessed key', (await json(`/incidents/${id}/record`, { headers: { 'x-review-token': 'abc123' } })).status, 401);
      t.eq('a key from another incident does not work here', (await json(`/incidents/${id}/record`, { headers: { 'x-participant-key': other.body.participant.key } })).status, 401);
      const end = await post(`/incidents/${id}/end`, {}, { 'x-participant-key': ravi.key });
      t.check('a non-owner cannot end the incident', end.status === 403 || end.status === 401, '401/403', String(end.status));
      t.eq('and it is still active', (await t.truth())!.incident.status, 'active');
      const sock = io(`${API.replace('/api', '')}/incident`, { auth: { incidentId: id, participantKey: other.body.participant.key, lastSeq: 0 }, transports: ['websocket'], reconnection: false });
      const err = await new Promise<string>((res) => { sock.once('connect_error', (e) => res(e.message)); sock.once('snapshot', () => res('SNAPSHOT')); setTimeout(() => res('timeout'), 4000); });
      sock.close();
      t.check('a live-feed connection with someone else\'s key is refused', err !== 'SNAPSHOT', 'refused', err);
      void asha;
    },
  },
  {
    id: 'l3-accessibility', title: 'Controls have names a screen reader can use', level: 'L3', category: 'accessibility', reqs: ['NFR-8.2'],
    async run(t) {
      const asha = await t.actor('Asha', 'desktop', [18.5613, 73.6944]);
      await t.startIncident(asha, 'Accessibility');
      for (const name of ['chat', 'mark']) {
        await tab(asha, name);
        const bad = await asha.page.evaluate(() => [...document.querySelectorAll('input:not([type=hidden]), select, textarea, button')].filter((e) => {
          const el = e as HTMLInputElement; const r = el.getBoundingClientRect();
          if (!r.width || !r.height) return false;
          const label = el.getAttribute('aria-label') || el.getAttribute('aria-labelledby') || (el.labels && el.labels.length) || el.textContent?.trim() || el.getAttribute('title');
          return !label;
        }).map((e) => `${e.tagName.toLowerCase()}[${(e as HTMLElement).dataset.testid ?? ''}]`));
        t.check(`every visible control on the ${name} tab has an accessible name`, bad.length === 0, 'none unnamed', bad.join(', '));
      }
      await tab(asha, 'chat');
      t.check('the chat log is announced to screen readers (role=log or aria-live)', await asha.page.getByTestId('chat-log').evaluate((e) => e.getAttribute('role') === 'log' || !!e.getAttribute('aria-live')), 'role/aria-live', 'neither');
    },
  },
  {
    id: 'l3-performance', title: 'Joins quickly, stays calm over time (no reconnect storm, no runaway DOM)', level: 'L3', category: 'performance', reqs: ['NFR-8.3', 'NFR-8.1'],
    async run(t) {
      const asha = await t.actor('Asha', 'desktop', [18.5613, 73.6944]);
      const t0 = Date.now();
      await t.startIncident(asha, 'Performance');
      await asha.page.getByTestId('roster-row').first().waitFor();
      const ready = Date.now() - t0;
      t.check('the room is ready in under 5 s', ready < 5000, '< 5000 ms', `${ready} ms`);
      const dom0 = await asha.page.evaluate(() => document.querySelectorAll('*').length);
      const ravi = await t.actor('Ravi', 'phone', [18.562, 73.695]); await t.join(ravi);
      for (let i = 0; i < 10; i++) { await sendChat(ravi, `status ${i}`); await sleep(400); }
      await asha.page.waitForTimeout(20000);
      const sockets = t.ambient.sockets.get('Asha') ?? 0;
      t.check('the owner\'s browser opened at most 4 live connections in 30 s', sockets <= 4, '<= 4', String(sockets));
      const dom1 = await asha.page.evaluate(() => document.querySelectorAll('*').length);
      t.check('the page did not balloon while idle', dom1 < dom0 * 3 + 400, `< ${dom0 * 3 + 400}`, String(dom1));
      t.eq('all 10 messages arrived once and in order', (await t.truth())!.events.filter((e: any) => e.type === 'chat.message').map((e: any) => e.data.text), Array.from({ length: 10 }, (_, i) => `status ${i}`));
    },
  },
];
void faults;
