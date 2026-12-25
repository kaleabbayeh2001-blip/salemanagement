import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { MapContainer, TileLayer, Marker, Popup, Polyline, useMap } from 'react-leaflet';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { X, MapPin, Route, AlertTriangle, Loader2 } from 'lucide-react';
import { useQuery } from '@tanstack/react-query';
import api from '../../api/client';

// Fix default Leaflet icon paths broken by bundlers
delete (L.Icon.Default.prototype as any)._getIconUrl;
L.Icon.Default.mergeOptions({
  iconUrl: 'https://unpkg.com/leaflet@1.9.4/dist/images/marker-icon.png',
  iconRetinaUrl: 'https://unpkg.com/leaflet@1.9.4/dist/images/marker-icon-2x.png',
  shadowUrl: 'https://unpkg.com/leaflet@1.9.4/dist/images/marker-shadow.png',
});

// ── Numbered stop marker ──────────────────────────────────────────────────────
function stopIcon(index: number, cls: string) {
  const bg =
    cls === 'A' ? '#16a34a' :
    cls === 'B' ? '#2563eb' :
                  '#6b7280';
  return L.divIcon({
    className: '',
    html: `
      <div style="
        width: 28px; height: 28px; border-radius: 50%;
        background: ${bg}; border: 2.5px solid white;
        display: flex; align-items: center; justify-content: center;
        color: white; font-size: 11px; font-weight: 700;
        box-shadow: 0 2px 6px rgba(0,0,0,.4);
      ">${index}</div>
    `,
    iconSize: [28, 28],
    iconAnchor: [14, 14],
    popupAnchor: [0, -16],
  });
}

// ── Auto-fit map bounds ───────────────────────────────────────────────────────
function FitBounds({ positions }: { positions: [number, number][] }) {
  const map = useMap();
  useEffect(() => {
    if (positions.length === 1) {
      map.setView(positions[0], 15);
    } else if (positions.length > 1) {
      map.fitBounds(L.latLngBounds(positions), { padding: [48, 48] });
    }
  }, [positions, map]);
  return null;
}

// ── Decode OSRM polyline (encoded geometry) ───────────────────────────────────
// OSRM returns geometry as a Google-encoded polyline string (precision 5)
function decodePolyline(encoded: string): [number, number][] {
  const points: [number, number][] = [];
  let index = 0;
  let lat = 0;
  let lng = 0;

  while (index < encoded.length) {
    let shift = 0;
    let result = 0;
    let byte: number;
    do {
      byte = encoded.charCodeAt(index++) - 63;
      result |= (byte & 0x1f) << shift;
      shift += 5;
    } while (byte >= 0x20);
    const dLat = result & 1 ? ~(result >> 1) : result >> 1;
    lat += dLat;

    shift = 0;
    result = 0;
    do {
      byte = encoded.charCodeAt(index++) - 63;
      result |= (byte & 0x1f) << shift;
      shift += 5;
    } while (byte >= 0x20);
    const dLng = result & 1 ? ~(result >> 1) : result >> 1;
    lng += dLng;

    points.push([lat / 1e5, lng / 1e5]);
  }
  return points;
}

// ── Fetch road route from OSRM ────────────────────────────────────────────────
async function fetchOsrmRoute(
  coords: [number, number][],  // [lat, lng] pairs
): Promise<{ path: [number, number][]; distanceKm: number; durationMin: number } | null> {
  if (coords.length < 2) return null;

  // OSRM expects lng,lat order
  const coordStr = coords.map(([lat, lng]) => `${lng},${lat}`).join(';');
  const url =
    `https://router.project-osrm.org/route/v1/driving/${coordStr}` +
    `?overview=full&geometries=polyline&steps=false`;

  const res = await fetch(url, { signal: AbortSignal.timeout(10_000) });
  if (!res.ok) return null;

  const json = await res.json();
  if (json.code !== 'Ok' || !json.routes?.[0]) return null;

  const r = json.routes[0];
  return {
    path: decodePolyline(r.geometry),
    distanceKm: r.distance / 1000,
    durationMin: r.duration / 60,
  };
}

