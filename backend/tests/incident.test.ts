import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import { io as ioc, type Socket } from 'socket.io-client';
import { createApp } from '../src/app';
import { INCIDENT_NAMESPACE, type IncidentEvent, type IncidentSnapshot } from '@cockpit/protocol';

let app: ReturnType<typeof createApp>;
let baseUrl = '';

beforeAll(async () => {
  app = createApp({
    simSharedSecret: 's',
    simUrl: 'http://127.0.0.1:1',
    corsOrigin: ['*'],
    orgId: 'flytbase',
    videoApiUrl: 'http://127.0.0.1:1',
    videoRtspInternal: 'rtsp://localhost:8554',
    videoWhepPublicUrl: 'http://localhost:8889',
    videoSampleFiles: [],
  });
  await new Promise<void>((r) => app.httpServer.listen(0, r));
  const a = app.httpServer.address();
  baseUrl = `http://127.0.0.1:${typeof a === 'object' && a ? a.port : 0}`;
});
afterAll(() => {
  app.io.close();
  app.httpServer.close();
});
beforeEach(() => app.bugs.set([]));

const start = async () => {
  const r = await request(app.app)
    .post('/api/incidents')
    .send({ name: 'Warehouse fire', ownerName: 'Asha', location: { latitude: 12.9, longitude: 77.6 } });
  expect(r.status).toBe(201);
  return r.body as {
    incident: { id: string };
    joinToken: string;
    reviewToken: string;
    participant: { id: string; key: string };
  };
};

const join = (id: string, token: string, name: string, requestId?: string) =>
  request(app.app).post(`/api/incidents/${id}/join`).send({ token, name, requestId });

function connect(incidentId: string, participantKey: string, lastSeq = 0) {
  return new Promise<{ socket: Socket; snapshot: IncidentSnapshot; events: IncidentEvent[] }>((resolve, reject) => {
    const socket = ioc(`${baseUrl}${INCIDENT_NAMESPACE}`, {
      auth: { incidentId, participantKey, lastSeq },
      transports: ['websocket'],
      reconnection: false,
    });
    // Client rule: apply an event only if its seq is newer than anything already held.
    const events: IncidentEvent[] = [];
    let high = 0;
    socket.on('event', (e: IncidentEvent) => {
      if (e.seq > high) {
        high = e.seq;
        events.push(e);
      }
    });
    socket.on('snapshot', (snapshot: IncidentSnapshot) => {
      high = Math.max(high, snapshot.lastSeq);
      events.length = 0; // live events seen before the snapshot are already inside it
      resolve({ socket, snapshot, events });
    });
    socket.on('connect_error', reject);
  });
}
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

describe('incident lifecycle', () => {
  it('starts with an unguessable token and the owner as first participant', async () => {
    const s = await start();
    expect(s.joinToken.length).toBeGreaterThanOrEqual(32); // >=192 bits base64url
    const rec = await request(app.app).get(`/api/incidents/${s.incident.id}/record`).set('x-participant-key', s.participant.key);
    expect(rec.body.participants).toHaveLength(1);
    expect(rec.body.participants[0].isOwner).toBe(true);
    expect(rec.body.events.map((e: IncidentEvent) => e.type)).toEqual(['incident.started', 'participant.joined']);
  });

  it('rejects a wrong token and validates names', async () => {
    const s = await start();
    expect((await join(s.incident.id, 'nope', 'Ravi')).status).toBe(403);
    expect((await join(s.incident.id, s.joinToken, '   ')).status).toBe(400);
    expect((await join(s.incident.id, s.joinToken, 'x'.repeat(41))).status).toBe(400);
  });

  it('join is idempotent for the same requestId, distinct people stay distinct', async () => {
    const s = await start();
    const a = await join(s.incident.id, s.joinToken, 'Ravi', 'req-1');
    const b = await join(s.incident.id, s.joinToken, 'Ravi', 'req-1');
    const c = await join(s.incident.id, s.joinToken, 'Ravi', 'req-2'); // a different Ravi
    expect(b.body.participant.id).toBe(a.body.participant.id);
    expect(c.body.participant.id).not.toBe(a.body.participant.id);
    const rec = await request(app.app).get(`/api/incidents/${s.incident.id}/record`).set('x-participant-key', s.participant.key);
    expect(rec.body.participants).toHaveLength(3);
  });

  it('only the owner can end; ending kills the link and live access, record stays readable and read-only', async () => {
    const s = await start();
    const ravi = (await join(s.incident.id, s.joinToken, 'Ravi')).body.participant;
    const live = await connect(s.incident.id, ravi.key);
    const closed = new Promise((r) => live.socket.on('closed', r));

    expect((await request(app.app).post(`/api/incidents/${s.incident.id}/end`).set('x-participant-key', ravi.key)).status).toBe(403);
    const end = await request(app.app).post(`/api/incidents/${s.incident.id}/end`).set('x-participant-key', s.participant.key);
    expect(end.body.incident.status).toBe('ended');
    await closed;
    await wait(300);
    expect(live.socket.connected).toBe(false);

    expect((await join(s.incident.id, s.joinToken, 'Late')).status).toBe(410);
    await expect(connect(s.incident.id, ravi.key)).rejects.toBeTruthy();
    expect((await request(app.app).post(`/api/incidents/${s.incident.id}/leave`).set('x-participant-key', ravi.key)).status).toBe(409);

    const rec = await request(app.app).get(`/api/incidents/${s.incident.id}/record`).set('x-review-token', s.reviewToken);
    expect(rec.status).toBe(200);
    expect(rec.body.events.at(-1).type).toBe('incident.ended');
  });

  it('keeps one incident away from another', async () => {
    const a = await start();
    const b = await start();
    expect((await join(b.incident.id, a.joinToken, 'Spy')).status).toBe(403);
    await expect(connect(b.incident.id, a.participant.key)).rejects.toBeTruthy();
    expect((await request(app.app).get(`/api/incidents/${b.incident.id}/record`).set('x-participant-key', a.participant.key)).status).toBe(401);
  });
});

