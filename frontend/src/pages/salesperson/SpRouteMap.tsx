import { useEffect, useMemo, useState, useCallback, useRef } from 'react';
import { useGpsCapture } from '../../hooks/useGpsCapture';
import { useNavigate, useLocation } from 'react-router-dom';
import { MapContainer, TileLayer, Marker, Popup, Polyline, Circle, useMap } from 'react-leaflet';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { useQuery } from '@tanstack/react-query';
import {
  ArrowLeft, Navigation, Phone, CheckCircle, XCircle,
  Clock, MapPin, Loader2, AlertTriangle, ChevronRight,
} from 'lucide-react';
import api from '../../api/client';
import type { Delivery } from '../../types';

// ── Fix Leaflet default icon ─────────────────────────────────────────────────
delete (L.Icon.Default.prototype as any)._getIconUrl;
L.Icon.Default.mergeOptions({
  iconUrl: 'https://unpkg.com/leaflet@1.9.4/dist/images/marker-icon.png',
  iconRetinaUrl: 'https://unpkg.com/leaflet@1.9.4/dist/images/marker-icon-2x.png',
  shadowUrl: 'https://unpkg.com/leaflet@1.9.4/dist/images/marker-shadow.png',
});

// ── Haversine distance (km) between two [lat,lng] points ────────────────────
function distanceKm(a: [number, number], b: [number, number]) {
  const R = 6371;
  const dLat = ((b[0] - a[0]) * Math.PI) / 180;
  const dLng = ((b[1] - a[1]) * Math.PI) / 180;
  const x =
    Math.sin(dLat / 2) ** 2 +
    Math.cos((a[0] * Math.PI) / 180) *
      Math.cos((b[0] * Math.PI) / 180) *
      Math.sin(dLng / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(x), Math.sqrt(1 - x));
}

// ── Decode OSRM polyline (precision 5) ───────────────────────────────────────
function decodePolyline(encoded: string): [number, number][] {
  const pts: [number, number][] = [];
  let idx = 0, lat = 0, lng = 0;
  while (idx < encoded.length) {
    let shift = 0, result = 0, byte: number;
    do { byte = encoded.charCodeAt(idx++) - 63; result |= (byte & 0x1f) << shift; shift += 5; } while (byte >= 0x20);
    lat += result & 1 ? ~(result >> 1) : result >> 1;
    shift = 0; result = 0;
    do { byte = encoded.charCodeAt(idx++) - 63; result |= (byte & 0x1f) << shift; shift += 5; } while (byte >= 0x20);
    lng += result & 1 ? ~(result >> 1) : result >> 1;
    pts.push([lat / 1e5, lng / 1e5]);
  }
  return pts;
}

// ── Fetch OSRM road route ─────────────────────────────────────────────────────
async function fetchOsrmRoute(coords: [number, number][]) {
  if (coords.length < 2) return null;
  const coordStr = coords.map(([lat, lng]) => `${lng},${lat}`).join(';');
  try {
    const res = await fetch(
      `https://router.project-osrm.org/route/v1/driving/${coordStr}?overview=full&geometries=polyline`,
      { signal: AbortSignal.timeout(10_000) },
    );
    if (!res.ok) return null;
    const json = await res.json();
    if (json.code !== 'Ok' || !json.routes?.[0]) return null;
    const r = json.routes[0];
    return {
      path: decodePolyline(r.geometry),
      distanceKm: r.distance / 1000,
      durationMin: r.duration / 60,
    };
  } catch { return null; }
}

// ── "You are here" pulsing dot ────────────────────────────────────────────────
function myLocationIcon() {
  return L.divIcon({
    className: '',
    html: `
      <div style="position:relative;width:22px;height:22px;">
        <div style="position:absolute;inset:0;border-radius:50%;background:#3b82f6;opacity:0.25;animation:pulse 1.8s ease-in-out infinite;"></div>
        <div style="position:absolute;inset:4px;border-radius:50%;background:#2563eb;border:2px solid white;box-shadow:0 2px 6px rgba(0,0,0,.4);"></div>
      </div>
      <style>@keyframes pulse{0%,100%{transform:scale(1);opacity:.25}50%{transform:scale(2.2);opacity:0}}</style>
    `,
    iconSize: [22, 22],
    iconAnchor: [11, 11],
    popupAnchor: [0, -14],
  });
}

