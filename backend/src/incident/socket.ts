import type { Server } from 'socket.io';
import { INCIDENT_CLIENT_EVENTS, INCIDENT_NAMESPACE, INCIDENT_SERVER_EVENTS } from '@cockpit/protocol';
import type { IncidentEvent } from '@cockpit/protocol';
import type { FaultController } from '../control/faults.js';
import type { DroneRelay } from './drones.js';
import type { BugFlags } from './flags.js';
import { IncidentError, type IncidentService } from './service.js';

interface CommandMsg {
  type: string;
  clientMsgId?: string;
  data?: Record<string, unknown>;
}
type Ack = (r: { ok: boolean; error?: string; event?: IncidentEvent }) => void;

/**
 * Per-incident realtime channel. A socket must present the incident id and its secret participant key;
 * it joins exactly one incident room and can never see another incident or the org topics.
 */
export function attachIncidentSocket(io: Server, svc: IncidentService, relay: DroneRelay, faults: () => FaultController | undefined = () => undefined, flags?: BugFlags) {
  const ns = io.of(INCIDENT_NAMESPACE);

  ns.use((socket, next) => {
    if (faults()?.socketRefused()) return next(new Error('unavailable')); // fault injection: handshakes refused
    const { incidentId, participantKey } = socket.handshake.auth ?? {};
    if (typeof incidentId !== 'string') return next(new Error('unauthorized'));
    const me = svc.authenticate(incidentId, participantKey);
    if (!me) return next(new Error('unauthorized'));
    if (!svc.isActive(incidentId)) return next(new Error('incident ended'));
    socket.data.incidentId = incidentId;
    socket.data.participantId = me.id;
    next();
  });

  ns.on('connection', (socket) => {
    const incidentId = socket.data.incidentId as string;
    const participantId = socket.data.participantId as string;
    const lastSeq = Number(socket.handshake.auth?.lastSeq ?? 0) || 0;

    // Order matters and there is no await between these lines, so no event can slip in between:
    // record presence, send the snapshot (which already contains it), and only then join the live room.
    // Injected defect (reconnect-storm): join the live room first, so the "connected" event reaches this
    // client before its snapshot, looks like a gap, and sets off a resync loop.
    if (flags?.has('reconnect-storm')) { socket.join(incidentId); socket.join(`${incidentId}:${participantId}`); }
    svc.connectionOpened(incidentId, participantId);
    socket.emit(INCIDENT_SERVER_EVENTS.SNAPSHOT, svc.snapshot(incidentId, participantId, lastSeq));
    socket.emit(INCIDENT_SERVER_EVENTS.DRONES, relay.feed());
    socket.join(incidentId);
    socket.join(`${incidentId}:${participantId}`);

    socket.on(INCIDENT_CLIENT_EVENTS.COMMAND, (cmd: CommandMsg, ack?: Ack) => {
      const reply: Ack = (r) => ack?.(r);
      try {
        if (!cmd || typeof cmd.type !== 'string') throw new IncidentError(400, 'invalid command');
        switch (cmd.type) {
          case 'leave':
            svc.leave(incidentId, participantId);
            reply({ ok: true });
            break;
          case 'location':
            reply({ ok: true, event: svc.setLocation(incidentId, participantId, cmd.data, cmd.clientMsgId) });
            break;
          case 'marker.add':
            reply({ ok: true, event: svc.addMarker(incidentId, participantId, cmd.data ?? {}, cmd.clientMsgId) });
            break;
          case 'marker.update':
            reply({ ok: true, event: svc.updateMarker(incidentId, participantId, cmd.data ?? {}, cmd.clientMsgId) });
            break;
          case 'marker.remove':
            reply({ ok: true, event: svc.removeMarker(incidentId, participantId, cmd.data?.markerId, cmd.clientMsgId) });
            break;
          case 'incident.move':
            reply({ ok: true, event: svc.moveIncident(incidentId, participantId, cmd.data, cmd.clientMsgId) });
            break;
          case 'chat':
            reply({ ok: true, event: svc.chat(incidentId, participantId, cmd.data ?? {}, cmd.clientMsgId) });
            break;
          case 'drone.request':
            reply({ ok: true, event: svc.droneRequest(incidentId, participantId, cmd.data ?? {}, cmd.clientMsgId) });
            break;
          case 'receipt':
            svc.receipt(incidentId, participantId, cmd.data?.seq);
            reply({ ok: true });
            break;
          case 'end':
            svc.end(incidentId, participantId);
            reply({ ok: true });
            break;
          default:
            throw new IncidentError(400, `unknown command ${cmd.type}`);
        }
      } catch (e) {
        reply({ ok: false, error: e instanceof IncidentError ? e.message : 'internal error' });
      }
    });

    socket.on('disconnect', () => svc.connectionClosed(incidentId, participantId));
  });

  svc.on('receipt', (incidentId: string, r: { seq: number; by: string; senderId: string | null }) => {
    if (r.senderId) ns.to(`${incidentId}:${r.senderId}`).emit(INCIDENT_SERVER_EVENTS.RECEIPT, { seq: r.seq, by: r.by });
  });

  const fanout = (incidentId: string, ev: IncidentEvent) => {
    if (!ev.to) {
      ns.to(incidentId).emit(INCIDENT_SERVER_EVENTS.EVENT, ev);
      return;
    }
    const rooms = new Set([...(ev.to ?? []), ...(ev.actorId ? [ev.actorId] : [])]);
    for (const pid of rooms) ns.to(`${incidentId}:${pid}`).emit(INCIDENT_SERVER_EVENTS.EVENT, ev);
  };
  svc.on('event', (incidentId: string, ev: IncidentEvent) => {
    // Injected defect: everything is delivered, in order, but 5 s late.
    if (flags?.has('slow-fanout') && ev.actorId) setTimeout(() => fanout(incidentId, ev), 5000);
    else fanout(incidentId, ev);
  });

  // Drone data goes to every participant of every live incident (one shared simulator).
  relay.on('batch', (b) => ns.emit(INCIDENT_SERVER_EVENTS.TELEMETRY, b));
  relay.on('feed', (f) => ns.emit(INCIDENT_SERVER_EVENTS.DRONES, f));

  svc.on('closed', async (incidentId: string) => {
    ns.to(incidentId).emit(INCIDENT_SERVER_EVENTS.CLOSED, { incidentId });
    // Give the final event a moment to flush, then cut live access.
    setTimeout(async () => {
      for (const s of await ns.in(incidentId).fetchSockets()) s.disconnect(true);
    }, 150);
  });
}
