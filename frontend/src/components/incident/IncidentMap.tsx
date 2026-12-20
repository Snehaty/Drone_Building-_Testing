import { useEffect, useRef, useState } from 'react';
import * as Cesium from 'cesium';
import 'cesium/Build/Cesium/Widgets/widgets.css';
import { EXPECTED_INTERVAL_MS, freshnessOf, type Freshness } from '@cockpit/protocol';
import { config } from '../../config';
import { droneFreshness, useDroneStore } from '../../incident/drones';
import { useIncidentStore } from '../../incident/store';
import { useDraft } from '../../incident/draft';
import { foldMarkers } from '@cockpit/protocol';
import type { MarkerCategory } from '@cockpit/protocol';
import { applyTerrain, tuneScene, viewerOptions } from '../CesiumMap';
import { TESTIDS } from '../../testids';

/** One thing the map is currently drawing, read back from the map itself (not from app state). */
export interface DrawnObject {
  id: string;
  kind: string;
  label: string;
  lat: number;
  lon: number;
  state?: string;
  /** Marks only: shape, category and every vertex actually drawn. */
  shape?: string;
  category?: string;
  points?: string;
}

export const COLORS: Record<Freshness, string> = {
  live: '#1eae6d',
  delayed: '#fdb022',
  stale: '#f16722',
  disconnected: '#8a8a8a',
  unavailable: '#8a8a8a',
};

export function readBack(viewer: Cesium.Viewer): DrawnObject[] {
  const out: DrawnObject[] = [];
  const t = Cesium.JulianDate.now();
  for (const e of viewer.entities.values) {
    if (!String(e.id).startsWith('obj:')) continue;
    const pos = e.position?.getValue(t);
    if (!pos) continue;
    const c = Cesium.Cartographic.fromCartesian(pos);
    const [, kind] = String(e.id).split(':');
    const shapeObj = e as unknown as { shape?: string; category?: string };
    let pts: Cesium.Cartesian3[] | undefined;
    if (e.polygon) pts = e.polygon.hierarchy?.getValue(t)?.positions;
    else if (e.polyline) pts = e.polyline.positions?.getValue(t);
    const points = pts?.map((p) => { const cc = Cesium.Cartographic.fromCartesian(p); return `${Cesium.Math.toDegrees(cc.latitude).toFixed(6)},${Cesium.Math.toDegrees(cc.longitude).toFixed(6)}`; }).join(';');
    out.push({
      shape: shapeObj.shape,
      category: shapeObj.category,
      points,
      id: String(e.id),
      kind,
      label: String(e.label?.text?.getValue(t) ?? ''),
      lat: Cesium.Math.toDegrees(c.latitude),
      lon: Cesium.Math.toDegrees(c.longitude),
      state: (e as unknown as { freshnessState?: string }).freshnessState,
    });
  }
  return out;
}

const CAT_COLOR: Record<MarkerCategory, string> = {
  note: '#92a7de',
  hazard: '#f16722',
  sighting: '#b07cf0',
  staging: '#1eae6d',
  'no-go': '#f8473a',
  search: '#3fa8e8',
};

export function upsertMarker(viewer: Cesium.Viewer, m: ReturnType<typeof foldMarkers>[number]) {
  const id = `obj:marker:${m.id}`;
  const e = viewer.entities.getOrCreateEntity(id);
  const color = Cesium.Color.fromCssColorString(CAT_COLOR[m.category] ?? '#92a7de');
  const flat = m.points.flatMap((p) => [p.longitude, p.latitude]);
  const cLon = m.points.reduce((a, p) => a + p.longitude, 0) / m.points.length;
  const cLat = m.points.reduce((a, p) => a + p.latitude, 0) / m.points.length;
  e.position = new Cesium.ConstantPositionProperty(Cesium.Cartesian3.fromDegrees(cLon, cLat, 0));
  e.point = m.kind === 'point'
    ? new Cesium.PointGraphics({ pixelSize: 14, color, outlineColor: Cesium.Color.WHITE, outlineWidth: 2, disableDepthTestDistance: Number.POSITIVE_INFINITY })
    : undefined;
  e.polygon = m.kind === 'area'
    ? new Cesium.PolygonGraphics({ hierarchy: new Cesium.PolygonHierarchy(Cesium.Cartesian3.fromDegreesArray(flat)), material: color.withAlpha(0.4), outline: true, outlineColor: color, height: 0 })
    : undefined;
  // A line is drawn as is; an area also gets a thick closed outline so its boundary is unmistakable.
  e.polyline = m.kind === 'line'
    ? new Cesium.PolylineGraphics({ positions: Cesium.Cartesian3.fromDegreesArray(flat), width: 5, material: color, clampToGround: true })
    : m.kind === 'area'
      ? new Cesium.PolylineGraphics({ positions: Cesium.Cartesian3.fromDegreesArray([...flat, flat[0], flat[1]]), width: 4, material: color, clampToGround: true })
      : undefined;
  e.label = new Cesium.LabelGraphics({
    text: m.label,
    font: '12px Inter, sans-serif',
    fillColor: Cesium.Color.WHITE,
    showBackground: true,
    backgroundColor: color.withAlpha(0.85),
    pixelOffset: new Cesium.Cartesian2(0, m.kind === 'point' ? -20 : 0),
    disableDepthTestDistance: Number.POSITIVE_INFINITY,
  });
  Object.assign(e, { shape: m.kind, category: m.category });
}

