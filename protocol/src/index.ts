export const ORG_ID = 'flytbase';

export type FlightStatus = 'standby' | 'taking_off' | 'in_flight' | 'landing';

export type DroneAttribute =
  | 'heartbeat'
  | 'global_position'
  | 'attitude'
  | 'battery'
  | 'flight_status'
  | 'alerts'
  | 'video';

export type DockAttribute = 'heartbeat' | 'dock';

export type TelemetryAttribute = DroneAttribute | DockAttribute;

export const DRONE_ATTRIBUTES: DroneAttribute[] = [
  'heartbeat',
  'global_position',
  'attitude',
  'battery',
  'flight_status',
  'alerts',
  'video',
];

export const DOCK_ATTRIBUTES: DockAttribute[] = ['heartbeat', 'dock'];

export function topic(orgId: string, deviceId: string, attribute: TelemetryAttribute): string {
  return `${orgId}/${deviceId}/telemetry/${attribute}`;
}

export interface ParsedTopic {
  orgId: string;
  deviceId: string;
  attribute: TelemetryAttribute;
}

export function parseTopic(t: string): ParsedTopic | null {
  const parts = t.split('/');
  if (parts.length !== 4 || parts[2] !== 'telemetry') return null;
  return { orgId: parts[0], deviceId: parts[1], attribute: parts[3] as TelemetryAttribute };
}

export interface HeartbeatPayload {
  connected: boolean;
  system_time: number;
  device_heartbeat_timestamp: number;
}

export interface GlobalPositionPayload {
  position: {
    latitude: number;
    longitude: number;
    height: number;
    elevation: number;
    gps_satellites: number;
  };
  speed: { horizontal: number; vertical: number };
  home_position: { latitude: number; longitude: number; distance: number };
  timestamp: number;
}

export interface AttitudePayload {
  roll: number;
  pitch: number;
  yaw: number;
}

export interface BatteryPayload {
  percent: number;
  voltage: number;
  temperature: number;
  remaining_flight_time: number;
}

export interface FlightStatusPayload {
  flight_status: FlightStatus;
  mode: 'auto' | 'manual';
  in_air: boolean;
  armed: boolean;
}

export interface AlertPayload {
  level: 'info' | 'warning' | 'error';
  code: string;
  message: string;
  timestamp: number;
}

export interface VideoPayload {
  enabled: boolean;
  url: string | null;
}

export type DockStatus = 'closed' | 'opening' | 'open' | 'closing';

export interface DockPayload {
  status: DockStatus;
  dock_location: { latitude: number; longitude: number; altitude: number };
  weather: {
    temperature: number;
    humidity: number;
    rainfall: number;
    wind: { speed: number; direction: number };
  };
}

export type CommandType = 'takeoff' | 'land';

export interface Command {
  deviceId: string;
  type: CommandType;
}

export interface CommandAck {
  ok: boolean;
  error?: string;
}

export interface SimControl {
  action: 'start' | 'stop' | 'reset';
  speed?: number;
}

export interface VideoControl {
  action: 'start' | 'stop';
  deviceId?: string;
}

export interface DeviceInfo {
  id: string;
  type: 'drone' | 'dock';
  name: string;
  dockId?: string;
  droneId?: string;
}

export interface DroneSnapshot {
  id: string;
  status: FlightStatus;
  latitude: number;
  longitude: number;
  height: number;
  heading: number;
  battery: number;
}

export interface SimSnapshot {
  running: boolean;
  speed: number;
  tick: number;
  drones: Record<string, DroneSnapshot>;
}

export const DEVICES_TOPIC = 'devices';

export interface AddDroneRequest {
  name?: string;
  latitude?: number;
  longitude?: number;
}

export interface PublishMessage {
  topic: string;
  payload: unknown;
}

export const CLIENT_EVENTS = {
  SUBSCRIBE: 'Subscribe',
  UNSUBSCRIBE: 'Unsubscribe',
  COMMAND: 'command',
} as const;

export const SIM_EVENTS = {
  PUBLISH: 'publish',
} as const;

