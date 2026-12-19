import { EventEmitter } from 'node:events';
import {
  DEVICES_TOPIC,
  EXPECTED_INTERVAL_MS,
  freshnessOf,
  parseTopic,
  type DeviceInfo,
  type DroneFeed,
  type DroneState,
  type Freshness,
  type TelemetryBatch,
  type TelemetryUpdate,
} from '@cockpit/protocol';
import type { BugFlags } from './flags.js';
import type { IncidentService } from './service.js';

const FLUSH_MS = 250;
const POSITION_FREEZE_AFTER = 40; // forwarded in-flight positions (~20 s at 2 Hz) before the injected bug bites

/**
 * Sits between the simulator feed and the incident rooms.
 *  - keeps the latest value + arrival time of every attribute a drone reports (any attribute, FR-3.3)
 *  - batches updates so a weak network gets one small message instead of many
 *  - watches each drone's link freshness and writes changes into the incident record
 */
export class DroneRelay extends EventEmitter {
  private devices = new Map<string, DeviceInfo>();
  private drones = new Map<string, DroneState>();
  private queue: TelemetryUpdate[] = [];
  private simConnected = false;
  private linkState = new Map<string, Freshness>();
  private flightStatus = new Map<string, string>();
  private inFlightForwards = new Map<string, number>();
  private timers: ReturnType<typeof setInterval>[] = [];
  private lastLogged = new Map<string, { t: number; lat: number; lon: number }>();

  constructor(
    private svc: IncidentService,
    private flags: BugFlags,
    private now: () => number = Date.now,
  ) {
    super();
  }

  start(): void {
    this.timers.push(setInterval(() => this.flush(), FLUSH_MS), setInterval(() => this.monitor(), 1000));
    for (const t of this.timers) t.unref?.();
  }

  stop(): void {
    for (const t of this.timers) clearInterval(t);
    this.timers = [];
  }

  setSimConnected(connected: boolean): void {
    if (this.simConnected === connected) return;
    this.simConnected = connected;
    this.emit('feed', this.feed());
    this.monitor();
  }

  /** Called for every message the simulator publishes, after fault injection (drops/delays) has been applied upstream. */
  ingest(topic: string, payload: unknown, receivedAt = this.now()): void {
    if (topic === DEVICES_TOPIC) return void this.setDevices(payload);
    const parsed = parseTopic(topic);
    if (!parsed) return;
    let deviceId = parsed.deviceId;
    const attribute = String(parsed.attribute);
    if (!this.isDrone(deviceId)) return;

    if (attribute === 'alerts') {
      const a = (payload ?? {}) as Record<string, unknown>;
      this.svc.recordSystemAll('drone.alert', { deviceId, level: a.level, code: a.code, message: a.message });
      return;
    }

    if (this.flags.has('drone-swap') && attribute === 'battery') {
      if (deviceId === 'drone-1') deviceId = 'drone-2';
      else if (deviceId === 'drone-2') deviceId = 'drone-1'; // BUG: battery lands on the wrong drone
    }

    if (attribute === 'flight_status') {
      const fs = payload as { flight_status?: string; in_air?: boolean };
      const prev = this.flightStatus.get(deviceId);
      if (fs.flight_status && prev !== fs.flight_status) {
        this.flightStatus.set(deviceId, fs.flight_status);
        if (prev !== undefined) this.svc.recordSystemAll('drone.status', { deviceId, from: prev, to: fs.flight_status });
      }
      if (!fs.in_air) this.inFlightForwards.set(deviceId, 0);
    }

    if (this.flags.has('position-freeze') && attribute === 'global_position') {
      const flying = ['in_flight', 'taking_off', 'landing'].includes(this.flightStatus.get(deviceId) ?? '');
      if (flying) {
        const n = (this.inFlightForwards.get(deviceId) ?? 0) + 1;
        this.inFlightForwards.set(deviceId, n);
        if (n > POSITION_FREEZE_AFTER) return; // BUG: silently stops updating while the drone keeps flying
      }
    }

    if (attribute === 'global_position') this.logPosition(deviceId, payload, receivedAt);
    const d = this.ensure(deviceId);
    d.attrs[attribute] = { payload, receivedAt };
    this.queue.push({ deviceId, attribute, payload, receivedAt });
  }

  /** Drone track for the review replay: at most one point per 5 s, and only when it moved (or every 30 s). */
  private logPosition(deviceId: string, payload: unknown, at: number): void {
    const pos = (payload as { position?: { latitude: number; longitude: number; height: number } }).position;
    if (!pos) return;
    const last = this.lastLogged.get(deviceId);
    const moved = !last || Math.hypot(pos.latitude - last.lat, pos.longitude - last.lon) > 1e-5;
    if (last && (at - last.t < 5000 || (!moved && at - last.t < 30000))) return;
    this.lastLogged.set(deviceId, { t: at, lat: pos.latitude, lon: pos.longitude });
    this.svc.recordSystemAll('drone.position', { deviceId, latitude: pos.latitude, longitude: pos.longitude, height: pos.height });
  }

  feed(): DroneFeed {
    return { drones: [...this.drones.values()], simConnected: this.simConnected, serverTime: this.now() };
  }

  /** Telemetry link state of one drone: how old is the newest thing we heard from it. */
  linkOf(d: DroneState): { state: Freshness; ageMs: number | null } {
    const times = Object.values(d.attrs).map((a) => a.receivedAt);
    if (times.length === 0) return { state: 'unavailable', ageMs: null };
    const ageMs = this.now() - Math.max(...times);
    const hb = d.attrs.heartbeat?.payload as { connected?: boolean } | undefined;
    const sourceUp = this.simConnected && hb?.connected !== false;
    return { state: freshnessOf(ageMs, EXPECTED_INTERVAL_MS.telemetry, { connected: sourceUp }), ageMs };
  }

  /** Writes link-state changes into the incident record (drone activity, FR-5.2). */
  monitor(): void {
    for (const d of this.drones.values()) {
      const { state, ageMs } = this.linkOf(d);
      const prev = this.linkState.get(d.id);
      if (prev === state) continue;
      this.linkState.set(d.id, state);
      if (prev === undefined && state === 'unavailable') continue;
      this.svc.recordSystemAll('freshness.changed', { deviceId: d.id, source: 'telemetry', from: prev ?? 'unavailable', to: state, ageMs });
    }
  }

  flush(): void {
    if (this.queue.length === 0) return;
    const batch: TelemetryBatch = { updates: this.queue, serverTime: this.now() };
    this.queue = [];
    this.emit('batch', batch);
  }

  private isDrone(id: string): boolean {
    const known = this.devices.get(id);
    return known ? known.type === 'drone' : id.startsWith('drone');
  }

  private ensure(id: string): DroneState {
    let d = this.drones.get(id);
    if (!d) {
      d = { id, name: this.devices.get(id)?.name ?? id, attrs: {} };
      this.drones.set(id, d);
      this.emit('feed', this.feed());
    }
    return d;
  }

  private setDevices(payload: unknown): void {
    if (!Array.isArray(payload)) return;
    const list = payload as DeviceInfo[];
    this.devices = new Map(list.map((d) => [d.id, d]));
    const droneIds = new Set(list.filter((d) => d.type === 'drone').map((d) => d.id));
    for (const id of [...this.drones.keys()]) {
      if (!droneIds.has(id)) {
        this.drones.delete(id);
        this.linkState.delete(id);
      }
    }
    for (const dev of list) {
      if (dev.type !== 'drone') continue;
      const d = this.ensure(dev.id);
      d.name = dev.name;
    }
    this.emit('feed', this.feed());
  }
}
