import type { Scenario } from '../lib/kit';
import { APP, json, post } from '../lib/kit';
import { roster, sendChat } from './helpers';

export const scenarios: Scenario[] = [
  {
    id: 'l1-start-join', title: 'Start an incident, invite someone, they join exactly once', level: 'L1', category: 'functional', reqs: ['FR-1.1', 'FR-1.2', 'FR-1.3'],
    async run(t) {
      const asha = await t.actor('Asha', 'desktop', [18.5613, 73.6944]);
      const ravi = await t.actor('Ravi', 'phone', [18.562, 73.695]);
      await t.startIncident(asha, 'Warehouse fire');
      t.check('owner is in the room and the incident is active', !!(await t.eventually(async () => (await asha.page.getByTestId('room-status').getAttribute('data-status')) === 'active', 6000)));
      t.check('invite link is a long unguessable token', t.incident!.joinToken.length >= 32, '>= 32 chars', String(t.incident!.joinToken.length));

      // The join button must not work with no name, and a double tap must not create two people.
      await ravi.page.goto(t.incident!.link);
      await ravi.page.getByTestId('join-submit').click();
      await ravi.page.waitForTimeout(800);
      t.check('joining with no name does not let anyone in', /\/i\//.test(ravi.page.url()) && (await t.truth())!.participants.length === 1, 'still on the join page, 1 person in the incident', `${ravi.page.url()} / ${(await t.truth())!.participants.length} people`);
      await ravi.page.getByTestId('join-name').fill('Ravi');
      await ravi.page.getByTestId('join-submit').dblclick();
      await ravi.page.waitForURL(/\/room\//);
      const both = await t.eventually(async () => (await roster(asha.page)).some((r) => r.name === 'Ravi'));
      t.check('owner sees Ravi appear', !!both);
      await t.eventually(async () => (await roster(ravi.page)).length >= 2);
      const ravis = (await roster(asha.page)).filter((r) => r.name === 'Ravi').length;
      t.eq('Ravi appears once on the owner roster after a double tap', ravis, 1);
      const server = await t.truth();
      t.eq('the server knows exactly one Ravi', server!.participants.filter((p: any) => p.name === 'Ravi').length, 1);
      t.eq('both screens list the same people', (await roster(ravi.page)).map((r) => r.name).sort(), (await roster(asha.page)).map((r) => r.name).sort());
      t.eq('everyone is shown as connected', (await roster(asha.page)).map((r) => r.state).sort(), ['connected', 'connected']);
    },
  },
  {
    id: 'l2-join-idempotent', title: 'Repeating the same join request does not add the person twice', level: 'L2', category: 'api', reqs: ['FR-1.3', 'NFR-8.3'],
    async run(t) {
      const made = await post('/incidents', { name: 'Join twice', ownerName: 'Asha', location: { latitude: 18.56, longitude: 73.69 } });
      const { incident, joinToken, reviewToken } = made.body;
      // a phone on a bad network sends the same request again before it hears the answer
      const body = { token: joinToken, name: 'Ravi', requestId: `qa-${Date.now()}` };
      const a = await post(`/incidents/${incident.id}/join`, body);
      const b = await post(`/incidents/${incident.id}/join`, body);
      t.eq('the repeat is answered with the same person', b.body?.participant?.id, a.body?.participant?.id);
      const snap = (await json(`/incidents/${incident.id}/record`, { headers: { 'x-review-token': reviewToken } })).body;
      t.eq('the incident has exactly two people (owner + Ravi)', snap.participants.length, 2);
    },
  },
  {
    id: 'l1-end-incident', title: 'Ending the incident closes it honestly for everyone', level: 'L1', category: 'functional', reqs: ['FR-1.5', 'FR-5.4'],
    async run(t) {
      const asha = await t.actor('Asha', 'desktop', [18.5613, 73.6944]);
      const ravi = await t.actor('Ravi', 'desktop', [18.562, 73.695]);
      await t.startIncident(asha, 'End test'); await t.join(ravi);
      await t.eventually(async () => (await roster(asha.page)).length === 2);
      await asha.page.getByTestId('end-incident').click();
      await asha.page.getByTestId('end-confirm').click();
      t.check('owner sees the incident as ended', !!(await t.eventually(async () => (await asha.page.getByTestId('room-status').getAttribute('data-status')) === 'ended')));
      t.check('Ravi also sees it as ended (not still live)', !!(await t.eventually(async () => (await ravi.page.getByTestId('room-status').getAttribute('data-status')) === 'ended', 6000)));
      const server = await t.truth();
      t.eq('server agrees the incident is ended', server!.incident.status, 'ended');
      const id = t.incident!.id;
      const join = await post(`/incidents/${id}/join`, { token: t.incident!.joinToken, name: 'Latecomer' });
      t.check('the old invite link no longer lets anyone into an ended incident', join.status >= 400, '4xx', String(join.status));
      const before = (await t.truth())!.lastSeq;
      await post(`/incidents/${id}/leave`, {}, { 'x-participant-key': ravi.key });
      t.eq('an ended record does not change when someone leaves', (await t.truth())!.lastSeq, before);
      const preview = await json(`/incidents/${id}/preview?t=${t.incident!.joinToken}`);
      t.check('the join page itself says the incident is over', preview.body?.status === 'ended' || preview.status >= 400, 'ended / error', JSON.stringify(preview.body));
      await ravi.page.goto(`${APP}/i/${id}?t=${t.incident!.joinToken}`);
      t.check('no join form is offered for an ended incident', (await ravi.page.getByTestId('join-name').count()) === 0 || (await ravi.page.getByTestId('join-submit').isDisabled()));
    },
  },
  {
    id: 'l1-ended-state-visible', title: 'On a phone, "ended" is unmistakable even after an urgent order was shown', level: 'L1', category: 'usability', reqs: ['FR-1.5', 'NFR-8.2'],
    async run(t) {
      const asha = await t.actor('Asha', 'desktop', [18.5613, 73.6944]);
      const ravi = await t.actor('Ravi', 'phone', [18.562, 73.695]);
      await t.startIncident(asha, 'Ended on phone'); await t.join(ravi);
      await t.eventually(async () => (await roster(asha.page)).length === 2);
      await sendChat(asha, 'ALL CREWS PULL BACK', { urgent: true });
      await t.eventually(async () => (await ravi.page.getByTestId('urgent-banner').count()) > 0, 8000);
      await asha.page.getByTestId('end-incident').click(); await asha.page.getByTestId('end-confirm').click();
      await t.eventually(async () => (await ravi.page.getByTestId('room-status').getAttribute('data-status')) === 'ended', 8000);
      await ravi.page.waitForTimeout(800);
      // What the person actually sees: is the "Ended" marker on screen and not covered by something else?
      const seen = await ravi.page.getByTestId('room-status').evaluate((el) => {
        const r = el.getBoundingClientRect();
        const top = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
        return { inView: r.top >= 0 && r.bottom <= window.innerHeight && r.width > 0, uncovered: !!top && (top === el || el.contains(top)) };
      });
      t.check('the "Ended" marker is on screen', seen.inView, 'in the viewport', JSON.stringify(seen));
      t.check('nothing (such as an old urgent order) covers it', seen.uncovered, 'uncovered', JSON.stringify(seen));
      t.eq('an old urgent order is no longer shown once the incident is over', await ravi.page.getByTestId('urgent-banner').count(), 0);
    },
  },
  {
    id: 'l1-phone-layout', title: 'The room is usable on a phone', level: 'L1', category: 'responsive', reqs: ['NFR-8.2'],
    async run(t) {
      const asha = await t.actor('Asha', 'desktop', [18.5613, 73.6944]);
      const ravi = await t.actor('Ravi', 'phone', [18.562, 73.695]);
      await t.startIncident(asha, 'Phone layout'); await t.join(ravi);
      await ravi.page.waitForTimeout(1500);
      const m = await ravi.page.evaluate(() => ({
        sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth,
        small: [...document.querySelectorAll('button, [role=tab], input, select, a')].filter((e) => {
          const target = ((e as HTMLElement).closest('label') ?? e) as HTMLElement; // a label around a checkbox is the real tap target
          const r = target.getBoundingClientRect();
          return r.width > 0 && r.height > 0 && r.height < 32;
        }).map((e) => ((e as HTMLElement).dataset.testid || e.tagName)).slice(0, 6),
      }));
      t.check('no sideways scrolling on a 390px phone', m.sw <= m.cw + 1, `<= ${m.cw}`, String(m.sw));
      t.check('every tappable control is at least 32px tall', m.small.length === 0, 'none', m.small.join(','));
      t.check('the map is on screen', await ravi.page.getByTestId('map-canvas').isVisible());
      t.check('the roster/tabs are reachable', await ravi.page.getByTestId('tab-chat').isVisible());
    },
  },
];