export type FaultKind =
  | 'socket-kick'
  | 'socket-refuse'
  | 'socket-delay'
  | 'socket-drop'
  | 'sim-offline'
  | 'video-freeze'
  | 'video-stutter'
  | 'video-degrade'
  | 'video-flicker';

export const FAULT_KINDS: FaultKind[] = [
  'socket-kick',
  'socket-refuse',
  'socket-delay',
  'socket-drop',
  'sim-offline',
  'video-freeze',
  'video-stutter',
  'video-degrade',
  'video-flicker',
];

export interface FaultRequest {
  kind: FaultKind;
  /** Video faults only: one drone, or every drone when omitted. */
  deviceId?: string;
  /** How long the fault stays active. Omitted = until cleared (kick is instantaneous). */
  seconds?: number;
  /** socket-delay: milliseconds; socket-drop: percent 0..100; video-flicker: restart period in seconds. */
  value?: number;
}

export interface ActiveFault {
  kind: FaultKind;
  deviceId?: string;
  /** Epoch ms when it clears itself, or null when it stays until cleared. */
  until: number | null;
  value?: number;
}

/* ---------------------------------------------------------------------------
 * Live Incident Response (shared between backend and frontend)
 * ------------------------------------------------------------------------- */

export const INCIDENT_NAMESPACE = '/incident';

export type IncidentStatus = 'active' | 'ended';

export interface GeoPoint {
  latitude: number;
  longitude: number;
}

export type IncidentEventType =
  | 'incident.started'
  | 'incident.ended'
  | 'incident.moved'
  | 'participant.joined'
  | 'participant.left'
  | 'participant.connected'
  | 'participant.disconnected'
  | 'participant.location'
  | 'marker.added'
  | 'marker.updated'
  | 'marker.removed'
  | 'chat.message'
  | 'share.note'
  | 'drone.request'
  | 'drone.status'
  | 'drone.position'
  | 'drone.alert'
  | 'freshness.changed';

/** One entry of the ordered incident record. `seq` is gap-free and monotonic per incident. */
export interface IncidentEvent {
  seq: number;
  /** Server time, epoch ms. */
  ts: number;
  type: IncidentEventType;
  actorId: string | null;
  actorName: string | null;
  data: Record<string, unknown>;
  /** Present only for private messages: participant ids allowed to see it (sender always may). */
  to?: string[];
}

export interface ParticipantInfo {
  id: string;
  name: string;
  isOwner: boolean;
  joinedAt: number;
  leftAt: number | null;
  /** Currently has a live connection to the incident. */
  connected: boolean;
  lastSeenAt: number;
  location: (GeoPoint & { updatedAt: number }) | null;
}

export interface IncidentSummary {
  id: string;
  name: string;
  status: IncidentStatus;
  location: GeoPoint;
  startedAt: number;
  endedAt: number | null;
}

export interface IncidentSnapshot {
  incident: IncidentSummary;
  /** For messages the viewer sent: seq -> participant ids that have seen it. */
  receipts?: Record<number, string[]>;
  participants: ParticipantInfo[];
  /** Events visible to the viewer with seq > the requested lastSeq. */
  events: IncidentEvent[];
  lastSeq: number;
  serverTime: number;
}

export const INCIDENT_CLIENT_EVENTS = { COMMAND: 'cmd' } as const;
export const INCIDENT_SERVER_EVENTS = {
  RECEIPT: 'receipt',
  SNAPSHOT: 'snapshot',
  EVENT: 'event',
  CLOSED: 'closed',
  DRONES: 'drones',
  TELEMETRY: 'telemetry',
} as const;

/* ---------------------------------------------------------------------------
 * Freshness (requirements §8.1): one rule for every live source.
 * I = expected update interval of the source. Live < 3I, Delayed < 10I, Stale >= 10I.
 * ------------------------------------------------------------------------- */

export type Freshness = 'live' | 'delayed' | 'stale' | 'disconnected' | 'unavailable';