/** The mark being drawn right now (not part of the shared picture, so not an `obj:` entity). */
function drawDraft(viewer: Cesium.Viewer) {
  const d = useDraft.getState();
  const old = viewer.entities.getById('draft');
  if (old) viewer.entities.remove(old);
  if (d.points.length === 0) return;
  const flat = d.points.flatMap((p) => [p.longitude, p.latitude]);
  const e = viewer.entities.add({ id: 'draft' });
  const c = Cesium.Color.YELLOW;
  for (const p of d.points) {
    viewer.entities.add({ id: `draft:${p.latitude}:${p.longitude}:${Math.random()}`, position: Cesium.Cartesian3.fromDegrees(p.longitude, p.latitude, 0), point: { pixelSize: 9, color: c, disableDepthTestDistance: Number.POSITIVE_INFINITY } });
  }
  if (d.points.length >= 2) e.polyline = new Cesium.PolylineGraphics({ positions: Cesium.Cartesian3.fromDegreesArray(flat), width: 3, material: c, clampToGround: true });
  if (d.kind === 'area' && d.points.length >= 3) e.polygon = new Cesium.PolygonGraphics({ hierarchy: new Cesium.PolygonHierarchy(Cesium.Cartesian3.fromDegreesArray(flat)), material: c.withAlpha(0.2), height: 0 });
}

/** A short line from the drone along its heading, so a crew leader can see which side of the building it is watching. */
export function upsertView(viewer: Cesium.Viewer, id: string, lon: number, lat: number, yawDeg: number) {
  const theta = (yawDeg * Math.PI) / 180;
  const metres = 90;
  const endLat = lat + (metres * Math.cos(theta)) / 111_320;
  const endLon = lon + (metres * Math.sin(theta)) / (111_320 * Math.cos((lat * Math.PI) / 180));
  const e = viewer.entities.getOrCreateEntity(id);
  e.position = new Cesium.ConstantPositionProperty(Cesium.Cartesian3.fromDegrees(lon, lat, 0));
  e.polyline = new Cesium.PolylineGraphics({
    positions: Cesium.Cartesian3.fromDegreesArray([lon, lat, endLon, endLat]),
    width: 3,
    material: Cesium.Color.fromCssColorString('#6d8ad3').withAlpha(0.9),
    clampToGround: true,
  });
  Object.assign(e, { shape: 'view', category: 'view' });
}

export function upsert(viewer: Cesium.Viewer, id: string, lon: number, lat: number, label: string, color: string, state?: string) {
  const e = viewer.entities.getOrCreateEntity(id);
  e.position = new Cesium.ConstantPositionProperty(Cesium.Cartesian3.fromDegrees(lon, lat, 0));
  e.point = new Cesium.PointGraphics({
    pixelSize: id === 'obj:incident' ? 16 : 12,
    color: Cesium.Color.fromCssColorString(color),
    outlineColor: Cesium.Color.WHITE,
    outlineWidth: 2,
    disableDepthTestDistance: Number.POSITIVE_INFINITY,
  });
  e.label = new Cesium.LabelGraphics({
    text: label,
    font: '13px Inter, sans-serif',
    fillColor: Cesium.Color.WHITE,
    showBackground: true,
    backgroundColor: Cesium.Color.fromCssColorString('#1e1e20').withAlpha(0.85),
    pixelOffset: new Cesium.Cartesian2(0, id === 'obj:incident' ? 26 : -22), // incident label sits below so a person standing on the site stays readable
    disableDepthTestDistance: Number.POSITIVE_INFINITY,
  });
  (e as unknown as { freshnessState?: string }).freshnessState = state;
}