describe('realtime', () => {
  it('broadcasts presence in order with gap-free seq, and resumes without duplicates', async () => {
    const s = await start();
    const owner = await connect(s.incident.id, s.participant.key);
    const ravi = (await join(s.incident.id, s.joinToken, 'Ravi')).body.participant;
    const r1 = await connect(s.incident.id, ravi.key);
    await wait(100);
    r1.socket.disconnect();
    await wait(100);

    const seqs = owner.events.map((e) => e.seq);
    expect(seqs).toEqual([...seqs].sort((x, y) => x - y));
    expect(new Set(seqs).size).toBe(seqs.length);
    expect(owner.events.map((e) => e.type)).toEqual(['participant.joined', 'participant.connected', 'participant.disconnected']);

    // resume from lastSeq: only the missed tail, nothing repeated
    const lastSeen = seqs.at(-1)!;
    await request(app.app).post(`/api/incidents/${s.incident.id}/leave`).set('x-participant-key', ravi.key);
    const resumed = await connect(s.incident.id, s.participant.key, lastSeen);
    expect(resumed.snapshot.events.map((e) => e.type)).toEqual(['participant.left']);
    owner.socket.disconnect();
    resumed.socket.disconnect();
  });

  it('late joiner receives the history so far', async () => {
    const s = await start();
    await join(s.incident.id, s.joinToken, 'Ravi');
    const late = (await join(s.incident.id, s.joinToken, 'Late')).body.participant;
    const c = await connect(s.incident.id, late.key);
    expect(c.snapshot.events.length).toBeGreaterThanOrEqual(4);
    expect(c.snapshot.participants.map((p) => p.name)).toEqual(['Asha', 'Ravi', 'Late']);
    c.socket.disconnect();
  });
});

describe('injected bugs actually change behaviour (so the tester has something to find)', () => {
  it('join-double duplicates a participant on retry', async () => {
    app.bugs.set(['join-double']);
    const s = await start();
    await join(s.incident.id, s.joinToken, 'Ravi', 'req-1');
    await join(s.incident.id, s.joinToken, 'Ravi', 'req-1');
    const rec = await request(app.app).get(`/api/incidents/${s.incident.id}/record`).set('x-participant-key', s.participant.key);
    expect(rec.body.participants.filter((p: { name: string }) => p.name === 'Ravi')).toHaveLength(2);
  });

  it('end-noop answers success but the incident stays active', async () => {
    app.bugs.set(['end-noop']);
    const s = await start();
    await request(app.app).post(`/api/incidents/${s.incident.id}/end`).set('x-participant-key', s.participant.key);
    expect((await join(s.incident.id, s.joinToken, 'Still')).status).toBe(201);
  });

  it('stale-join-token lets people into an ended incident', async () => {
    app.bugs.set(['stale-join-token']);
    const s = await start();
    await request(app.app).post(`/api/incidents/${s.incident.id}/end`).set('x-participant-key', s.participant.key);
    expect((await join(s.incident.id, s.joinToken, 'Ghost')).status).toBe(201);
  });
});

describe('persistence', () => {
  it('saves presence events too, so a restart does not lose log entries clients already saw', async () => {
    const { mkdtempSync, readFileSync } = await import('node:fs');
    const { tmpdir } = await import('node:os');
    const { join } = await import('node:path');
    const { IncidentService } = await import('../src/incident/service');
    const { BugFlags } = await import('../src/incident/flags');
    const file = join(mkdtempSync(join(tmpdir(), 'inc-')), 'i.json');
    const a = new IncidentService({ flags: new BugFlags(), filePath: file });
    const c = a.create({ name: 'F', ownerName: 'O', location: { latitude: 1, longitude: 2 } });
    a.connectionOpened(c.incident.id, c.participant.id); // presence only, no other write
    a.flush();
    const saved = JSON.parse(readFileSync(file, 'utf8'))[0];
    expect(saved.events.map((e: IncidentEvent) => e.type)).toContain('participant.connected');
    const b = new IncidentService({ flags: new BugFlags(), filePath: file });
    expect(b.snapshot(c.incident.id, null).lastSeq).toBe(saved.events.length);
  });
});
