import { beforeEach, describe, expect, it } from 'vitest';
import { DEVICES_TOPIC, type IncidentEvent, type TelemetryBatch } from '@cockpit/protocol';
import { BugFlags } from '../src/incident/flags';
import { DroneRelay } from '../src/incident/drones';
import { IncidentService } from '../src/incident/service';

let t = 1_000_000;
const clock = () => t;
let flags: BugFlags;
let svc: IncidentService;
let relay: DroneRelay;
let incId: string;

const T = (id: string, attr: string) => `flytbase/${id}/telemetry/${attr}`;
const devices = [
  { id: 'dock-1', type: 'dock', name: 'Dock 1' },
  { id: 'drone-1', type: 'drone', name: 'Drone 1' },
  { id: 'drone-2', type: 'drone', name: 'Drone 2' },
];
const log = (): IncidentEvent[] => svc.snapshot(incId, null).events;

beforeEach(() => {
  t = 1_000_000;
  flags = new BugFlags();
  svc = new IncidentService({ flags, now: clock });
  relay = new DroneRelay(svc, flags, clock);
  const created = svc.create({ name: 'F', ownerName: 'O', location: { latitude: 1, longitude: 2 } });
  incId = created.incident.id;
  svc.connectionOpened(incId, created.participant.id); // somebody is watching: drone events are only recorded for watched incidents
  relay.setSimConnected(true);
  relay.ingest(DEVICES_TOPIC, devices);
});

describe('drone relay', () => {
  it('lists only drones, never docks', () => {
    expect(relay.feed().drones.map((d) => d.id)).toEqual(['drone-1', 'drone-2']);
    relay.ingest(T('dock-1', 'dock'), { status: 'closed' });
    expect(relay.feed().drones.map((d) => d.id)).toEqual(['drone-1', 'drone-2']);
  });

  it('keeps any attribute a drone reports, including ones nobody planned for (FR-3.3)', () => {
    relay.ingest(T('drone-1', 'radiation_level'), { microsieverts: 0.4, sensor: { id: 'r7' } });
    const a = relay.feed().drones[0].attrs;
    expect(a.radiation_level.payload).toEqual({ microsieverts: 0.4, sensor: { id: 'r7' } });
  });

  it('batches updates for the network and stamps the arrival time', () => {
    const batches: TelemetryBatch[] = [];
    relay.on('batch', (b) => batches.push(b));
    relay.ingest(T('drone-1', 'battery'), { percent: 90 });
    relay.ingest(T('drone-1', 'battery'), { percent: 89 });
    expect(batches).toHaveLength(0);
    relay.flush();
    expect(batches).toHaveLength(1);
    expect(batches[0].updates.map((u) => u.receivedAt)).toEqual([t, t]);
  });

  it('records alerts and flight state changes in the incident record', () => {
    relay.ingest(T('drone-1', 'flight_status'), { flight_status: 'standby', in_air: false });
    relay.ingest(T('drone-1', 'flight_status'), { flight_status: 'taking_off', in_air: true });
    relay.ingest(T('drone-1', 'alerts'), { level: 'warning', code: 'LOW_BATTERY', message: 'Battery low' });
    const types = log().map((e) => e.type);
    expect(types).toContain('drone.status');
    expect(types).toContain('drone.alert');
    expect(log().find((e) => e.type === 'drone.status')!.data).toMatchObject({ deviceId: 'drone-1', from: 'standby', to: 'taking_off' });
  });

  it('walks live -> delayed -> stale on the exact thresholds and logs each change', () => {
    relay.ingest(T('drone-1', 'heartbeat'), { connected: true });
    relay.monitor();
    const states = () => log().filter((e) => e.type === 'freshness.changed').map((e) => e.data.to);
    expect(states()).toEqual(['live']);
    t += 2999; relay.monitor(); // 2.999 s < 3 s
    expect(states()).toEqual(['live']);
    t += 1; relay.monitor(); // 3.000 s: delayed
    expect(states()).toEqual(['live', 'delayed']);
    t += 6999; relay.monitor(); // 9.999 s
    expect(states()).toEqual(['live', 'delayed']);
    t += 1; relay.monitor(); // 10 s: stale
    expect(states()).toEqual(['live', 'delayed', 'stale']);
    relay.ingest(T('drone-1', 'heartbeat'), { connected: true }); relay.monitor();
    expect(states().at(-1)).toBe('live');
  });

  it('says disconnected when the simulator is gone, however fresh the last value is', () => {
    relay.ingest(T('drone-1', 'heartbeat'), { connected: true });
    relay.monitor();
    relay.setSimConnected(false);
    expect(log().filter((e) => e.type === 'freshness.changed').at(-1)!.data.to).toBe('disconnected');
  });
});

describe('injected defects change relay behaviour', () => {
  it('drone-swap puts drone-2 battery under drone-1', () => {
    flags.set(['drone-swap']);
    relay.ingest(T('drone-2', 'battery'), { percent: 41 });
    const d1 = relay.feed().drones.find((d) => d.id === 'drone-1')!;
    expect((d1.attrs.battery.payload as { percent: number }).percent).toBe(41);
  });

  it('position-freeze stops forwarding positions after ~20 s of flight', () => {
    flags.set(['position-freeze']);
    relay.ingest(T('drone-1', 'flight_status'), { flight_status: 'in_flight', in_air: true });
    for (let i = 0; i < 60; i++) relay.ingest(T('drone-1', 'global_position'), { position: { latitude: i, longitude: 0 } });
    const p = relay.feed().drones.find((d) => d.id === 'drone-1')!.attrs.global_position.payload as { position: { latitude: number } };
    expect(p.position.latitude).toBe(39); // 40 forwarded, the rest swallowed
  });
});

describe('abandoned incidents', () => {
  it('stop collecting drone events once nobody is connected', () => {
    const svc2 = new IncidentService({ flags: new BugFlags([]), now: () => Date.now() });
    const made = svc2.create({ name: 'Empty', ownerName: 'O', location: { latitude: 1, longitude: 2 } });
    const id2 = made.incident.id;
    svc2.recordSystemAll('drone.alert', { deviceId: 'd', level: 'warn', code: 'x', message: 'm' });
    expect(svc2.snapshot(id2, made.participant.id, 0, { all: true }).events.filter((e) => e.type === 'drone.alert')).toHaveLength(0);
  });
});