export function IncidentMap({ myId }: { myId: string }) {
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
    let flown = false;

    const sync = () => {
      const { incident, participants, clockOffsetMs, link } = useIncidentStore.getState();
      if (!incident) return;
      const now = Date.now() + clockOffsetMs;
      const wanted = new Set<string>(['obj:incident']);
      upsert(viewer, 'obj:incident', incident.location.longitude, incident.location.latitude, `Incident: ${incident.name}`, '#f8473a');
      for (const p of participants) {
        if (p.leftAt !== null || !p.location) continue;
        const id = `obj:participant:${p.id}`;
        wanted.add(id);
        const state = freshnessOf(now - p.location.updatedAt, EXPECTED_INTERVAL_MS.participantLocation, {
          connected: p.connected && link === 'connected' ? undefined : false,
        });
        upsert(viewer, id, p.location.longitude, p.location.latitude, p.id === myId ? `${p.name} (you)` : p.name, COLORS[state], state);
      }
      const hidden = useIncidentStore.getState().hiddenMarkers;
      for (const m of foldMarkers(useIncidentStore.getState().events)) {
        if (hidden.includes(m.id)) continue;
        wanted.add(`obj:marker:${m.id}`);
        upsertMarker(viewer, m);
      }
      for (const e of [...viewer.entities.values]) if (String(e.id).startsWith('draft')) viewer.entities.remove(e);
      drawDraft(viewer);
      const ds = useDroneStore.getState();
      for (const id of ds.order) {
        const d = ds.drones[id];
        const pos = (d.attrs.global_position?.payload as { position?: { latitude: number; longitude: number } } | undefined)?.position;
        if (!pos) continue;
        const key = `obj:drone:${id}`;
        wanted.add(key);
        const f = droneFreshness(d.attrs.global_position.receivedAt, now, { viewerConnected: link === 'connected', sourceConnected: ds.simConnected });
        upsert(viewer, key, pos.longitude, pos.latitude, ds.selectedId === id ? `▶ ${d.name}` : d.name, f.state === 'live' ? '#6d8ad3' : COLORS[f.state], f.state);
        // Which way it is looking: a short line from the drone along its heading (only while its attitude is fresh).
        const yaw = (d.attrs.attitude?.payload as { yaw?: number } | undefined)?.yaw;
        if (typeof yaw === 'number' && f.state === 'live') {
          const vkey = `obj:view:${id}`;
          wanted.add(vkey);
          upsertView(viewer, vkey, pos.longitude, pos.latitude, yaw);
        }
      }
      for (const e of [...viewer.entities.values]) if (String(e.id).startsWith('obj:') && !wanted.has(String(e.id))) viewer.entities.remove(e);
      if (!flown) {
        flown = true;
        viewer.camera.setView({
          destination: Cesium.Cartesian3.fromDegrees(incident.location.longitude, incident.location.latitude, 1200),
          orientation: { heading: 0, pitch: Cesium.Math.toRadians(-90), roll: 0 },
        });
      }
      viewer.scene.requestRender();
      setDrawn(readBack(viewer));
    };

    sync();
    const unsub = useIncidentStore.subscribe(sync);
    const unsubDrones = useDroneStore.subscribe(sync);
    const unsubDraft = useDraft.subscribe(sync);
    const click = new Cesium.ScreenSpaceEventHandler(viewer.scene.canvas);
    click.setInputAction((m: Cesium.ScreenSpaceEventHandler.PositionedEvent) => {
      const picked = viewer.scene.pick(m.position);
      const eid = picked?.id instanceof Cesium.Entity ? String(picked.id.id) : '';
      if (useDraft.getState().picking) {
        const cart = viewer.camera.pickEllipsoid(m.position, viewer.scene.globe.ellipsoid);
        if (cart) {
          const cc = Cesium.Cartographic.fromCartesian(cart);
          useDraft.getState().addPoint({ latitude: Cesium.Math.toDegrees(cc.latitude), longitude: Cesium.Math.toDegrees(cc.longitude) });
        }
        return;
      }
      if (eid.startsWith('obj:drone:')) useDroneStore.getState().select(eid.slice('obj:drone:'.length));
    }, Cesium.ScreenSpaceEventType.LEFT_CLICK);
    const tick = setInterval(sync, 1000); // freshness colours change with time, not only with data
    return () => {
      clearInterval(tick);
      unsub();
      unsubDrones();
      unsubDraft();
      click.destroy();
      viewerRef.current = null;
      viewer.destroy();
    };
  }, [myId]);

  return (
    <>
      <div ref={ref} className="map-container" data-testid={TESTIDS.mapCanvas} />
      {/* What the map is really drawing, read back from the map, so assistive tech and tests can check it. */}
      <ul className="sr-only" data-testid={TESTIDS.mapObjects} aria-label="Objects on the map">
        {drawn.map((o) => (
          <li key={o.id} data-id={o.id} data-kind={o.kind} data-lat={o.lat.toFixed(6)} data-lon={o.lon.toFixed(6)} data-state={o.state} data-shape={o.shape} data-category={o.category} data-points={o.points}>
            {o.label}
          </li>
        ))}
      </ul>
    </>
  );
}