// ── Props ─────────────────────────────────────────────────────────────────────
interface RouteMapModalProps {
  routeId: string;
  routeName: string;
  onClose: () => void;
}

// ── Main component ────────────────────────────────────────────────────────────
export default function RouteMapModal({ routeId, routeName, onClose }: RouteMapModalProps) {
  const [roadPath, setRoadPath] = useState<[number, number][] | null>(null);
  const [roadMeta, setRoadMeta] = useState<{ distanceKm: number; durationMin: number } | null>(null);
  const [osrmLoading, setOsrmLoading] = useState(false);
  const [osrmError, setOsrmError] = useState(false);

  // ── Fetch outlets for this route ──────────────────────────────────────────
  const { data: route, isLoading } = useQuery<any>({
    queryKey: ['tracking-route', routeId],
    queryFn: async () => (await api.get(`/tracking/routes/${routeId}`)).data,
  });

  const outlets: any[] = route?.outlets || [];
  const gpsOutlets = outlets.filter(o => o.gpsLat != null && o.gpsLng != null);
  const positions: [number, number][] = gpsOutlets.map(o => [o.gpsLat, o.gpsLng]);

  // ── Fetch OSRM road geometry once we have GPS outlets ────────────────────
  useEffect(() => {
    if (positions.length < 2) return;
    let cancelled = false;

    setOsrmLoading(true);
    setOsrmError(false);
    setRoadPath(null);

    fetchOsrmRoute(positions)
      .then(result => {
        if (cancelled) return;
        if (result) {
          setRoadPath(result.path);
          setRoadMeta({ distanceKm: result.distanceKm, durationMin: result.durationMin });
        } else {
          setOsrmError(true);
        }
      })
      .catch(() => { if (!cancelled) setOsrmError(true); })
      .finally(() => { if (!cancelled) setOsrmLoading(false); });

    return () => { cancelled = true; };
  }, [positions.length, routeId]); // eslint-disable-line react-hooks/exhaustive-deps

  // ── Close on Escape ───────────────────────────────────────────────────────
  useEffect(() => {
    const handler = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [onClose]);

  return createPortal(
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
      <div className="bg-white rounded-xl shadow-2xl w-full max-w-4xl max-h-[90vh] flex flex-col">

        {/* ── Header ──────────────────────────────────────────────────────── */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-gray-200">
          <div>
            <h2 className="font-semibold text-lg">{routeName}</h2>
            <div className="flex items-center gap-3 mt-0.5 flex-wrap">
              <p className="text-xs text-gray-500">
                {gpsOutlets.length} of {outlets.length} outlets mapped
              </p>
              {/* OSRM stats */}
              {osrmLoading && (
                <span className="flex items-center gap-1 text-xs text-blue-500">
                  <Loader2 size={11} className="animate-spin" /> Loading road route…
                </span>
              )}
              {!osrmLoading && roadMeta && (
                <span className="flex items-center gap-1 text-xs text-green-600 font-medium">
                  <Route size={11} />
                  {roadMeta.distanceKm.toFixed(1)} km · ~{Math.round(roadMeta.durationMin)} min drive
                </span>
              )}
              {osrmError && (
                <span className="flex items-center gap-1 text-xs text-amber-500">
                  <AlertTriangle size={11} /> Road data unavailable — showing straight line
                </span>
              )}
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-2 hover:bg-gray-100 rounded-lg transition-colors"
            aria-label="Close map"
          >
            <X size={18} />
          </button>
        </div>

        {/* ── Map ─────────────────────────────────────────────────────────── */}
        <div className="flex-1 min-h-0" style={{ height: '60vh' }}>
          {isLoading ? (
            <div className="flex items-center justify-center h-full">
              <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-primary-600" />
            </div>
          ) : gpsOutlets.length === 0 ? (
            <div className="flex flex-col items-center justify-center h-full text-gray-400 gap-2">
              <MapPin size={36} className="opacity-40" />
              <p className="text-sm">No outlets have GPS coordinates yet.</p>
              <p className="text-xs">Add GPS when registering or editing outlets.</p>
            </div>
          ) : (
            <MapContainer
              center={positions[0]}
              zoom={13}
              style={{ height: '100%', width: '100%' }}
            >
              <TileLayer
                attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
                url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
              />
              <FitBounds positions={positions} />

              {/* ── Road route from OSRM — bold blue ── */}
              {roadPath && roadPath.length > 1 && (
                <>
                  {/* White outline for contrast */}
                  <Polyline
                    positions={roadPath}
                    pathOptions={{ color: '#ffffff', weight: 9, opacity: 0.6 }}
                  />
                  {/* Bold blue road line */}
                  <Polyline
                    positions={roadPath}
                    pathOptions={{ color: '#2563eb', weight: 5, opacity: 1 }}
                  />
                </>
              )}

              {/* ── Fallback: straight line when OSRM failed ── */}
              {!roadPath && !osrmLoading && positions.length > 1 && (
                <Polyline
                  positions={positions}
                  pathOptions={{ color: '#2563eb', weight: 3, dashArray: '8 5', opacity: 0.7 }}
                />
              )}

              {/* ── Outlet markers ── */}
              {gpsOutlets.map((outlet, idx) => (
                <Marker
                  key={outlet.id}
                  position={[outlet.gpsLat, outlet.gpsLng]}
                  icon={stopIcon(idx + 1, outlet.outletType)}
                >
                  <Popup minWidth={190} maxWidth={240}>
                    <div className="text-sm space-y-1">
                      <div className="font-semibold text-gray-900">
                        {idx + 1}. {outlet.name}
                      </div>
                      <div className="text-xs text-gray-500">{outlet.outletCode}</div>

                      {outlet.ownerName && (
                        <div className="text-xs">👤 {outlet.ownerName}</div>
                      )}
                      {outlet.phone && (
                        <a
                          href={`tel:${outlet.phone}`}
                          className="text-xs text-blue-600 hover:underline block"
                        >
                          📞 {outlet.phone}
                        </a>
                      )}
                      {outlet.address && (
                        <div className="text-xs text-gray-500">📍 {outlet.address}</div>
                      )}

                      <div className="flex gap-1 mt-1 flex-wrap">
                        <span className="text-xs px-1.5 py-0.5 rounded bg-gray-100 text-gray-600">
                          {outlet.outletType}
                        </span>
                      </div>

                      <a
                        href={`https://www.google.com/maps?q=${outlet.gpsLat},${outlet.gpsLng}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-xs text-blue-600 underline mt-1 block"
                      >
                        Open in Google Maps →
                      </a>
                    </div>
                  </Popup>
                </Marker>
              ))}
            </MapContainer>
          )}
        </div>

        {/* ── Legend ──────────────────────────────────────────────────────── */}
        <div className="px-5 py-3 border-t border-gray-100 flex items-center gap-4 text-xs text-gray-500 flex-wrap">
          <span className="flex items-center gap-1.5">
            <span className="w-4 h-4 rounded-full bg-green-600 flex items-center justify-center text-[9px] text-white font-bold">A</span>
            Class A
          </span>
          <span className="flex items-center gap-1.5">
            <span className="w-4 h-4 rounded-full bg-blue-600 flex items-center justify-center text-[9px] text-white font-bold">B</span>
            Class B
          </span>
          <span className="flex items-center gap-1.5">
            <span className="w-4 h-4 rounded-full bg-gray-500 flex items-center justify-center text-[9px] text-white font-bold">C</span>
            Class C
          </span>
          <span className="flex items-center gap-1.5 ml-auto">
            <span className="inline-block w-6 h-1 rounded bg-blue-600" /> Road route
          </span>
        </div>
      </div>
    </div>,
    document.body
  );
}
