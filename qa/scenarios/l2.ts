import type { Scenario } from '../lib/kit';
import { faults, inject, sim, sleep } from '../lib/kit';
import { expectedFreshness, metres } from '../lib/oracle';
import { droneCard, mapDrones, tab } from './helpers';

const num = (v: string | undefined) => (v === undefined ? NaN : Number(v));

async function flyDrone(id: string) {
  await sim.reset(); await sim.start();
  await sim.command(id, 'takeoff');
}

export const scenarios: Scenario[] = [
  {
    id: 'l2-drone-truth', title: 'Drone panel and map match the simulator (every drone, not just the first)', level: 'L2', category: 'data', reqs: ['FR-2.3', 'FR-3.1', 'FR-3.2'],
    async run(t) {
      await sim.reset(); await sim.start();
      // Only drone-1 flies: its battery drains while drone-2's stays full, so a mix-up between them shows.
      await sim.command('drone-1', 'takeoff');
      const asha = await t.actor('Asha', 'desktop', [18.5613, 73.6944]);
      await t.startIncident(asha, 'Drone truth');
      await t.eventually(async () => (await droneCard(asha.page)).rows.battery, 15000);
      await asha.page.waitForTimeout(30000); // let it climb, move and drain a little

      for (const id of ['drone-1', 'drone-2']) {
        await asha.page.locator(`[data-testid="drone-chip"][data-drone-id="${id}"]`).click();
        await t.eventually(async () => (await droneCard(asha.page)).id === id, 4000);
        await sleep(1500);
        const truth = (await sim.state()).drones[id];
        const card = await droneCard(asha.page);
        const lat = num(card.rows.global_position?.fields['global_position.position.latitude']);
        const lon = num(card.rows.global_position?.fields['global_position.position.longitude']);
        const batt = num(card.rows.battery?.fields['battery.percent']);
        t.eq(`${id}: the card is about ${id}`, card.id, id);
        t.check(`${id}: panel position is within 40 m of the simulator`, metres(lat, lon, truth.latitude, truth.longitude) < 40, '< 40 m', `${metres(lat, lon, truth.latitude, truth.longitude).toFixed(0)} m`);
        t.check(`${id}: panel battery is within 1% of the simulator`, Math.abs(batt - truth.battery) <= 1, `${truth.battery}`, String(batt));
        const onMap = (await mapDrones(asha.page)).find((d) => d.id === `obj:drone:${id}`);
        t.check(`${id}: the map draws it within 40 m of the simulator`, !!onMap && metres(onMap.lat, onMap.lon, truth.latitude, truth.longitude) < 40, '< 40 m', onMap ? `${metres(onMap.lat, onMap.lon, truth.latitude, truth.longitude).toFixed(0)} m` : 'not drawn');
        if (id === 'drone-1') t.check('drone-1 shows less than a full battery after flying (its own battery, not drone-2\'s)', batt < 99.5, '< 99.5', String(batt));
        t.eq(`${id}: flight state shown matches`, card.rows.flight_status?.fields['flight_status.flight_status'], truth.status);
      }
    },
  },
  {
    id: 'l2-position-moves', title: 'A flying drone keeps moving on the map over 30+ seconds', level: 'L2', category: 'data', reqs: ['FR-2.3', 'FR-3.1'],
    async run(t) {
      await flyDrone('drone-1');
      const asha = await t.actor('Asha', 'desktop', [18.5613, 73.6944]);
      await t.startIncident(asha, 'Movement');
      await asha.page.waitForTimeout(15000);
      const samples: { lat: number; lon: number; h: number; truthLat: number; truthLon: number }[] = [];
      for (let i = 0; i < 4; i++) {
        const card = await droneCard(asha.page);
        const truth = (await sim.state()).drones['drone-1'];
        samples.push({ lat: num(card.rows.global_position?.fields['global_position.position.latitude']), lon: num(card.rows.global_position?.fields['global_position.position.longitude']), h: truth.height, truthLat: truth.latitude, truthLon: truth.longitude });
        if (i < 3) await sleep(10000);
      }
      const moved = metres(samples[0].truthLat, samples[0].truthLon, samples[3].truthLat, samples[3].truthLon);
      const shown = metres(samples[0].lat, samples[0].lon, samples[3].lat, samples[3].lon);
      t.check('the simulated drone really moved (test premise)', moved > 20, '> 20 m', `${moved.toFixed(0)} m`);
      t.check('the position on screen moved with it over 30 s', shown > moved * 0.5, `> ${(moved * 0.5).toFixed(0)} m`, `${shown.toFixed(0)} m`);
      const last = samples[3];
      t.check('after 30 s the screen is still near the real position', metres(last.lat, last.lon, last.truthLat, last.truthLon) < 40, '< 40 m', `${metres(last.lat, last.lon, last.truthLat, last.truthLon).toFixed(0)} m`);
    },
  },
  {
    id: 'l2-unknown-field', title: 'A telemetry field nobody planned for still shows up', level: 'L2', category: 'data', reqs: ['FR-3.3'],
    async run(t) {
      await sim.reset(); await sim.start();
      const asha = await t.actor('Asha', 'desktop', [18.5613, 73.6944]);
      await t.startIncident(asha, 'Unknown field');
      await t.eventually(async () => (await droneCard(asha.page)).rows.battery, 15000);
      // a drone sends a sensor reading the product has never heard of
      for (let i = 0; i < 4; i++) { await inject('flytbase/drone-1/telemetry/radiation_level', { microsieverts: 7.25 + i, probe: 'alpha' }); await sleep(500); }
      const shown = await t.eventually(async () => {
        const c = await droneCard(asha.page);
        return c.rows.radiation_level;
      }, 8000);
      t.check('the new attribute appears in the drone panel', !!shown, 'a radiation_level row', 'missing');
      t.check('its values are shown (microsieverts)', !!shown && Object.keys(shown.fields).some((k) => k.includes('microsieverts')), 'microsieverts field', JSON.stringify(shown?.fields));
    },
  },
  {
    id: 'l2-drone-loss-visible', title: 'Losing the drone feed is visible whichever tab you are on', level: 'L2', category: 'usability', reqs: ['FR-3.4', 'NFR-8.1', 'FR-2.3'],
    async run(t) {
      await flyDrone('drone-1');
      const asha = await t.actor('Asha', 'desktop', [18.5613, 73.6944]);
      await t.startIncident(asha, 'Drone loss visible');
      await t.eventually(async () => (await droneCard(asha.page)).rows.battery, 15000);
      await tab(asha, 'chat'); // the person is reading messages, not looking at the drone panel
      await asha.page.waitForTimeout(2500);
      t.eq('while the drones are healthy there is no warning', await asha.page.getByTestId('drone-link-warning').count(), 0);
      await faults.set('sim-offline', { seconds: 40 });
      const seen = await t.eventually(async () => (await asha.page.getByTestId('drone-link-warning').count()) > 0, 20000);
      t.check('a warning appears even though the Drones tab is not open', !!seen, 'a visible drone-data warning', 'none');
      t.check('and it does not call the data live', !seen || (await asha.page.getByTestId('drone-link-warning').getAttribute('data-state')) !== 'live');
      await faults.clear(); await sim.start();
      t.check('the warning goes away when the feed returns', !!(await t.eventually(async () => (await asha.page.getByTestId('drone-link-warning').count()) === 0, 25000)));
    },
  },
  {
    id: 'l2-freshness', title: 'Freshness labels follow the rules (delay, source offline, recovery)', level: 'L2', category: 'freshness', reqs: ['FR-3.4', 'NFR-8.1'],
    async run(t) {
      await flyDrone('drone-1');
      const asha = await t.actor('Asha', 'desktop', [18.5613, 73.6944]);
      await t.startIncident(asha, 'Freshness');
      await t.eventually(async () => (await droneCard(asha.page)).rows.global_position?.state === 'live', 15000);
      const state = async () => (await droneCard(asha.page)).rows.global_position?.state;
      t.eq('healthy telemetry is Live', await state(), 'live');

      // 6 s of delay on a 1 s feed is 6 intervals: Delayed (3..10), never Live.
      const wantDelayed = expectedFreshness({ ageSec: 6, intervalSec: 1, viewerConnected: true, sourceConnected: true });
      await faults.set('socket-delay', { value: 6000 });
      const got = await t.eventually(async () => { const s = await state(); return s === wantDelayed ? s : undefined; }, 14000);
      t.eq('a 6 s old feed is labelled Delayed', got ?? await state(), wantDelayed);
      await faults.clear();
      t.check('and returns to Live when the delay clears', !!(await t.eventually(async () => (await state()) === 'live', 15000)), 'live', String(await state()));

      // Source goes silent: old data must never be called Live; eventually Disconnected.
      await faults.set('sim-offline', { seconds: 30 });
      const dc = await t.eventually(async () => { const c = await droneCard(asha.page); return c.rows.global_position?.state === 'disconnected' || c.rows.global_position?.state === 'stale'; }, 20000);
      t.check('when the drone feed dies the label leaves Live', !!dc, 'stale/disconnected', String(await state()));
      await faults.clear(); await sim.start();
      t.check('and recovers after the feed returns', !!(await t.eventually(async () => (await state()) === 'live', 25000)), 'live', String(await state()));
    },
  },
];