// ── Next-stop pulsing marker (larger, glowing) ────────────────────────────────
function nextStopIcon(label: string) {
  return L.divIcon({
    className: '',
    html: `
      <div style="position:relative;width:36px;height:36px;">
        <div style="position:absolute;inset:0;border-radius:50%;background:#f97316;opacity:0.3;animation:ping 1.4s cubic-bezier(0,0,.2,1) infinite;"></div>
        <div style="position:absolute;inset:4px;border-radius:50%;background:#ea580c;border:2.5px solid white;
          display:flex;align-items:center;justify-content:center;color:white;font-size:12px;font-weight:700;
          box-shadow:0 3px 8px rgba(0,0,0,.4);">${label}</div>
      </div>
      <style>@keyframes ping{75%,100%{transform:scale(2);opacity:0}}</style>
    `,
    iconSize: [36, 36],
    iconAnchor: [18, 18],
    popupAnchor: [0, -20],
  });
}

// ── Normal numbered stop marker ───────────────────────────────────────────────
function stopIcon(label: string, status: string, isNext: boolean) {
  if (isNext) return nextStopIcon(label);
  const bg =
    status === 'DELIVERED'           ? '#16a34a' :
    status === 'FAILED'              ? '#dc2626' :
    status === 'PARTIALLY_DELIVERED' ? '#d97706' : '#2563eb';
  return L.divIcon({
    className: '',
    html: `<div style="width:28px;height:28px;border-radius:50%;background:${bg};border:2.5px solid white;
      display:flex;align-items:center;justify-content:center;color:white;font-size:11px;font-weight:700;
      box-shadow:0 2px 6px rgba(0,0,0,.35);">${label}</div>`,
    iconSize: [28, 28],
    iconAnchor: [14, 14],
    popupAnchor: [0, -16],
  });
}

// ── Map controller: pan to position ──────────────────────────────────────────
function PanTo({ pos, zoom }: { pos: [number, number]; zoom?: number }) {
  const map = useMap();
  useEffect(() => { map.setView(pos, zoom ?? map.getZoom()); }, [pos, zoom, map]);
  return null;
}

// ── Fit all positions in view ─────────────────────────────────────────────────
function FitBounds({ positions }: { positions: [number, number][] }) {
  const map = useMap();
  useEffect(() => {
    if (positions.length === 1) map.setView(positions[0], 15);
    else if (positions.length > 1) map.fitBounds(L.latLngBounds(positions), { padding: [48, 48] });
  }, [positions, map]);   // eslint-disable-line react-hooks/exhaustive-deps
  return null;
}

// ── Status badge ──────────────────────────────────────────────────────────────
function StatusBadge({ status }: { status: string }) {
  const cfg: Record<string, { label: string; cls: string }> = {
    PENDING:             { label: 'Pending',    cls: 'bg-blue-100 text-blue-700' },
    IN_TRANSIT:          { label: 'In Transit', cls: 'bg-indigo-100 text-indigo-700' },
    DELIVERED:           { label: 'Delivered',  cls: 'bg-green-100 text-green-700' },
    PARTIALLY_DELIVERED: { label: 'Partial',    cls: 'bg-yellow-100 text-yellow-700' },
    FAILED:              { label: 'Failed',     cls: 'bg-red-100 text-red-700' },
  };
  const { label, cls } = cfg[status] || { label: status, cls: 'bg-gray-100 text-gray-600' };
  return <span className={`text-[10px] font-semibold px-2 py-0.5 rounded-full ${cls}`}>{label}</span>;
}

