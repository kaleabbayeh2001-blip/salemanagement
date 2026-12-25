import { useEffect } from 'react';
import { MapContainer, TileLayer, Marker, Popup, Polyline, Circle, useMap } from 'react-leaflet';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { useQuery } from '@tanstack/react-query';
import api from '../../api/client';

// Calls map.invalidateSize() whenever `trigger` changes (e.g. after a panel toggle)
function MapResizer({ trigger }: { trigger?: number }) {
  const map = useMap();
  useEffect(() => {
    if (trigger === undefined) return;
    const id = setTimeout(() => map.invalidateSize(), 320);
    return () => clearTimeout(id);
  }, [trigger, map]);
  return null;
}

// Fix default icon
delete (L.Icon.Default.prototype as any)._getIconUrl;
L.Icon.Default.mergeOptions({
  iconUrl: 'https://unpkg.com/leaflet@1.9.4/dist/images/marker-icon.png',
  iconRetinaUrl: 'https://unpkg.com/leaflet@1.9.4/dist/images/marker-icon-2x.png',
  shadowUrl: 'https://unpkg.com/leaflet@1.9.4/dist/images/marker-shadow.png',
});

// Pulsing agent dot — color differs by role
function agentIcon(name: string, role?: string) {
  const initials = name.split(' ').map(n => n[0]).join('').slice(0, 2).toUpperCase();
  // Blue for sales persons, green for order bookers
  const bgColor = role === 'ORDER_BOOKER' ? '#16a34a' : '#2563eb';
  const ringColor = role === 'ORDER_BOOKER' ? '#22c55e' : '#3b82f6';
  return L.divIcon({
    className: '',
    html: `
      <div style="position:relative;width:36px;height:36px;">
        <div style="position:absolute;inset:0;border-radius:50%;background:${ringColor};opacity:0.3;animation:ping 1.5s cubic-bezier(0,0,0.2,1) infinite;"></div>
        <div style="position:absolute;inset:4px;border-radius:50%;background:${bgColor};display:flex;align-items:center;justify-content:center;color:white;font-size:11px;font-weight:700;border:2px solid white;box-shadow:0 2px 4px rgba(0,0,0,.3);">${initials}</div>
      </div>
      <style>@keyframes ping{75%,100%{transform:scale(2);opacity:0}}</style>
    `,
    iconSize: [36, 36],
    iconAnchor: [18, 18],
    popupAnchor: [0, -20],
  });
}

function FitAll({ positions }: { positions: [number, number][] }) {
  const map = useMap();
  useEffect(() => {
    if (positions.length > 0) {
      map.fitBounds(L.latLngBounds(positions), { padding: [60, 60], maxZoom: 14 });
    }
  }, [positions, map]);
  return null;
}

interface AgentTrackingMapProps {
  /** If provided, shows trail for this specific user. Otherwise shows all agents. */
  focusUserId?: string;
  style?: React.CSSProperties;
  /** Increment this value to trigger a Leaflet invalidateSize() call (e.g. after a panel toggle). */
  resizeTick?: number;
}

export default function AgentTrackingMap({ focusUserId, style, resizeTick }: AgentTrackingMapProps) {
  const { data: agents, isLoading: loadingAgents } = useQuery<any[]>({
    queryKey: ['agent-positions'],
    queryFn: async () => (await api.get('/tracking/agents')).data,
    refetchInterval: 30_000, // re-fetch every 30 seconds
    enabled: !focusUserId,
  });

  const { data: trail } = useQuery<any[]>({
    queryKey: ['agent-trail', focusUserId],
    queryFn: async () => (await api.get(`/tracking/agents/${focusUserId}/trail`)).data,
    refetchInterval: 30_000,
    enabled: !!focusUserId,
  });

  const agentList = focusUserId ? [] : (agents || []);
  const trailPoints: [number, number][] = (trail || []).map(p => [p.lat, p.lng]);
  const allPositions: [number, number][] = [
    ...agentList.map((a: any) => [a.lat, a.lng] as [number, number]),
    ...trailPoints,
  ];

  if (loadingAgents && !focusUserId) {
    return (
      <div className="flex items-center justify-center h-full" style={style}>
        <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-primary-600" />
      </div>
    );
  }

  const defaultCenter: [number, number] = [9.0222, 38.7468]; // Addis Ababa

  return (
    <MapContainer
      center={allPositions[0] || defaultCenter}
      zoom={12}
      style={style || { height: '100%', width: '100%' }}
    >
      <TileLayer
        attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
        url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
      />
      {allPositions.length > 0 && <FitAll positions={allPositions} />}
      <MapResizer trigger={resizeTick} />

      {/* Trail polyline */}
      {trailPoints.length > 1 && (
        <Polyline
          positions={trailPoints}
          pathOptions={{ color: '#f59e0b', weight: 3, opacity: 0.8 }}
        />
      )}

      {/* Trail start/end markers */}
      {trailPoints.length > 0 && (
        <>
          <Circle
            center={trailPoints[0]}
            radius={20}
            pathOptions={{ color: '#22c55e', fillColor: '#22c55e', fillOpacity: 0.8, weight: 2 }}
          />
          <Circle
            center={trailPoints[trailPoints.length - 1]}
            radius={20}
            pathOptions={{ color: '#ef4444', fillColor: '#ef4444', fillOpacity: 0.8, weight: 2 }}
          />
        </>
      )}

      {/* Agent pins (live overview) */}
      {agentList.map((agent: any) => (
        <Marker
          key={agent.id}
          position={[agent.lat, agent.lng]}
          icon={agentIcon(agent.user?.name || '?', agent.user?.role)}
        >
          <Popup>
            <div className="text-sm min-w-[160px]">
              <div className="font-semibold">{agent.user?.name}</div>
              <div className="text-xs text-gray-500">{agent.user?.employeeCode}</div>
              <div className="text-xs mt-1">
                <span className={`inline-block px-1.5 py-0.5 rounded text-white text-[10px] font-medium ${
                  agent.user?.role === 'ORDER_BOOKER' ? 'bg-green-600' : 'bg-blue-600'
                }`}>
                  {agent.user?.role === 'ORDER_BOOKER' ? 'Order Booker' : 'Sales Person'}
                </span>
              </div>
              <div className="text-xs text-gray-400 mt-1">
                Last ping: {new Date(agent.recordedAt).toLocaleTimeString()}
              </div>
              {agent.speed != null && (
                <div className="text-xs">Speed: {Math.round(agent.speed * 3.6)} km/h</div>
              )}
            </div>
          </Popup>
        </Marker>
      ))}
    </MapContainer>
  );
}