export const EXPECTED_INTERVAL_MS = {
  telemetry: 1000,
  participantLocation: 5000,
  video: 1000,
} as const;

export function freshnessOf(
  ageMs: number | null,
  intervalMs: number,
  opts: { connected?: boolean } = {},
): Freshness {
  if (opts.connected === false) return 'disconnected';
  if (ageMs === null || !Number.isFinite(ageMs)) return 'unavailable';
  const age = Math.max(0, ageMs);
  if (age < 3 * intervalMs) return 'live';
  if (age < 10 * intervalMs) return 'delayed';
  return 'stale';
}

/* ---------------------------------------------------------------------------
 * Drones inside an incident (relayed to participants; they never touch the org socket)
 * ------------------------------------------------------------------------- */

export interface DroneAttrState {
  payload: unknown;
  /** Server time (epoch ms) when this value arrived from the simulator. Freshness is measured from here. */
  receivedAt: number;
}

export interface DroneState {
  id: string;
  name: string;
  /** Whatever attributes this drone reports. Not a fixed list (FR-3.3). */
  attrs: Record<string, DroneAttrState>;
}

export interface DroneFeed {
  drones: DroneState[];
  /** False while the simulator is not connected to the backend: the source itself is gone. */
  simConnected: boolean;
  serverTime: number;
}

export interface TelemetryUpdate {
  deviceId: string;
  attribute: string;
  payload: unknown;
  receivedAt: number;
}

export interface TelemetryBatch {
  updates: TelemetryUpdate[];
  serverTime: number;
}

/* ---------------------------------------------------------------------------
 * Marks on the map (FR-4.3): points, lines and areas, derived from the event log
 * ------------------------------------------------------------------------- */

export type MarkerKind = 'point' | 'line' | 'area';
export type MarkerCategory = 'note' | 'hazard' | 'sighting' | 'staging' | 'no-go' | 'search';
export const MARKER_CATEGORIES: MarkerCategory[] = ['note', 'hazard', 'sighting', 'staging', 'no-go', 'search'];
export const MARKER_LIMITS = { label: 80, text: 500, maxPoints: 50, imageBytes: 400_000 } as const;

export interface Marker {
  id: string;
  kind: MarkerKind;
  category: MarkerCategory;
  label: string;
  points: GeoPoint[];
  /** Small image (data URL) shared along with the mark. */
  image?: string;
  /** Context (FR-4.4): the drone this refers to, if any. */
  droneId?: string;
  createdBy: { id: string | null; name: string | null };
  createdAt: number;
  updatedAt: number;
  /** seq of the event that created it. */
  seq: number;
}

/** Current marks = fold of marker.* events in order. The same function serves server validation and every client. */
export function foldMarkers(events: IncidentEvent[]): Marker[] {
  const byId = new Map<string, Marker>();
  for (const e of events) {
    const d = e.data as Record<string, unknown>;
    const id = d.markerId as string | undefined;
    if (!id) continue;
    if (e.type === 'marker.added') {
      byId.set(id, {
        id,
        kind: d.kind as MarkerKind,
        category: d.category as MarkerCategory,
        label: String(d.label ?? ''),
        points: d.points as GeoPoint[],
        image: d.image as string | undefined,
        droneId: d.droneId as string | undefined,
        createdBy: { id: e.actorId, name: e.actorName },
        createdAt: e.ts,
        updatedAt: e.ts,
        seq: e.seq,
      });
    } else if (e.type === 'marker.updated') {
      const m = byId.get(id);
      if (!m) continue;
      byId.set(id, {
        ...m,
        label: d.label === undefined ? m.label : String(d.label),
        points: (d.points as GeoPoint[] | undefined) ?? m.points,
        updatedAt: e.ts,
      });
    } else if (e.type === 'marker.removed') {
      byId.delete(id);
    }
  }
  return [...byId.values()];
}

export interface ChatData {
  text: string;
  urgent: boolean;
  /** 'all' or 'direct'. For direct messages `toNames` says who it went to. */
  scope: 'all' | 'direct';
  toNames?: string[];
}