// ─────────────────────────────────────────────────────────────────────────────
// MAIN COMPONENT
// ─────────────────────────────────────────────────────────────────────────────
export default function SpRouteMap() {
  const navigate = useNavigate();
  const { state } = useLocation() as { state?: { date?: string; salespersonId?: string } | null };

  // Date from the deliveries list (defaults to today)
  const targetDate = state?.date || new Date().toISOString().slice(0, 10);
  const isToday = targetDate === new Date().toISOString().slice(0, 10);
  const dateLabel = isToday
    ? "Today's Route"
    : new Date(targetDate + 'T00:00:00').toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });

  // ── current position via accuracy-guarded hook ───────────────────────────
  const [myPos, setMyPos] = useState<[number, number] | null>(null);
  const didCapture = useRef(false);

  const { state: gpsState, capture: startGpsCapture } = useGpsCapture(
    useCallback((lat, lng) => {
      setMyPos([lat, lng]);
    }, []),
  );

  const geoLoading = gpsState.capturing;
  const geoError   = gpsState.error || null;

  const [panToMe, setPanToMe] = useState(false);

  // Kick off GPS capture once on mount
  useEffect(() => {
    if (!didCapture.current) {
      didCapture.current = true;
      startGpsCapture();
    }
  }, [startGpsCapture]);

  // ── OSRM route state ──────────────────────────────────────────────────────
  const [roadPath, setRoadPath]     = useState<[number, number][] | null>(null);
  const [roadMeta, setRoadMeta]     = useState<{ distanceKm: number; durationMin: number } | null>(null);
  const [osrmLoading, setOsrmLoading] = useState(false);
  const [osrmError, setOsrmError]   = useState(false);

  // ── fetch deliveries for the selected date ───────────────────────────────
  const { data: deliveries, isLoading: delLoading } = useQuery<Delivery[]>({
    queryKey: ['sp-deliveries-map', targetDate, state?.salespersonId],
    queryFn: async () => {
      const params = new URLSearchParams({ date: targetDate });
      if (state?.salespersonId) params.set('salespersonId', state.salespersonId);
      return (await api.get(`/deliveries/today?${params.toString()}`)).data;
    },
  });

  // ── GPS: get current position once ───────────────────────────────────────
  // (handled by useGpsCapture hook above — block removed)

  // ── Pending stops sorted by distance from current position ───────────────
  const allGps = useMemo(
    () => (deliveries || []).filter(d => d.order?.outlet?.gpsLat != null && d.order?.outlet?.gpsLng != null),
    [deliveries],
  );

  const pendingRaw = useMemo(
    () => allGps.filter(d => d.status === 'PENDING' || d.status === 'IN_TRANSIT'),
    [allGps],
  );

  // Sort pending by distance from myPos (nearest first); fall back to original order
  const pendingSorted = useMemo(() => {
    if (!myPos || pendingRaw.length === 0) return pendingRaw;
    return [...pendingRaw].sort((a, b) => {
      const da = distanceKm(myPos, [a.order!.outlet!.gpsLat!, a.order!.outlet!.gpsLng!]);
      const db = distanceKm(myPos, [b.order!.outlet!.gpsLat!, b.order!.outlet!.gpsLng!]);
      return da - db;
    });
  }, [myPos, pendingRaw]);

  const completedStops = useMemo(
    () => allGps.filter(d => !['PENDING', 'IN_TRANSIT'].includes(d.status)),
    [allGps],
  );

  // Next stop = first of sorted pending
  const nextStop = pendingSorted[0] ?? null;

  // ── Build OSRM route: myPos → sorted pending stops ────────────────────────
  useEffect(() => {
    if (!myPos || pendingSorted.length === 0) return;
    let cancelled = false;

    const coords: [number, number][] = [
      myPos,
      ...pendingSorted.map(d => [d.order!.outlet!.gpsLat!, d.order!.outlet!.gpsLng!] as [number, number]),
    ];

    setOsrmLoading(true);
    setOsrmError(false);
    setRoadPath(null);
    setRoadMeta(null);

    fetchOsrmRoute(coords).then(result => {
      if (cancelled) return;
      if (result) { setRoadPath(result.path); setRoadMeta(result); }
      else setOsrmError(true);
    }).finally(() => { if (!cancelled) setOsrmLoading(false); });

    return () => { cancelled = true; };
  }, [myPos, pendingSorted.length, /* re-run when stops count changes */ JSON.stringify(pendingSorted.map(d => d.id))]); // eslint-disable-line react-hooks/exhaustive-deps

  // ── Google Maps multi-stop URL from current position ─────────────────────
  const googleMapsUrl = useMemo(() => {
    if (pendingSorted.length === 0) return null;
    const waypoints = pendingSorted.map(d => `${d.order!.outlet!.gpsLat},${d.order!.outlet!.gpsLng}`);
    const origin    = myPos ? `${myPos[0]},${myPos[1]}` : '';
    const dest      = waypoints[waypoints.length - 1];
    const middle    = waypoints.slice(0, -1).join('|');
    const base = `https://www.google.com/maps/dir/?api=1&destination=${dest}`;
    return origin
      ? `${base}&origin=${origin}${middle ? `&waypoints=${middle}` : ''}`
      : `${base}${middle ? `&waypoints=${middle}` : ''}`;
  }, [myPos, pendingSorted]);

  // ── All positions for FitBounds ───────────────────────────────────────────
  const allPositions: [number, number][] = useMemo(() => [
    ...(myPos ? [myPos] : []),
    ...allGps.map(d => [d.order!.outlet!.gpsLat!, d.order!.outlet!.gpsLng!] as [number, number]),
  ], [myPos, allGps]);

  // ── Recenter on me ────────────────────────────────────────────────────────
  const handlePanToMe = useCallback(() => { if (myPos) setPanToMe(p => !p); }, [myPos]);

  const defaultCenter: [number, number] = [9.0222, 38.7468];
  const isLoading = delLoading || geoLoading;

  // ─────────────────────────────────────────────────────────────────────────
  return (
    <div className="flex flex-col bg-gray-50 overflow-hidden" style={{ height: '100%' }}>

      {/* ── Header ────────────────────────────────────────────────────────── */}
      <div className="bg-white border-b border-gray-200 px-4 py-3 flex items-center gap-3 shrink-0 z-10">
        <button onClick={() => navigate('/sp/deliveries')} className="p-1.5 hover:bg-gray-100 rounded-lg transition-colors" aria-label="Back">
          <ArrowLeft size={18} />
        </button>
        <div className="flex-1 min-w-0">
          <h1 className="font-semibold text-gray-900 leading-tight">{dateLabel}</h1>
          <div className="flex items-center gap-2 mt-0.5 flex-wrap">
            <span className="text-xs text-gray-500">
              {pendingSorted.length} pending · {completedStops.length} done
            </span>
            {osrmLoading && (
              <span className="flex items-center gap-1 text-xs text-blue-500">
                <Loader2 size={10} className="animate-spin" /> Loading road…
              </span>
            )}
            {!osrmLoading && roadMeta && (
              <span className="text-xs text-green-600 font-medium">
                {roadMeta.distanceKm.toFixed(1)} km · ~{Math.round(roadMeta.durationMin)} min
              </span>
            )}
            {osrmError && (
              <span className="flex items-center gap-1 text-xs text-amber-500">
                <AlertTriangle size={10} /> Straight-line fallback
              </span>
            )}
          </div>
        </div>

        {/* Recenter on me */}
        <button
          onClick={handlePanToMe}
          disabled={!myPos}
          className="p-2 hover:bg-gray-100 rounded-lg transition-colors disabled:opacity-40"
          title="Center on my location"
        >
          <MapPin size={17} className={myPos ? 'text-blue-600' : 'text-gray-400'} />
        </button>

        {/* Open in Google Maps */}
        {googleMapsUrl && (
          <a
            href={googleMapsUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="btn btn-sm btn-primary flex items-center gap-1.5 shrink-0"
          >
            <Navigation size={13} />
            <span className="hidden sm:inline">Navigate</span>
          </a>
        )}
      </div>

      {/* ── GPS permission warning ────────────────────────────────────────── */}
      {geoError && (
        <div className="bg-amber-50 border-b border-amber-200 px-4 py-2 flex items-center gap-2 text-xs text-amber-700 shrink-0">
          <AlertTriangle size={13} className="shrink-0" />
          {geoError}
        </div>
      )}

      {/* ── GPS accuracy warning (low accuracy but still loaded) ─────────── */}
      {!geoError && gpsState.warning && (
        <div className="bg-amber-50 border-b border-amber-200 px-4 py-2 flex items-center gap-2 text-xs text-amber-700 shrink-0">
          <AlertTriangle size={13} className="shrink-0" />
          {gpsState.warning}
        </div>
      )}

      {/* ── GPS acquiring banner ──────────────────────────────────────────── */}
      {geoLoading && (
        <div className="bg-blue-50 border-b border-blue-200 px-4 py-2 flex items-center gap-2 text-xs text-blue-600 shrink-0">
          <Loader2 size={13} className="animate-spin shrink-0" />
          Acquiring GPS fix… move outdoors for best accuracy.
        </div>
      )}

      {/* ── Map ───────────────────────────────────────────────────────────── */}
      <div className="flex-1 relative min-h-0">
        {isLoading ? (
          <div className="flex flex-col items-center justify-center h-full gap-3">
            <div className="animate-spin rounded-full h-10 w-10 border-b-2 border-primary-600" />
            <p className="text-xs text-gray-400">{geoLoading ? 'Getting your location…' : 'Loading deliveries…'}</p>
          </div>
        ) : allGps.length === 0 ? (
          <div className="flex flex-col items-center justify-center h-full gap-3 text-gray-400 px-6">
            <MapPin size={44} className="opacity-35" />
            <p className="text-sm font-medium">No stops with GPS coordinates</p>
            <button onClick={() => navigate('/sp/deliveries')} className="btn btn-sm btn-secondary mt-2">Back to List</button>
          </div>
        ) : (
          <MapContainer
            center={myPos ?? allPositions[0] ?? defaultCenter}
            zoom={14}
            style={{ height: '100%', width: '100%' }}
          >
            <TileLayer
              attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
              url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
            />

            {/* Fit all on first load */}
            {allPositions.length > 0 && !panToMe && <FitBounds positions={allPositions} />}

            {/* Re-center when user taps the location button */}
            {panToMe && myPos && <PanTo pos={myPos} zoom={16} />}

            {/* ── My location dot ── */}
            {myPos && (
              <>
                {/* Accuracy circle */}
                <Circle
                  center={myPos}
                  radius={60}
                  pathOptions={{ color: '#3b82f6', fillColor: '#3b82f6', fillOpacity: 0.1, weight: 1 }}
                />
                <Marker position={myPos} icon={myLocationIcon()}>
                  <Popup>
                    <div className="text-xs font-semibold text-blue-700">📍 You are here</div>
                  </Popup>
                </Marker>
              </>
            )}

            {/* ── OSRM road route (me → sorted pending stops) ── */}
            {roadPath && roadPath.length > 1 && (
              <>
                {/* White outline for contrast */}
                <Polyline positions={roadPath} pathOptions={{ color: '#ffffff', weight: 9, opacity: 0.55 }} />
                {/* Bold blue */}
                <Polyline positions={roadPath} pathOptions={{ color: '#2563eb', weight: 5, opacity: 1 }} />
              </>
            )}

            {/* ── Fallback straight lines (when no OSRM) ── */}
            {!roadPath && !osrmLoading && myPos && pendingSorted.length > 0 && (
              <Polyline
                positions={[myPos, ...pendingSorted.map(d => [d.order!.outlet!.gpsLat!, d.order!.outlet!.gpsLng!] as [number,number])]}
                pathOptions={{ color: '#2563eb', weight: 3, dashArray: '8 5', opacity: 0.65 }}
              />
            )}

            {/* ── Completed stops (gray dashed) ── */}
            {completedStops.length > 1 && (
              <Polyline
                positions={completedStops.map(d => [d.order!.outlet!.gpsLat!, d.order!.outlet!.gpsLng!] as [number,number])}
                pathOptions={{ color: '#9ca3af', weight: 2, dashArray: '5 5', opacity: 0.5 }}
              />
            )}

            {/* ── Stop markers ── */}
            {/* Completed first (bottom layer) */}
            {completedStops.map((delivery, idx) => {
              const outlet = delivery.order?.outlet;
              if (!outlet?.gpsLat || !outlet?.gpsLng) return null;
              return (
                <Marker key={delivery.id} position={[outlet.gpsLat, outlet.gpsLng]} icon={stopIcon(String(idx + 1), delivery.status, false)}>
                  <Popup minWidth={200} maxWidth={260}>
                    <StopPopup delivery={delivery} label={String(idx + 1)} isNext={false} />
                  </Popup>
                </Marker>
              );
            })}

            {/* Pending stops (on top) */}
            {pendingSorted.map((delivery, idx) => {
              const outlet = delivery.order?.outlet;
              if (!outlet?.gpsLat || !outlet?.gpsLng) return null;
              const isNext = idx === 0;
              const label = String(completedStops.length + idx + 1);
              return (
                <Marker key={delivery.id} position={[outlet.gpsLat, outlet.gpsLng]} icon={stopIcon(label, delivery.status, isNext)}>
                  <Popup minWidth={200} maxWidth={260}>
                    <StopPopup delivery={delivery} label={label} isNext={isNext} />
                  </Popup>
                </Marker>
              );
            })}
          </MapContainer>
        )}
      </div>

      {/* ── Next Stop Banner ──────────────────────────────────────────────── */}
      {nextStop && !isLoading && (
        <div className="bg-white border-t-2 border-orange-400 px-4 py-3 shrink-0">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-full bg-orange-500 flex items-center justify-center shrink-0">
              <Navigation size={16} className="text-white" />
            </div>
            <div className="flex-1 min-w-0">
              <div className="text-[10px] font-semibold text-orange-500 uppercase tracking-wide">Next Stop</div>
              <div className="font-semibold text-gray-900 text-sm truncate">{nextStop.order?.outlet?.name}</div>
              <div className="text-xs text-gray-500 truncate">
                {nextStop.order?.outlet?.address}
                {myPos && (
                  <span className="ml-1 text-blue-600 font-medium">
                    · {distanceKm(myPos, [nextStop.order!.outlet!.gpsLat!, nextStop.order!.outlet!.gpsLng!]).toFixed(1)} km away
                  </span>
                )}
              </div>
            </div>
            <a
              href={`https://www.google.com/maps/dir/?api=1${myPos ? `&origin=${myPos[0]},${myPos[1]}` : ''}&destination=${nextStop.order!.outlet!.gpsLat},${nextStop.order!.outlet!.gpsLng}&travelmode=driving`}
              target="_blank"
              rel="noopener noreferrer"
              className="btn btn-sm btn-primary flex items-center gap-1 shrink-0"
            >
              Go <ChevronRight size={13} />
            </a>
          </div>
          {pendingSorted.length > 1 && (
            <div className="mt-2 flex gap-1 overflow-x-auto pb-0.5">
              {pendingSorted.slice(1, 6).map((d, i) => (
                <span key={d.id} className="text-[10px] bg-blue-50 text-blue-700 rounded-full px-2 py-0.5 whitespace-nowrap shrink-0">
                  {i + 2}. {d.order?.outlet?.name}
                  {myPos && ` (${distanceKm(myPos, [d.order!.outlet!.gpsLat!, d.order!.outlet!.gpsLng!]).toFixed(1)} km)`}
                </span>
              ))}
              {pendingSorted.length > 6 && (
                <span className="text-[10px] text-gray-400 px-1 py-0.5 shrink-0">+{pendingSorted.length - 6} more</span>
              )}
            </div>
          )}
        </div>
      )}

      {/* ── Legend ────────────────────────────────────────────────────────── */}
      {!isLoading && allGps.length > 0 && (
        <div className="bg-white border-t border-gray-100 px-4 py-2 flex items-center gap-3 text-xs text-gray-500 flex-wrap shrink-0">
          <span className="flex items-center gap-1">
            <span className="w-3 h-3 rounded-full bg-blue-600 inline-block" /> Pending
          </span>
          <span className="flex items-center gap-1">
            <span className="w-3 h-3 rounded-full bg-green-600 inline-block" /> Delivered
          </span>
          <span className="flex items-center gap-1">
            <span className="w-3 h-3 rounded-full bg-red-600 inline-block" /> Failed
          </span>
          <span className="flex items-center gap-1">
            <span className="w-3 h-3 rounded-full bg-amber-500 inline-block" /> Partial
          </span>
          <span className="flex items-center gap-1 ml-auto">
            <span className="w-3 h-3 rounded-full bg-orange-500 inline-block" /> Next
          </span>
          <span className="flex items-center gap-1">
            <span className="w-5 h-0.5 bg-blue-600 inline-block" /> Route
          </span>
        </div>
      )}
    </div>
  );
}

