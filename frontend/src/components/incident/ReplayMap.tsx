import { useEffect, useRef, useState } from 'react';
import * as Cesium from 'cesium';
import 'cesium/Build/Cesium/Widgets/widgets.css';
import type { GeoPoint, IncidentEvent } from '@cockpit/protocol';
import { config } from '../../config';
import type { ReplayState } from '../../incident/replay';
import { applyTerrain, tuneScene, viewerOptions } from '../CesiumMap';
import { readBack, upsert, upsertMarker, type DrawnObject } from './IncidentMap';
import { TESTIDS } from '../../testids';

/** The map as it was at one moment of the record. Same drawing code as the live map, fed from the replay. */
export function ReplayMap({ state, site, events }: { state: ReplayState; site: GeoPoint; events: IncidentEvent[] }) {
  const ref = useRef<HTMLDivElement>(null);
  const viewerRef = useRef<Cesium.Viewer | null>(null);
  const [drawn, setDrawn] = useState<DrawnObject[]>([]);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const viewer = new Cesium.Viewer(el, viewerOptions());
    viewerRef.current = viewer;
    tuneScene(viewer);
    void applyTerrain(viewer, config.mapTerrain);
    viewer.camera.setView({ destination: Cesium.Cartesian3.fromDegrees(site.longitude, site.latitude, 1200), orientation: { heading: 0, pitch: Cesium.Math.toRadians(-90), roll: 0 } });
    return () => { viewerRef.current = null; viewer.destroy(); };
  }, [site.latitude, site.longitude]);

  useEffect(() => {
    const viewer = viewerRef.current;
    if (!viewer || viewer.isDestroyed()) return;
    const wanted = new Set<string>(['obj:incident']);
    upsert(viewer, 'obj:incident', site.longitude, site.latitude, 'Incident site', '#f8473a');
    for (const p of state.participants) {
      if (p.leftAt !== null || !p.location) continue;
      const id = `obj:participant:${p.id}`;
      wanted.add(id);
      upsert(viewer, id, p.location.longitude, p.location.latitude, p.name, p.connected ? '#1eae6d' : '#8a8a8a', p.connected ? 'connected' : 'disconnected');
    }
    for (const d of state.drones) {
      const id = `obj:drone:${d.id}`;
      wanted.add(id);
      upsert(viewer, id, d.longitude, d.latitude, d.id, '#6d8ad3', d.link);
    }
    for (const m of state.markers) { wanted.add(`obj:marker:${m.id}`); upsertMarker(viewer, m); }
    for (const e of [...viewer.entities.values]) if (String(e.id).startsWith('obj:') && !wanted.has(String(e.id))) viewer.entities.remove(e);
    // Trails: where each drone and person had been up to this moment.
    for (const e of [...viewer.entities.values]) if (String(e.id).startsWith('trail:')) viewer.entities.remove(e);
    const trails = new Map<string, number[]>();
    for (const ev of events) {
      if (ev.seq > state.seq) break;
      const key = ev.type === 'drone.position' ? `d:${ev.data.deviceId}` : ev.type === 'participant.location' ? `p:${ev.actorId}` : null;
      if (!key) continue;
      const arr = trails.get(key) ?? [];
      arr.push(Number(ev.data.longitude), Number(ev.data.latitude));
      trails.set(key, arr);
    }
    for (const [key, flat] of trails) {
      if (flat.length < 4) continue;
      viewer.entities.add({ id: `trail:${key}`, polyline: { positions: Cesium.Cartesian3.fromDegreesArray(flat), width: 2, clampToGround: true, material: Cesium.Color.WHITE.withAlpha(0.45) } });
    }
    viewer.scene.requestRender();
    setDrawn(readBack(viewer));
  }, [state, site, events]);

  return (
    <>
      <div ref={ref} className="map-container" data-testid={TESTIDS.mapCanvas} />
      <ul className="sr-only" data-testid={TESTIDS.mapObjects} data-replay-seq={state.seq}>
        {drawn.map((o) => (
          <li key={o.id} data-id={o.id} data-kind={o.kind} data-lat={o.lat.toFixed(6)} data-lon={o.lon.toFixed(6)} data-state={o.state} data-shape={o.shape} data-category={o.category} data-points={o.points}>{o.label}</li>
        ))}
      </ul>
    </>
  );
}
