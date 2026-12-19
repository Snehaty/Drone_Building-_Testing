import type { Page } from 'playwright';
import type { Scenario } from '../lib/kit';
import { faults, post, sim, sleep } from '../lib/kit';

/** What the video row shows to the user right now. */
const video = (p: Page) => p.evaluate(() => {
  const row = document.querySelector('[data-testid="drone-row"][data-attr="video"]');
  const v = document.querySelector('[data-testid="video-player"]') as HTMLVideoElement | null;
  return {
    label: row?.getAttribute('data-state') ?? 'none', droneId: v?.dataset.droneId ?? '', src: v?.dataset.src ?? '',
    frames: Number(v?.dataset.frames ?? 0), conn: v?.dataset.conn ?? '', width: v?.videoWidth ?? 0, hasPlayer: !!v,
  };
});
/** A 16x9 brightness fingerprint of the picture currently on screen. */
const fingerprint = (p: Page) => p.evaluate(() => {
  const v = document.querySelector('[data-testid="video-player"]') as HTMLVideoElement | null;
  if (!v || !v.videoWidth) return [] as number[];
  const c = document.createElement('canvas'); c.width = 16; c.height = 9;
  const g = c.getContext('2d')!; g.drawImage(v, 0, 0, 16, 9);
  const d = g.getImageData(0, 0, 16, 9).data; const out: number[] = [];
  for (let i = 0; i < d.length; i += 4) out.push((d[i] + d[i + 1] + d[i + 2]) / 3);
  return out;
});
const distance = (a: number[], b: number[]) => (a.length && a.length === b.length ? a.reduce((s, x, i) => s + Math.abs(x - b[i]), 0) / a.length : 0);
/** Start from a known-good world: no faults, every stream (re)started. Earlier faults must not leak into this scenario. */
async function freshWorld() {
  await faults.clear();
  await post('/control/video', { action: 'stop' });
  await sleep(500);
  await post('/control/video', { action: 'start' });
  await sim.reset(); await sim.start();
  await sleep(2500);
}
const pickDrone = (p: Page, id: string) => p.locator(`[data-testid="drone-chip"][data-drone-id="${id}"]`).click();

export const scenarios: Scenario[] = [
  {
    id: 'l2-video-plays', title: 'Drone video plays, with frames really advancing, and says Live', level: 'L2', category: 'video', reqs: ['FR-3.5', 'NFR-8.1'], needs: 'video',
    async run(t) {
      await freshWorld();
      const asha = await t.actor('Asha', 'desktop', [18.5613, 73.6944]);
      await t.startIncident(asha, 'Video plays');
      await pickDrone(asha.page, 'drone-2');
      const up = await t.eventually(async () => { const v = await video(asha.page); return v.frames > 5 && v.width > 0; }, 15000);
      t.check('the video appears and starts playing', !!up, 'frames arriving', JSON.stringify(await video(asha.page)));
      const a = await video(asha.page); await sleep(3000); const b = await video(asha.page);
      t.check('frames keep advancing (at least 15 in 3 s)', b.frames - a.frames >= 15, '>= 15', String(b.frames - a.frames));
      t.eq('a moving picture is labelled Live', b.label, 'live');
      t.check('the player is showing drone-2\'s stream', b.droneId === 'drone-2' && b.src.includes('/drone-2/'), 'drone-2', `${b.droneId} ${b.src}`);
      t.check('the picture is a real size', b.width >= 320, '>= 320 px', String(b.width));
    },
  },
  {
    id: 'l2-video-frozen', title: 'A frozen video is never labelled Live, and recovers by itself', level: 'L2', category: 'video', reqs: ['FR-3.5', 'NFR-8.1'], needs: 'video',
    async run(t) {
      await freshWorld();
      const asha = await t.actor('Asha', 'desktop', [18.5613, 73.6944]);
      await t.startIncident(asha, 'Video frozen');
      await pickDrone(asha.page, 'drone-2');
      await t.eventually(async () => (await video(asha.page)).label === 'live', 15000);
      t.eq('before the fault the video is Live', (await video(asha.page)).label, 'live');

      await faults.set('video-freeze', { deviceId: 'drone-2', seconds: 16 });
      await sleep(6000); // > 3 expected frame intervals with no new frames
      // Judge by what the user could see: if no new frame arrived in the last 5 s, Live is a lie (Live means < 3 s old).
      const s1 = await video(asha.page); await sleep(3500); const s2 = await video(asha.page);
      const stuck = s2.frames === s1.frames;
      t.check('(test premise) the picture really stopped', stuck, 'frames not advancing', `${s1.frames} -> ${s2.frames}`);
      if (stuck) t.check('a picture that has stopped is not labelled Live', s2.label !== 'live', 'delayed / stale / disconnected', s2.label);
      await faults.clear();
      const back = await t.eventually(async () => { const v = await video(asha.page); return v.label === 'live' && v.frames > 0; }, 30000, 500);
      t.check('after the stream returns, frames flow and the label is Live again', !!back, 'live', JSON.stringify(await video(asha.page)));
    },
  },
  {
    id: 'l2-video-switch', title: 'Choosing another drone shows that drone\'s video', level: 'L2', category: 'video', reqs: ['FR-3.5', 'FR-2.3'], needs: 'video',
    async run(t) {
      await freshWorld();
      const asha = await t.actor('Asha', 'desktop', [18.5613, 73.6944]);
      await t.startIncident(asha, 'Video switch');
      const seen: Record<string, { src: string; print: number[] }> = {};
      for (const id of ['drone-2', 'drone-3']) {
        await pickDrone(asha.page, id);
        const ok = await t.eventually(async () => { const v = await video(asha.page); return v.droneId === id && v.frames > 10 && v.width > 0; }, 15000);
        t.check(`${id}: its video loads`, !!ok, 'playing', JSON.stringify(await video(asha.page)));
        const v = await video(asha.page);
        t.check(`${id}: the stream being played is ${id}'s`, v.src.includes(`/${id}/`), `.../${id}/...`, v.src);
        seen[id] = { src: v.src, print: await fingerprint(asha.page) };
      }
      t.check('the two drones play different streams', seen['drone-2'].src !== seen['drone-3'].src);
      t.check('and the pictures actually differ', distance(seen['drone-2'].print, seen['drone-3'].print) > 6, 'different footage', `distance ${distance(seen['drone-2'].print, seen['drone-3'].print).toFixed(1)}`);
    },
  },
];
