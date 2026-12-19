import { createServer } from 'node:http';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import cors from 'cors';
import express from 'express';
import type { Command, CommandAck } from '@cockpit/protocol';
import { controlRouter } from './control/router.js';
import { FaultController } from './control/faults.js';
import { SimClient } from './control/sim-client.js';
import { VideoController } from './control/video.js';
import { RetainedStore } from './socket/retained.js';
import { attachSocket } from './socket/server.js';
import { BugFlags } from './incident/flags.js';
import { bugRouter, incidentRouter } from './incident/router.js';
import { IncidentService } from './incident/service.js';
import { attachIncidentSocket } from './incident/socket.js';
import { DroneRelay } from './incident/drones.js';

export interface AppOptions {
  simSharedSecret: string;
  simUrl: string;
  corsOrigin: string[];
  orgId: string;
  videoApiUrl: string;
  videoRtspInternal: string;
  videoWhepPublicUrl: string;
  videoSampleFiles: string[];
  /** Switchable defects, comma separated (BUGS env). */
  bugs?: string;
  /** Where incidents are saved between restarts. Omit for memory only. */
  incidentFile?: string;
}

const publicDir = join(dirname(fileURLToPath(import.meta.url)), '..', 'public');

export function createApp(opts: AppOptions) {
  const app = express();
  const httpServer = createServer(app);
  const retained = new RetainedStore();
  const sim = new SimClient(opts.simUrl);
  const startedAt = Date.now();
  let simConnected = false;
  let faults: FaultController | undefined;
  let relay: DroneRelay | undefined;

  const hub = attachSocket(httpServer, {
    simSharedSecret: opts.simSharedSecret,
    corsOrigin: opts.corsOrigin,
    retained,
    onCommand: async (cmd: Command): Promise<CommandAck> => {
      try {
        return await sim.command(cmd);
      } catch (e) {
        return { ok: false, error: (e as Error).message };
      }
    },
    onSimStatus: (connected) => {
      simConnected = connected;
      relay?.setSimConnected(connected);
    },
    onTelemetry: (topic, payload, receivedAt) => relay?.ingest(topic, payload, receivedAt),
    faults: () => faults,
  });

  const video = new VideoController({
    apiUrl: opts.videoApiUrl,
    rtspInternal: opts.videoRtspInternal,
    whepPublicUrl: opts.videoWhepPublicUrl,
    sampleFiles: opts.videoSampleFiles,
    orgId: opts.orgId,
    publish: hub.publish,
  });

  faults = new FaultController({
    kickClients: hub.kickClients,
    kickSimulator: hub.kickSimulator,
    video,
    droneIds: async () => (await sim.devices()).filter((d) => d.type === 'drone').map((d) => d.id),
  });

  app.use(cors({ origin: opts.corsOrigin.includes('*') ? '*' : opts.corsOrigin }));
  app.use(express.json());
  app.use((req, _res, next) => {
    if (req.method !== 'GET') console.log(`[backend] ${req.method} ${req.path} from ${req.ip} ua=${(req.get('user-agent') ?? '').slice(0, 40)} ref=${req.get('referer') ?? '-'}`);
    next();
  });

  app.get('/api/health', async (_req, res) => {
    res.json({
      status: 'ok',
      simulator: simConnected ? 'connected' : 'disconnected',
      video: (await video.isUp()) ? 'up' : 'down',
      uptime: Math.round((Date.now() - startedAt) / 1000),
    });
  });

  app.get('/api/devices', async (_req, res) => {
    try {
      const devices = await sim.devices();
      res.json({ devices, orgId: opts.orgId });
    } catch (e) {
      res.status(502).json({ error: (e as Error).message });
    }
  });

  // Test hook, like the fault injector: publish one message as if the simulator had sent it
  // (lets a test give a drone a telemetry field nobody planned for, FR-3.3).
  app.post('/api/control/inject', (req, res) => {
    const { topic, payload } = req.body ?? {};
    if (typeof topic !== 'string' || !topic) return void res.status(400).json({ error: 'topic is required' });
    hub.publish({ topic, payload });
    res.json({ ok: true });
  });

  app.use('/api/control', controlRouter(sim, video, faults));

  const bugs = BugFlags.fromEnv(opts.bugs);
  const incidents = new IncidentService({ flags: bugs, filePath: opts.incidentFile });
  relay = new DroneRelay(incidents, bugs, Date.now);
  relay.start();
  attachIncidentSocket(hub.io, incidents, relay, () => faults, bugs);
  app.use('/api/incidents', incidentRouter(incidents));
  app.use('/api/control/bugs', bugRouter(bugs));

  app.get('/dashboard', (_req, res) => res.sendFile(join(publicDir, 'dashboard.html')));
  app.use('/dashboard', express.static(publicDir));
  app.get('/', (_req, res) => res.redirect('/dashboard'));

  return { app, httpServer, io: hub.io, publish: hub.publish, sim, video, retained, faults, incidents, bugs, relay };
}