// ── Stop popup sub-component ──────────────────────────────────────────────────
function StopPopup({ delivery, label, isNext }: { delivery: Delivery; label: string; isNext: boolean }) {
  const outlet = delivery.order?.outlet;
  const order  = delivery.order;
  if (!outlet) return null;

  return (
    <div className="text-sm space-y-1">
      {isNext && (
        <div className="text-[10px] font-bold text-orange-500 uppercase tracking-wide mb-0.5">▶ Next Stop</div>
      )}
      <div className="flex items-start justify-between gap-2">
        <div>
          <div className="font-semibold text-gray-900 leading-tight">{label}. {outlet.name}</div>
          <div className="text-xs text-gray-400">{outlet.outletCode}</div>
        </div>
        <StatusBadge status={delivery.status} />
      </div>

      {(outlet.address || (outlet as any).location) && (
        <div className="text-xs text-gray-500">📍 {outlet.address || (outlet as any).location}</div>
      )}

      {order && (
        <div className="text-xs text-gray-600">
          <span className="font-medium">{order.orderNumber}</span>
          {' · '}{order.totalBoxes} boxes · ETB {order.totalValue?.toFixed(0)}
        </div>
      )}

      {order?.items && order.items.length > 0 && (
        <div className="flex flex-wrap gap-1">
          {order.items.map((item: any) => (
            <span key={item.id} className="text-[10px] bg-gray-100 rounded px-1.5 py-0.5 text-gray-600">
              {item.product?.flavor || item.product?.name}: {item.qtyBoxes}
            </span>
          ))}
        </div>
      )}

      {delivery.status === 'FAILED' && delivery.failureReason && (
        <div className="text-xs text-red-600 bg-red-50 rounded px-2 py-1">
          {delivery.failureReason.replace(/_/g, ' ')}
        </div>
      )}

      <div className="flex gap-2 pt-1 flex-wrap">
        {outlet.phone && (
          <a href={`tel:${outlet.phone}`} className="flex items-center gap-1 text-xs text-blue-600 hover:underline">
            <Phone size={11} /> {outlet.phone}
          </a>
        )}
        <a
          href={`https://www.google.com/maps/dir/?api=1&destination=${outlet.gpsLat},${outlet.gpsLng}&travelmode=driving`}
          target="_blank"
          rel="noopener noreferrer"
          className="flex items-center gap-1 text-xs text-blue-600 hover:underline ml-auto"
        >
          <Navigation size={11} /> Go here
        </a>
      </div>
    </div>
  );
}
